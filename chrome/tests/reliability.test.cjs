const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const run = (name, context) => {
  vm.createContext(context);
  vm.runInContext(read('ai-config.js'), context);
  vm.runInContext(read(name), context);
};
const fastTimer = (fn) => setTimeout(fn, 0);

for (const failure of ['missing key', 'network error']) {
  test(`API failure falls back to transcript panel: ${failure}`, async () => {
    let listener;
    const context = {
      browser: { runtime: { onMessage: { addListener: (fn) => { listener = fn; } } } },
      location: { href: 'https://www.youtube.com/watch?v=example' },
      document: {
        documentElement: { innerHTML: failure === 'missing key' ? '' : '"INNERTUBE_API_KEY":"key"' },
        querySelector: () => null,
        querySelectorAll: (selector) => selector.includes('segment-text') ? [{ textContent: '字幕本文' }] : [],
      },
      fetch: async () => { throw new Error('network unavailable'); },
      URL, AbortController, setTimeout: fastTimer, clearTimeout,
      console: { warn() {} },
    };
    run('content.js', context);
    const result = await new Promise((resolve) => listener({ type: 'YT_TX_EXTRACT' }, {}, resolve));
    assert.equal(result.ok, true);
    assert.equal(result.source, 'UI Panel');
    assert.equal(result.text, '字幕本文');
  });
}

function composer({ insert = true, throws = false, disabled = false, confirmed = true, draft = '', provider = 'chatgpt', hiddenFirst = false, inputAfterAttempts = 0, missingButton = false } = {}) {
  let listener, clicks = 0, pastes = 0, inserts = 0, registrations = 0, inputAttempts = 0, notices = 0;
  const messages = [];
  const commands = [];
  const input = { dispatchEvent() { pastes++; throw new Error('paste events must not be used'); }, getClientRects: () => [1], getAttribute: () => null, tagName: 'DIV', innerText: draft, focus() {} };
  const button = {
    getClientRects: () => [1], disabled, getAttribute: () => null,
    click() { clicks++; if (confirmed) { messages.push({ innerText: input.innerText }); input.innerText = ''; } },
  };
  const document = {
    querySelectorAll: (selector) => {
      const inputSelector = { chatgpt: '.ProseMirror[role="textbox"][contenteditable="true"]', gemini: '.ql-editor[role="textbox"][contenteditable="true"]', claude: '.ProseMirror[contenteditable="true"]' }[provider];
      const buttonSelector = { chatgpt: 'button[aria-label="Send"]', gemini: 'button[aria-label="プロンプトを送信"]', claude: 'button[aria-label="Send message"]' }[provider];
      const messageSelector = {chatgpt: '[data-message-author-role="user"]', gemini: 'user-query .query-text, user-query .query-content, [data-test-id="user-query"]', claude: '[data-testid="user-message"], [data-message-author-role="user"]'}[provider];
      if (selector === inputSelector) {
        if (inputAttempts++ < inputAfterAttempts) return [];
        return hiddenFirst ? [{getClientRects: () => [], getAttribute: () => null}, input] : [input];
      }
      return selector === buttonSelector ? (missingButton ? [] : [button]) : selector === messageSelector ? messages : [];
    },
    createRange: () => ({ selectNodeContents() {} }),
    execCommand(command, _unused, text) {
      commands.push({command,text});inserts++;if(throws) throw new Error('insert exception');
      if(insert) input.innerText=text;
      return insert;
    },
    getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, append() {} }),
    body: { append() { notices++; } },
  };
  const context = {
    browser: { runtime: { onMessage: { addListener: (fn) => { listener = fn; registrations++; }, removeListener() {} } } },
    location: { hostname: {chatgpt:'chatgpt.com',gemini:'gemini.google.com',claude:'claude.ai'}[provider] },
    document, window: { getSelection: () => ({ removeAllRanges() {}, addRange() {} }) },
    setTimeout: fastTimer,
  };
  run('ai-inject.js', context);
  return {
    request: (prompt = '字幕本文', autoSend = true) => new Promise((resolve) => listener({ type: 'YT_TX_COMPOSER_INSERT', prompt, provider, autoSend }, {}, resolve)),
    requestWithoutPreference: () => new Promise((resolve) => listener({type:'YT_TX_COMPOSER_INSERT',prompt:'字幕本文',provider},{},resolve)),
    clicks: () => clicks, pastes: () => pastes, commands: () => commands, submissions: () => clicks, inserts: () => inserts, input,
    reload: () => vm.runInContext(read('ai-inject.js'), context),
    registrations: () => registrations, notices: () => notices,
  };
}

