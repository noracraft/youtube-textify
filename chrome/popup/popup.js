const api = globalThis.browser ?? globalThis.chrome;
const $ = (s) => document.querySelector(s);
const out = $("#out");
const statusEl = $("#status");
const runBtn = $("#run");
const actionRow = document.getElementById("action-row");
const tidyBtn = $("#tidy");
const downloadBtn = $("#download");
const copyBtn = $("#copy");

const { defaults, getProvider } = globalThis.YTTextify;

const promisify =
  (fn) =>
  (...args) => {
    if (globalThis.browser) return fn(...args);
    return new Promise((resolve, reject) => {
      try {
        const maybe = fn(...args, (res) => {
          const err = api?.runtime?.lastError;
          if (err) return reject(new Error(err.message));
          resolve(res);
        });
        if (maybe && typeof maybe.then === "function") {
          maybe.then(resolve, (e) => reject(e instanceof Error ? e : new Error(String(e))));
        }
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  };

const storage = api.storage?.sync ?? api.storage?.local;
const storageGet = promisify(storage.get.bind(storage));
const tabsQuery = promisify(api.tabs.query.bind(api.tabs));
const runtimeSendMessage = promisify(api.runtime.sendMessage.bind(api.runtime));
const sessionGet = promisify(api.storage.session.get.bind(api.storage.session));
let sourceTab;
let selectedProvider = defaults.provider;

async function getActiveTab() {
  const [tab] = await tabsQuery({ active: true, currentWindow: true });
  return tab;
}

// YouTubeドメイン以外ではrunボタンを非アクティブ化し、textareaも非表示
async function checkDomainAndSetRunBtn() {
  const tab = await getActiveTab();
  sourceTab = tab;
  const settings = await storageGet(defaults);
  selectedProvider = Object.hasOwn(globalThis.YTTextify.providers, settings.provider) ? settings.provider : defaults.provider;
  const service = getProvider(selectedProvider);
  tidyBtn.setAttribute("aria-label", `AI整形（${service.name}に移動します）`);
  $("#provider-name").textContent = `現在のAI: ${service.name}`;
  const isYoutube = !!(tab?.url && /^https:\/\/(www\.)?youtube\.com\//.test(tab.url));
  runBtn.disabled = !isYoutube;
  if (!isYoutube) {
    statusEl.textContent = "YouTubeページでのみ利用できます";
    out.hidden = true;
  } else {
    statusEl.textContent = "準備完了";
    out.hidden = false;
    const key = `draft:${tab.id}`;
    const saved = (await sessionGet(key))[key];
    if (saved?.url === tab.url) {
      out.value = saved.text;
      actionRow.hidden = !saved.text;
      const savedStatus = (await sessionGet(`tidy:${tab.id}`))[`tidy:${tab.id}`];
      // Suppress uncertainty notices saved by older builds as well.
      statusEl.textContent = savedStatus && !savedStatus.startsWith("自動送信を確認できません")
        ? savedStatus.replace(/^(ChatGPT|Gemini|Claude)にプロンプトを入力しました$/, "入力が完了しました") : "前回の抽出結果を復元しました";
    }
  }
}

// 初期状態でアクションボタン非表示
actionRow.hidden = true;

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text || "");
    return true;
  } catch {
    try {
      const prev = out.value;
      out.value = text || "";
      out.select();
      document.execCommand("copy");
      out.value = prev;
      return true;
    } catch {
      return false;
    }
  }
};

runBtn.addEventListener("click", async () => {
  statusEl.textContent = "抽出中…";
  const tab = await getActiveTab();
  if (!tab?.id) return (statusEl.textContent = "タブが見つかりません");

  runtimeSendMessage({ type: "YT_TX_RUN_EXTRACT", tabId: tab.id })
    .then((res) => {
      if (!res?.ok) {
        statusEl.textContent = "失敗: " + (res?.error || "未知のエラー");
        actionRow.hidden = true;
        return;
      }
      out.value = res.text;
      statusEl.textContent = `成功しました`;
      actionRow.hidden = false;
    })
    .catch(() => {
      statusEl.textContent = "コンテンツスクリプトに接続できません。YouTubeページか確認してください。";
      actionRow.hidden = true;
    });
});

copyBtn?.addEventListener("click", async () => {
  const ok = await copyText(out.value || "");
  statusEl.textContent = ok ? "クリップボードにコピーしました" : "コピーに失敗しました";
});

downloadBtn?.addEventListener("click", () => {
  const blob = new Blob([out.value || ""], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  a.download = `yt-transcript-${ts}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  statusEl.textContent = ".txt を保存しました";
});

const buildTidyPrompt = async (text) => {
  const { promptTemplate } = await storageGet(defaults);
  const tpl = promptTemplate || defaults.promptTemplate;
  return tpl.replace("{{text}}", () => text);
};

tidyBtn?.addEventListener("click", async () => {
  const raw = out.value || "";
  if (!raw.trim()) {
    statusEl.textContent = "整形する字幕がありません";
    return;
  }
  tidyBtn.disabled = true;
  try {
    // Request from the click handler before storage/clipboard awaits consume the user gesture.
    // Firefox can withhold hosts added by an extension update.
    const service = getProvider(selectedProvider);
    const granted = await promisify(api.permissions.request.bind(api.permissions))({ origins: [`https://${service.host}/*`] });
    if (!granted) {
      statusEl.textContent = `${service.name}へのアクセスを許可すると自動入力を利用できます`;
      return;
    }
    const prompt = await buildTidyPrompt(raw);
    // 手動での復旧にも同じ整形指示を使えるよう、プロンプト全体をコピーする。
    await copyText(prompt);
    const result = await runtimeSendMessage({
      type: "YT_TX_START_TIDY", provider: selectedProvider, prompt, text: raw, tabId: sourceTab?.id,
    });
    const serviceName = result?.providerName || "AI";
    if (!result?.ok) throw new Error(result?.error || `${serviceName}への引き渡しに失敗しました`);
    statusEl.textContent = "入力が完了しました";
  } catch (e) {
    statusEl.textContent = `${e.message}。コピー済みなら手動で貼り付けてください。`;
  } finally {
    tidyBtn.disabled = false;
  }
});

$("#settings").addEventListener("click", () => {
  promisify(api.runtime.openOptionsPage.bind(api.runtime))().catch((e) => { statusEl.textContent = e.message; });
});

// 初期化
checkDomainAndSetRunBtn().catch((e) => { statusEl.textContent = e.message; });
