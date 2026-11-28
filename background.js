// Chrome: service worker / Firefox: event page. No dependency on the popup lifetime.
if (!globalThis.YTTextify) importScripts("ai-config.js");
const { defaults, getProvider, providers, composerRevision } = globalThis.YTTextify;
const api = globalThis.browser ?? globalThis.chrome;
const call = (target, method, ...args) => {
  if (globalThis.browser) return target[method](...args);
  return new Promise((resolve, reject) => {
    target[method](...args, (value) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(value);
    });
  });
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const saveDraft = async (tabId, text) => {
  const tab = await call(api.tabs, "get", tabId);
  await call(api.storage.session, "set", { [`draft:${tabId}`]: { url: tab.url, text } });
};

async function runExtraction(tabId) {
  const before = await call(api.tabs, "get", tabId);
  let url;
  try { url = new URL(before.url); } catch { /* Non-web tab. */ }
  if (url?.protocol !== "https:" || url.hostname !== "www.youtube.com" ||
      !(url.pathname === "/watch" || url.pathname.startsWith("/shorts/"))) {
    return { ok: false, error: "YouTubeの動画ページで実行してください" };
  }
  let result;
  try {
    result = await call(api.tabs, "sendMessage", tabId, { type: "YT_TX_EXTRACT" });
  } catch (e) {
    if (!missingReceiver(e)) throw e;
    // Existing tabs after installation and YouTube's in-page navigation may
    // never have loaded the statically declared video-page content script.
    const current = await call(api.tabs, "get", tabId);
    if (current.url !== before.url) return { ok: false, error: "抽出前に動画が切り替わりました。再度抽出してください" };
    try {
      await call(api.scripting, "executeScript", {
        target: { tabId, frameIds: [0] }, files: ["content.js"],
      });
    } catch (error) {
      throw new Error(`字幕抽出を開始できません。YouTubeへのサイトアクセス権限を確認してください: ${error.message}`);
    }
    // Retry only the explicit no-receiver failure, never an ambiguous response.
    result = await call(api.tabs, "sendMessage", tabId, { type: "YT_TX_EXTRACT" });
  }
  const after = await call(api.tabs, "get", tabId);
  if (before.url !== after.url) return { ok: false, error: "抽出中に動画が切り替わりました。再度抽出してください" };
  if (result?.ok) {
    await saveDraft(tabId, result.text);
    await call(api.storage.session, "remove", `tidy:${tabId}`);
  }
  return result;
}

const missingReceiver = (e) => /Receiving end does not exist/i.test(e.message);

async function connectComposer(tabId, service) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const tab = await call(api.tabs, "get", tabId);
    let url;
    try { url = new URL(tab.url); } catch { /* about:blank while navigating */ }
    if (tab.status === "complete" && url?.protocol === "https:" && url.hostname === service.host) {
      let receiver;
      try {
        receiver = await call(api.tabs, "sendMessage", tabId, { type: "YT_TX_COMPOSER_PING" });
      } catch (e) {
        if (!missingReceiver(e)) throw e;
      }
      if (receiver?.revision === composerRevision && receiver.host === service.host) {
        if (receiver.inputReady) return;
        await sleep(500);
        continue;
      }
      // Recovery for withheld static injection, restored tabs and navigation timing.
      // Only bundled scripts are injected, and the listener is idempotent.
      try {
        await call(api.scripting, "executeScript", {
          target: { tabId, frameIds: [0] },
          files: ["ai-config.js", "ai-inject.js"],
        });
      } catch (e) {
        throw new Error(`${service.name}で自動入力を開始できません。拡張機能のサイトアクセス権限を確認してください: ${e.message}`);
      }
    }
    await sleep(500);
  }
  throw new Error(`${service.name}の自動入力に接続できません。ログイン状態と拡張機能のサイトアクセス権限を確認してください`);
}

async function deliverTidy(msg, service, settings) {
  if (typeof msg.prompt !== "string" || !msg.prompt.trim()) throw new Error("整形プロンプトがありません");
  const allowed = await call(api.permissions, "contains", { origins: [`https://${service.host}/*`] });
  if (!allowed) throw new Error(`${service.name}へのサイトアクセスが許可されていません。YouTubeのポップアップから「AI整形」を押し、アクセスを許可してください`);
  if (Number.isInteger(msg.tabId)) await saveDraft(msg.tabId, msg.text || "");
  const tab = await call(api.tabs, "create", { url: service.url, active: true });
  const request = {
    type: "YT_TX_COMPOSER_INSERT", prompt: msg.prompt, provider: settings.provider,
    autoSend: settings.autoSend === true,
  };
  // A navigation can replace the document between PING and INSERT. The explicit
  // missing-receiver error means INSERT had no listener, so reconnecting is safe.
  // A closed response channel is ambiguous and must never replay the prompt.
  for (let attempt = 0; attempt < 3; attempt++) {
    await connectComposer(tab.id, service);
    try {
      const result = await call(api.tabs, "sendMessage", tab.id, request);
      return result || { ok: false, error: `${service.name}から応答がありません` };
    } catch (e) {
      if (!missingReceiver(e)) throw e;
      if (attempt === 2) {
        throw new Error(`${service.name}の画面切り替え中に接続が切れました。ページの読み込み完了後に再度お試しください`);
      }
      await sleep(500);
    }
  }
}

async function startTidy(msg) {
  const storage = api.storage.sync ?? api.storage.local;
  const settings = await call(storage, "get", defaults);
  settings.provider = Object.hasOwn(providers, msg.provider) ? msg.provider : Object.hasOwn(providers, settings.provider) ? settings.provider : defaults.provider;
  const service = getProvider(settings.provider);
  const key = `tidy:${msg.tabId}`;
  const setStatus = (status) => call(api.storage.session, "set", { [key]: status });
  await setStatus(`${service.name}へ引き渡し中です`);
  try {
    const result = await deliverTidy(msg, service, settings);
    await setStatus(result?.ok
      ? "入力が完了しました"
      : `${service.name}への引き渡しに失敗しました: ${result?.error || "応答がありません"}`);
    return { ...result, providerName: service.name };
  } catch (e) {
    await setStatus(`${service.name}への引き渡しに失敗しました: ${e.message}`);
    throw e;
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only extension pages may start extraction / send operations.
  if (sender.tab || sender.id !== api.runtime.id) return;
  let operation;
  if (msg?.type === "YT_TX_RUN_EXTRACT") operation = runExtraction(msg.tabId);
  else if (msg?.type === "YT_TX_START_TIDY") operation = startTidy(msg);
  else return;
  operation.then(sendResponse, (e) => sendResponse({ ok: false, error: e.message || String(e) }));
  return true;
});

api.tabs.onRemoved.addListener((tabId) => {
  call(api.storage.session, "remove", [`draft:${tabId}`, `tidy:${tabId}`]).catch(console.warn);
});