test('insertText false retries and returns an explicit error', async () => {
  const c = composer({ insert: false }); const result = await c.request();
  assert.equal(result.ok, false); assert.equal(c.inserts(), 60); assert.equal(c.submissions(), 0);
});
test('insertion exception reaches the caller', async () => {
  const c = composer({ throws: true }); assert.equal((await c.request()).ok, false);
});
test('existing user draft is preserved', async () => {
  const c = composer({ draft: '自分の下書き' }); assert.equal((await c.request()).ok, false);
  assert.equal(c.input.innerText, '自分の下書き'); assert.equal(c.inserts(), 0);
});
test('send is confirmed using the newly displayed user message', async () => {
  const c = composer(); const result = await c.request();
  assert.equal(result.ok, true); assert.equal(result.sent, true); assert.equal(c.submissions(), 1);
});
test('an unconfirmed send is not clicked twice', async () => {
  const c = composer({ confirmed: false }); const result = await c.request();
  assert.equal(result.ok, true); assert.equal(result.sent, false); assert.equal(c.submissions(), 1);
});
test('disabled send button never submits', async () => {
  const c = composer({ disabled: true }); assert.equal((await c.request()).sent, false); assert.equal(c.submissions(), 0);
});

function background({ chrome = false, connectionFailures = 0, sendError, provider = 'chatgpt', autoSend = true, allowed = true, injectionError, confirmed = true, omitAutoSend = false, insertConnectionFailures = 0, loadingReads = 0, inputReadyAfter = 0, extractionFailures = 0, extractionError, extractionNavigates = false, youtubeURL = "https://www.youtube.com/watch?v=example" } = {}) {
  let listener, removed, deliveries = 0, createdUrl, deliveredMessage, probes = 0, injections = 0, reads = 0, accepted = 0, extractions = 0;
  const injectedFiles = [];
  const saved = {};
  const methods = {
    tabs: {
      get: async (id) => ({ id, url: id === 1 ? (extractionNavigates && extractions ? 'https://www.youtube.com/watch?v=other' : youtubeURL) : createdUrl, status: id === 2 && reads++ < loadingReads ? 'loading' : 'complete' }),
      create: async (options) => { createdUrl = options.url; return { id: 2 }; },
      sendMessage: async (_id, msg) => {
        if (msg.type === 'YT_TX_EXTRACT') {
          extractions++;
          if (extractions <= extractionFailures) throw new Error('Could not establish connection. Receiving end does not exist.');
          if (extractionError) throw new Error(extractionError);
          return { ok: true, text: '字幕本文' };
        }
        if (msg.type === 'YT_TX_COMPOSER_PING') {
          probes++;
          if (probes <= connectionFailures) throw new Error('Could not establish connection. Receiving end does not exist.');
          return { ok: true, revision: 6, host: new URL(createdUrl).hostname, inputReady: probes > inputReadyAfter };
        }
        deliveries++; deliveredMessage = msg;
        if (deliveries <= insertConnectionFailures) throw new Error('Could not establish connection. Receiving end does not exist.');
        if (sendError) throw new Error(sendError);
        accepted++; return { ok: true, sent: confirmed };
      },
    },
    session: {
      set: async (items) => Object.assign(saved, items),
      remove: async (keys) => { for (const key of Array.isArray(keys) ? keys : [keys]) delete saved[key]; },
    },
  };
  const runtime = { id: 'extension-id', onMessage: { addListener: (fn) => { listener = fn; } } };
  const wrap = (target) => Object.fromEntries(Object.entries(target).map(([name, fn]) => [name, chrome
    ? (...args) => { const cb = args.pop(); fn(...args).then(cb, (e) => { runtime.lastError = e; cb(); delete runtime.lastError; }); }
    : fn]));
  const api = {
    runtime, tabs: { ...wrap(methods.tabs), onRemoved: { addListener: (fn) => { removed = fn; } } },
    permissions: wrap({ contains: async () => allowed }),
    scripting: wrap({ executeScript: async (options) => { injectedFiles.push(options.files); injections++; if (injectionError) throw new Error(injectionError); return [{result: undefined}]; } }),
    storage: { session: wrap(methods.session), sync: wrap({ get: async (defaults) => ({ ...defaults, provider, ...(omitAutoSend ? {} : {autoSend}) }) }) },
  };
  run('background.js', { [chrome ? 'chrome' : 'browser']: api, setTimeout: fastTimer, console, URL });
  return {
    saved, extractions: () => extractions, injectedFiles, accepted: () => accepted, reads: () => reads, deliveries: () => deliveries, removed, createdUrl: () => createdUrl, injections: () => injections, probes: () => probes, deliveredMessage: () => deliveredMessage,
    request: (msg) => new Promise((resolve) => listener(msg, { id: runtime.id }, resolve)),
  };
}
for (const chrome of [false, true]) {
  test(`background completes handoff with no popup (${chrome ? 'Chrome callbacks' : 'Firefox promises'})`, async () => {
    const b = background({ chrome, connectionFailures: 1 });
    const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, text: '字幕本文', prompt: '整形してください' });
    assert.equal(result.sent, true); assert.equal(b.deliveries(), 1); assert.equal(b.injections(), 1); assert.equal(b.probes(), 2);
    assert.equal(b.saved['draft:1'].text, '字幕本文');
    assert.equal(b.saved['tidy:1'], '入力が完了しました');
  });
}
test('closed response channel is not retried and failure status is retained', async () => {
  const b = background({ sendError: 'The message port closed before a response was received.' });
  const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, text: '字幕', prompt: '整形' });
  assert.equal(result.ok, false); assert.equal(b.deliveries(), 1); assert.match(b.saved['tidy:1'], /失敗/);
});
test('extraction is saved by background and cleared when source tab closes', async () => {
  const b = background(); const result = await b.request({ type: 'YT_TX_RUN_EXTRACT', tabId: 1 });
  assert.equal(result.ok, true); assert.equal(b.saved['draft:1'].text, '字幕本文');
  b.removed(1); await new Promise(setImmediate); assert.equal(b.saved['draft:1'], undefined);
});

