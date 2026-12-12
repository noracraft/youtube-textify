// Shared composer handling; each service keeps its own selectors in ai-config.js.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const REVISION = globalThis.YTTextify.composerRevision;
  // Static registration and programmatic recovery may both load this file.
  if (globalThis.__ytTextifyComposer?.revision === REVISION) return;
  if (globalThis.__ytTextifyComposer?.listener) {
    api.runtime.onMessage.removeListener(globalThis.__ytTextifyComposer.listener);
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Rich-text editors render paragraph boundaries with different numbers of line breaks.
  // Compare their text without treating extra blank lines as failed insertion.
  const normalize = (text) => String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n+/g, "\n").trim();
  const service = Object.values(globalThis.YTTextify.providers).find((provider) => provider.host === location.hostname);
  if (!service) return;
  const findFirst = (selectors) => {
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        if (el.getClientRects().length && el.getAttribute("aria-hidden") !== "true") return el;
      }
    }
    return null;
  };
  const findInput = () => findFirst(service.inputs);
  const inputText = (el) => el.tagName === "TEXTAREA" ? el.value : (el.innerText ?? el.textContent ?? "");

  const insertPromptOnce = (prompt) => {
    const el = findInput();
    if (!el) return { ok: false, error: "入力欄が見つかりません" };
    try {
      // Do not erase a draft the user entered while this page was loading.
      if (normalize(inputText(el)) === normalize(prompt)) return { ok: true };
      if (normalize(inputText(el))) return { ok: false, fatal: true, error: "入力欄に既存の文章があります" };
      el.focus();
      if (el.tagName === "TEXTAREA") {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
        setter.call(el, prompt);
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
      } else {
        // Restrict the selection to the composer; never use document-wide selectAll.
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        if (!document.execCommand("insertText", false, prompt)) {
          return { ok: false, error: "入力欄への挿入に失敗しました" };
        }
      }
      return normalize(inputText(el)) === normalize(prompt)
        ? { ok: true }
        : { ok: false, error: "挿入した文章を確認できません" };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  };

  const insertPromptWithRetry = async (prompt, retries = 60, interval = 500) => {
    let result = { ok: false, error: "入力欄が見つかりません" };
    for (let i = 0; i < retries; i++) {
      result = insertPromptOnce(prompt);
      if (result.ok || result.fatal) return result;
      if (i + 1 < retries) await sleep(interval);
    }
    return { ...result, error: `${result.error}。ログインとページの読み込みを確認してください` };
  };

  const userMessages = () => [...document.querySelectorAll(service.messages)];
  const sendAndConfirm = async (prompt) => {
    // Give the app time to update its state after the input event.
    for (let i = 0; i < 10; i++) {
      const input = findInput();
      if (!input || normalize(inputText(input)) !== normalize(prompt)) {
        return { sent: false, error: "送信前に入力内容が変わりました" };
      }
      const button = findFirst(service.buttons);
      if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") {
        const previous = new Set(userMessages());
        button.click(); // Click at most once; an unconfirmed send must not be retried.
        for (let j = 0; j < 30; j++) {
          await sleep(200);
          const newMessage = userMessages().some((node) =>
            !previous.has(node) && normalize(node.innerText) === normalize(prompt));
          if (newMessage) return { sent: true };
        }
        return { sent: false, error: "送信結果を確認できません。画面を確認してください" };
      }
      await sleep(300);
    }
    return { sent: false, error: "送信ボタンが利用できません。手動で送信してください" };
  };

  const showNotice = (message) => {
    document.getElementById("yt-textify-status")?.remove();
    const notice = document.createElement("div");
    notice.id = "yt-textify-status";
    notice.setAttribute("role", "status");
    Object.assign(notice.style, {
      position: "fixed", bottom: "24px", right: "24px", zIndex: "2147483647",
      maxWidth: "360px", padding: "16px", borderRadius: "8px", background: "#fff",
      color: "#222", border: "1px solid #888", boxShadow: "0 2px 12px #0003",
    });
    notice.textContent = message;
    const close = document.createElement("button");
    close.textContent = "閉じる";
    close.style.marginLeft = "12px";
    close.addEventListener("click", () => notice.remove());
    notice.append(close);
    document.body.append(notice);
  };

  let busy = false;
  const listener = (msg, _sender, sendResponse) => {
    if (msg?.type === "YT_TX_COMPOSER_PING") {
      sendResponse({ ok: true, revision: REVISION, host: location.hostname, inputReady: !!findInput() });
      return;
    }
    if (msg?.type !== "YT_TX_COMPOSER_INSERT") return;
    if (busy) {
      sendResponse({ ok: false, error: "入力・送信処理中です" });
      return;
    }
    busy = true;
    (async () => {
      if (typeof msg.prompt !== "string" || !msg.prompt.trim()) return { ok: false, error: "プロンプトが空です" };
      if (msg.provider && globalThis.YTTextify.providers[msg.provider]?.host !== location.hostname) return { ok: false, error: "整形先のサービスが一致しません" };
      const result = await insertPromptWithRetry(msg.prompt);
      if (!result.ok) return result;
      if (msg.autoSend !== true) return { ok: true, sent: false, manual: true };
      const sent = await sendAndConfirm(msg.prompt);
      return { ok: true, ...sent };
    })().catch((e) => ({ ok: false, error: e.message || String(e) })).then((result) => {
      // Submission confirmation is best-effort. Successful insertion stays quiet,
      // even when the service's message markup cannot confirm submission.
      if (!result.ok) {
        showNotice(`YouTube字幕抽出くん: ${result.error || "プロンプトを入力できませんでした"}。入力欄や会話を確認し、必要に応じて手動で貼り付け・送信してください。`);
      }
      sendResponse(result);
    })
      .finally(() => { busy = false; });
    return true;
  };
  globalThis.__ytTextifyComposer = { revision: REVISION, listener };
  api.runtime.onMessage.addListener(listener);
})();
