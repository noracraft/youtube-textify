// Shared settings and site adapters. Loaded before popup/options/content scripts.
(() => {
  const providers = {
    chatgpt: {
      name: "ChatGPT", host: "chatgpt.com", url: "https://chatgpt.com/?temporary-chat=true",
      inputs: ['#prompt-textarea[contenteditable="true"]', 'textarea#prompt-textarea', 'textarea[data-id="prompt-textarea"]', '.ProseMirror[role="textbox"][contenteditable="true"]'],
      buttons: ['button[data-testid="send-button"]', 'button[aria-label="Send"]', 'button[aria-label="Send prompt"]', 'button[aria-label="送信"]', 'button[aria-label="送信する"]'],
      messages: '[data-message-author-role="user"]',
      description: "一時チャットを開きます。利用にはChatGPTへのログインが必要な場合があります。",
    },
    gemini: {
      name: "Gemini", host: "gemini.google.com", url: "https://gemini.google.com/app",
      inputs: ['.ql-editor[role="textbox"][contenteditable="true"]', 'rich-textarea .ql-editor[contenteditable="true"]'],
      buttons: ['button[aria-label="プロンプトを送信"]', 'button[aria-label="Send message"]', 'button[aria-label="Send prompt"]', 'button.send-button'],
      messages: 'user-query .query-text, user-query .query-content, [data-test-id="user-query"]',
      description: "Geminiの新しいチャットを開きます。Googleアカウントでのログインが必要です。会話はGemini側の設定に従って保存されます。",
    },
    claude: {
      name: "Claude", host: "claude.ai", url: "https://claude.ai/new",
      inputs: ['[data-testid="chat-input"][contenteditable="true"]', '.ProseMirror[contenteditable="true"]'],
      buttons: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label="メッセージを送信"]', 'button[data-testid="send-button"]'],
      messages: '[data-testid="user-message"], [data-message-author-role="user"]',
      description: "Claudeの新しいチャットを開きます。Claudeへのログインが必要です。会話はClaude側の設定に従って保存されます。",
    },
  };
  const defaultTemplate = `以下に示すテキストは、YouTube動画の字幕を抽出したものです。
句読点や改行が未整形で読みづらい状態のため、次のルールに準じた整形を行ってください。

▼整形ルール

1. 文の切れ目に「。」「、」などの句読点を補ってください。
2. 話のまとまりごとに、3〜4文程度の段落に分けてください。
3. 元の話し方の雰囲気はできるだけ残してください。
4. 明らかな誤変換や誤字があれば、文脈から自然な表現に修正してください。
5. 内容に変更は加えず、あくまで「読みやすく整形」することを優先してください。要約は極力行わないでください。

▼出力フォーマット

・整形済みの本文だけを出力してください。
・箇条書きや解説は不要です。

▼整形対象テキスト

{{text}}`;
  globalThis.YTTextify = {
    composerRevision: 6,
    providers,
    defaults: { provider: "chatgpt", autoSend: false, promptTemplate: defaultTemplate },
    getProvider: (id) => Object.hasOwn(providers, id) ? providers[id] : providers.chatgpt,
  };
})();