for (const sameVideo of [true, false]) {
  test(`popup ${sameVideo ? 'restores its saved transcript' : 'does not restore a different video'}`, async () => {
    const elements = Object.fromEntries(['out', 'status', 'run', 'action-row', 'tidy', 'download', 'copy', 'settings', 'provider-name'].map((id) => [id, { value: '', setAttribute() {}, addEventListener() {} }]));
    const url = 'https://www.youtube.com/watch?v=current';
    const api = {
      runtime: { sendMessage: async () => {} },
      storage: {
        sync: { get: async (defaults) => defaults },
        session: { get: async () => ({ 'draft:1': { url: sameVideo ? url : `${url}-other`, text: '保存された字幕' }, 'tidy:1': '自動送信を確認できません。Geminiの画面を確認してください' }) },
      },
      tabs: { query: async () => [{ id: 1, url }] },
    };
    run('popup/popup.js', {
      browser: api,
      document: { querySelector: (selector) => elements[selector.slice(1)], getElementById: (id) => elements[id] },
    });
    await new Promise(setImmediate);
    assert.equal(elements.out.value, sameVideo ? '保存された字幕' : '');
    assert.equal(elements['action-row'].hidden, !sameVideo);
    if (sameVideo) assert.equal(elements.status.textContent,'前回の抽出結果を復元しました');
  });
}

