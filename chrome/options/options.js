const api = globalThis.browser ?? globalThis.chrome;
const { defaults, getProvider, providers } = globalThis.YTTextify;
const $ = (selector) => document.querySelector(selector);
const form = $("#settings-form");
const fields = $("#settings-fields");
const ta = $("#promptTemplate");
const autoSend = $("#autoSend");
const statusEl = $("#status");
const saveBtn = $("#save");
const storage = api.storage.sync ?? api.storage.local;
const call = (method, ...args) => {
  if (globalThis.browser) return storage[method](...args);
  return new Promise((resolve, reject) => storage[method](...args, (value) => {
    const error = api.runtime.lastError;
    if (error) reject(new Error(error.message));
    else resolve(value);
  }));
};
let saved;
const values = () => ({
  provider: document.querySelector('input[name="provider"]:checked').value,
  autoSend: autoSend.checked,
  promptTemplate: ta.value,
});
const setStatus = (message, state = "") => {
  statusEl.textContent = message;
  statusEl.dataset.state = state;
};
function refresh() {
  const current = values();
  $("#provider-description").textContent = getProvider(current.provider).description;
  $("#character-count").textContent = `${Array.from(ta.value).length.toLocaleString("ja-JP")}文字`;
  ta.setCustomValidity(ta.value.includes("{{text}}") ? "" : "字幕を差し込む {{text}} を含めてください。");
  const dirty = JSON.stringify(current) !== JSON.stringify(saved);
  saveBtn.disabled = !dirty;
  setStatus(dirty ? "保存していない変更があります" : "設定は保存されています");
}
form.addEventListener("input", refresh);
form.addEventListener("change", refresh);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const current = values();
  if (!Object.hasOwn(providers, current.provider)) return setStatus("AIサービスを選択してください", "error");
  fields.disabled = true;
  saveBtn.disabled = true;
  setStatus("保存しています…");
  try {
    await call("set", current);
    saved = current;
    setStatus("設定を保存しました", "saved");
  } catch (e) {
    saveBtn.disabled = false;
    setStatus(`保存できませんでした: ${e.message}`, "error");
  } finally {
    fields.disabled = false;
  }
});
$("#reset").addEventListener("click", () => {
  ta.value = defaults.promptTemplate;
  refresh();
});
(async () => {
  try {
    const settings = await call("get", defaults);
    const provider = Object.hasOwn(providers, settings.provider) ? settings.provider : defaults.provider;
    document.querySelector(`input[name="provider"][value="${provider}"]`).checked = true;
    autoSend.checked = settings.autoSend === true;
    ta.value = typeof settings.promptTemplate === "string" && settings.promptTemplate ? settings.promptTemplate : defaults.promptTemplate;
    saved = values();
    fields.disabled = false;
    refresh();
  } catch (e) {
    setStatus(`設定を読み込めませんでした: ${e.message}。ページを再読み込みしてください。`, "error");
  }
})();
