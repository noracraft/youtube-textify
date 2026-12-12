# YouTube字幕抽出くん with AI整形 — Chrome 1.1.1

YouTube字幕を抽出し、ChatGPT・Gemini・Claudeの選択したサービスへ整形プロンプトとともに渡す拡張機能です。サービスへのログインが必要になる場合があります。APIキーは使用しません。

Chrome 121以降、Manifest V3。自動送信は初期設定でオフ、Beta機能です。ChatGPTは改行対策を差し戻したinsertText方式です。各サービスの画面更新などにより自動入力・送信が動作しない場合があります。

## インストールして確認

提出用ZIPを展開し、chrome://extensions を開いてデベロッパーモードをオンにし、「パッケージ化されていない拡張機能を読み込む」でmanifest.jsonがあるフォルダーを選びます。YouTubeページを再読み込みしてから使用してください。Chromeではツールバーへのピン留めは拡張機能メニューから利用者が行います。

## ビルドと提出

BUILD.mdを参照。Chrome Web Storeには提出用ZIPをアップロードします。ソースZIPは説明書とテストを含む開発用です。公開・アップロードは実施していません。

プライバシーの説明はdocs/privacy-policy.md、リリースノート案はdocs/release-notes-ja.txtを参照。ストアのプライバシー回答・説明・画像は管理画面で別途設定してください。