for (const [provider, host] of [['chatgpt', 'chatgpt.com'], ['gemini', 'gemini.google.com'], ['claude', 'claude.ai']]) {
  test(`${provider}: selected service receives prompt and manual-send preference`, async () => {
    const b = background({ provider, autoSend: false });
    const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, text: '字幕', prompt: '整形' });
    assert.equal(new URL(b.createdUrl()).hostname, host);
    assert.equal(b.deliveredMessage().provider, provider);
    assert.equal(b.deliveredMessage().autoSend, false);
    assert.equal(result.providerName.toLowerCase(), provider);
  });
  test(`${provider}: automatic send uses its composer adapter`, async () => {
    const c = composer({ provider }); const result = await c.request();
    assert.equal(result.sent, true); assert.equal(c.submissions(), 1);
  });
  test(`${provider}: manual mode fills the composer without submitting`, async () => {
    const c = composer({ provider }); const result = await c.request('字幕本文', false);
    assert.equal(result.manual, true); assert.equal(c.submissions(), 0); assert.equal(c.input.innerText, '字幕本文');
  });
}
test('unrecognized saved provider falls back to ChatGPT', async () => {
  const b = background({ provider: 'unknown' });
  await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, text: '字幕', prompt: '整形' });
  assert.equal(new URL(b.createdUrl()).hostname, 'chatgpt.com');
  assert.equal(b.deliveredMessage().provider, 'chatgpt');
});
test('manifest loads shared adapters on all three supported AI hosts', () => {
  const manifest = JSON.parse(read('manifest.json'));
  for (const host of ['chatgpt.com', 'gemini.google.com', 'claude.ai']) {
    assert.ok(manifest.host_permissions.includes(`https://${host}/*`));
    const entry = manifest.content_scripts.find((entry) => entry.matches.includes(`https://${host}/*`));
    assert.deepEqual(entry.js, ['ai-config.js', 'ai-inject.js']);
  }
});

test('ChatGPT composer works without prompt-textarea id or send-button test id', async () => {
  const c = composer(); const result = await c.request();
  assert.equal(result.sent, true); assert.equal(c.inserts(), 1);
});
test('a hidden first match does not hide the visible composer', async () => {
  const c = composer({ hiddenFirst: true }); assert.equal((await c.request()).sent, true);
});
test('waits for a composer that hydrates after the old five-second retry budget', async () => {
  const c = composer({ inputAfterAttempts: 15 }); assert.equal((await c.request()).sent, true);
});
test('programmatic reinjection does not register a second sender', async () => {
  const c = composer(); c.reload(); c.reload();
  assert.equal(c.registrations(), 1); assert.equal((await c.request()).sent, true); assert.equal(c.submissions(), 1);
});
test('missing permission is reported before opening a tab or delivering a prompt', async () => {
  const b = background({ provider: 'gemini', allowed: false });
  const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, prompt: '整形' });
  assert.equal(result.ok, false); assert.match(result.error, /アクセスが許可されていません/);
  assert.equal(b.createdUrl(), undefined); assert.equal(b.deliveries(), 0);
});
test('failed recovery injection gives an actionable permission error without sending', async () => {
  const b = background({ provider: 'claude', connectionFailures: 1, injectionError: 'Missing host permission' });
  const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, prompt: '整形' });
  assert.equal(result.ok, false); assert.match(result.error, /サイトアクセス権限/); assert.equal(b.deliveries(), 0);
});
for (const provider of ['gemini', 'claude']) {
  test(`${provider}: recovers a missing content script before delivering exactly once`, async () => {
    const b = background({ provider, connectionFailures: 1 });
    const result = await b.request({ type: 'YT_TX_START_TIDY', tabId: 1, prompt: '整形' });
    assert.equal(result.ok, true); assert.equal(b.injections(), 1); assert.equal(b.deliveries(), 1);
  });
}

for (const allowed of [true, false]) {
  test(`popup requests the selected host directly from the click before any awaits (${allowed ? 'granted' : 'denied'})`, async () => {
    const calls = [];
    const elements = Object.fromEntries(['out','status','run','action-row','tidy','download','copy','settings','provider-name'].map((id) => [id, {value:'',listeners:{},setAttribute(){},addEventListener(name,fn){this.listeners[name]=fn;}}]));
    let requested;
    const api = {
      runtime:{ sendMessage: async (msg) => {calls.push('send'); assert.equal(msg.provider,'gemini'); return {ok:true,sent:true,providerName:'Gemini'};} },
      permissions:{request: (permissions) => { calls.push('permission'); requested=permissions; return Promise.resolve(allowed); }},
      tabs:{query:async()=>[{id:1,url:'https://www.youtube.com/watch?v=test'}]},
      storage:{sync:{get:async(defaults)=>{calls.push('storage'); return {...defaults,provider:'gemini'};}}, session:{get:async()=>({})}},
    };
    run('popup/popup.js', {browser:api,navigator:{clipboard:{writeText:async()=>{calls.push('copy');}}},document:{querySelector:s=>elements[s.slice(1)],getElementById:id=>elements[id]}});
    await new Promise(setImmediate);
    elements.out.value='字幕'; calls.length=0;
    const pending=elements.tidy.listeners.click();
    assert.equal(calls[0],'permission'); assert.equal(requested.origins[0],'https://gemini.google.com/*');
    await pending;
    assert.equal(calls.includes('send'),allowed);
    assert.equal(elements.tidy.disabled,false);
    if (!allowed) assert.match(elements.status.textContent,/アクセスを許可/);
    else assert.equal(elements.status.textContent,'入力が完了しました');
    assert.equal(elements['provider-name'].textContent,'現在のAI: Gemini');
  });
}

test('rich-text paragraph spacing is accepted without overwriting or duplicating content', async () => {
  const c = composer({draft:'第一段落\n\n\n第二段落'});
  const result=await c.request('第一段落\n\n第二段落',false);
  assert.equal(result.ok,true); assert.equal(c.inserts(),0); assert.equal(c.input.innerText,'第一段落\n\n\n第二段落');
});

for (const provider of ['chatgpt','gemini','claude']) {
  test(`${provider}: unconfirmed submission does not show a page notice or retry`, async () => {
    const c=composer({provider,confirmed:false});
    const result=await c.request();
    assert.equal(result.ok,true); assert.equal(result.sent,false);
    assert.equal(c.notices(),0); assert.equal(c.submissions(),1);
  });
  test(`${provider}: background status describes insertion without an unconfirmed-send warning`, async () => {
    const b=background({provider,confirmed:false});
    const result=await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'});
    assert.equal(result.ok,true); assert.equal(result.sent,false);
    assert.equal(b.saved['tidy:1'],'入力が完了しました');
    assert.doesNotMatch(b.saved['tidy:1'],/自動送信|確認できません/);
  });
}
test('genuine insertion failure still displays an actionable notice',async()=>{
  const c=composer({draft:'既存の下書き'});
  const result=await c.request();
  assert.equal(result.ok,false); assert.equal(c.notices(),1); assert.equal(c.submissions(),0);
});

test('fresh settings default to manual submission',async()=>{
  const context={};vm.createContext(context);vm.runInContext(read('ai-config.js'),context);
  assert.equal(context.YTTextify.defaults.autoSend,false);
  const b=background({omitAutoSend:true});
  await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'});
  assert.equal(b.deliveredMessage().autoSend,false);
});
test('explicit saved automatic-send preference remains enabled',async()=>{
  const b=background({autoSend:true});
  await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'});
  assert.equal(b.deliveredMessage().autoSend,true);
});
test('missing automatic-send flag never submits',async()=>{
  const c=composer();const result=await c.requestWithoutPreference();
  assert.equal(result.manual,true);assert.equal(c.submissions(),0);
});

test('ChatGPT uses the original insertText path for multiline text and literal HTML characters',async()=>{
  const c=composer();const prompt='第一行\n\n<img src=x onerror=alert(1)> & 本文';
  assert.equal((await c.request(prompt,false)).ok,true);assert.equal(c.input.innerText,prompt);
  assert.equal(c.pastes(),0);assert.equal(c.commands().length,1);
  assert.equal(c.commands()[0].command,'insertText');assert.equal(c.commands()[0].text,prompt);
});
test('ChatGPT with no send button remains manual rather than dispatching Enter',async()=>{
  const c=composer({missingButton:true});assert.equal((await c.request()).sent,false);assert.equal(c.clicks(),0);
});
for(const provider of ['gemini','claude']) {
  test(`${provider} retains native text insertion without ChatGPT paste changes`,async()=>{
    const c=composer({provider});const prompt='第一行\n第二行';
    assert.equal((await c.request(prompt,false)).ok,true);assert.equal(c.pastes(),0);
    assert.equal(c.commands()[0].command,'insertText');assert.equal(c.input.innerText,prompt);
  });
}

for (const chrome of [false,true]) {
  for (const provider of ['chatgpt','gemini','claude']) {
    test(`${provider}: reconnects when navigation removes the listener after PING (${chrome?'callbacks':'promises'})`,async()=>{
      const b=background({chrome,provider,insertConnectionFailures:1});
      const result=await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'});
      assert.equal(result.ok,true);assert.equal(b.deliveries(),2);assert.equal(b.accepted(),1);assert.equal(b.probes(),2);
      assert.equal(b.saved['tidy:1'],'入力が完了しました');
    });
  }
}
test('waits for document loading and composer hydration before insertion',async()=>{
  const b=background({loadingReads:2,inputReadyAfter:2});
  assert.equal((await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'})).ok,true);
  assert.equal(b.probes(),3);assert.equal(b.injections(),0);assert.equal(b.deliveries(),1);assert.equal(b.reads(),5);
});
test('persistent missing receiver stops after three undelivered attempts with an actionable error',async()=>{
  const b=background({insertConnectionFailures:99});
  const result=await b.request({type:'YT_TX_START_TIDY',tabId:1,prompt:'整形'});
  assert.equal(result.ok,false);assert.equal(b.deliveries(),3);assert.equal(b.accepted(),0);
  assert.match(result.error,/画面切り替え中/);assert.doesNotMatch(result.error,/Receiving end/);
});

for (const chrome of [false,true]) {
  for(const youtubeURL of ['https://www.youtube.com/watch?v=example','https://www.youtube.com/shorts/example']) {
    test(`first extraction recovers a missing script without reload (${chrome?'Chrome':'Firefox'}, ${youtubeURL})`,async()=>{
      const b=background({chrome,youtubeURL,extractionFailures:1});
      const result=await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1});
      assert.equal(result.ok,true);assert.equal(b.extractions(),2);assert.equal(b.injections(),1);
      assert.equal(b.injectedFiles[0].join(','),'content.js');assert.equal(b.saved['draft:1'].text,'字幕本文');
    });
  }
}
test('normal extraction does not inject another content script',async()=>{
  const b=background();assert.equal((await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1})).ok,true);
  assert.equal(b.injections(),0);assert.equal(b.extractions(),1);
});
test('extraction with an ambiguous response failure is never repeated',async()=>{
  const b=background({extractionError:'The message port closed before a response was received.'});
  assert.equal((await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1})).ok,false);
  assert.equal(b.injections(),0);assert.equal(b.extractions(),1);
});
test('extraction recovery does not target a different video after navigation',async()=>{
  const b=background({extractionFailures:1,extractionNavigates:true});
  const result=await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1});
  assert.equal(result.ok,false);assert.match(result.error,/動画が切り替わり/);assert.equal(b.injections(),0);
});
test('extraction refuses unsupported page URLs without messaging or injection',async()=>{
  const b=background({youtubeURL:'https://example.com/watch?v=example'});
  assert.equal((await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1})).ok,false);
  assert.equal(b.extractions(),0);assert.equal(b.injections(),0);
});
test('extraction recovery reports missing injection permission',async()=>{
  const b=background({extractionFailures:1,injectionError:'Missing host permission'});
  const result=await b.request({type:'YT_TX_RUN_EXTRACT',tabId:1});
  assert.equal(result.ok,false);assert.match(result.error,/サイトアクセス権限/);assert.equal(b.extractions(),1);
});
test('reinjecting the extraction script registers exactly one listener',()=>{
  let registrations=0;
  const context={browser:{runtime:{onMessage:{addListener(){registrations++;}}}},console};
  vm.createContext(context);vm.runInContext(read('content.js'),context);vm.runInContext(read('content.js'),context);
  assert.equal(registrations,1);
});

test('Chrome worker imports shared configuration and registers listeners without a DOM',()=>{
  let imports=0,messageListeners=0,removedListeners=0;
  const context={chrome:{runtime:{onMessage:{addListener(){messageListeners++;}}},tabs:{onRemoved:{addListener(){removedListeners++;}}}},console,URL,setTimeout};
  vm.createContext(context);
  context.importScripts=(file)=>{assert.equal(file,'ai-config.js');imports++;vm.runInContext(read(file),context);};
  vm.runInContext(read('background.js'),context);
  assert.equal(imports,1);assert.equal(messageListeners,1);assert.equal(removedListeners,1);
  assert.equal(context.YTTextify.defaults.autoSend,false);
});
test('Chrome package declares only its service worker and Chrome-compatible manifest fields',()=>{
  const m=JSON.parse(read('manifest.json'));
  assert.deepEqual(m.background,{service_worker:'background.js'});
  assert.equal(m.browser_specific_settings,undefined);assert.equal(m.action.default_area,undefined);
  assert.equal(m.version,'1.1.1');assert.ok(m.icons['128']);assert.ok(m.action.default_icon['16']);
});
