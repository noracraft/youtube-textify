# Chrome 1.1.1 ビルド・検証

Python 3.9以降の標準ライブラリーのみでビルドできます。依存パッケージやネットワークは不要です。

```sh
python3 build_chrome.py
```

出力: youtube-textify-1.1.1-chrome.zip。manifest.jsonがZIP直下にあり、実行ファイルとアイコン、LICENSEのみを収録。説明書・テスト・ビルドスクリプトは提出用ZIPに含めません。ZIP順序・日時・パーミッションを固定しています。

```sh
node --test tests/reliability.test.cjs
```

Node.js 18以降、外部依存なし。70件のテストにはChromeのコールバックAPI、service worker起動時のimportScripts、送信前後の接続切断、二重送信防止、初期値オフ、3サービスの入力を含みます。ブラウザーAPIを模したテストで、Chrome実機へのインストールとログイン済みAIサービスへの通し動作は未検証です。

## Chrome向けの差分

- background.service_workerを使用。Firefox向けのbackground.scripts、browser_specific_settings、action.default_areaは除外。
- Chrome 121以降。通常の同期/セッションストレージを使用。
- ユーザー提供の512pxアイコンを原本として、16/32/48/128pxのPNGを縮小生成。生成済み画像を収録するため、再ビルドに画像処理ツールは不要。原本自体は変更していません。
- ChatGPTの入力処理は改行対策前へ差し戻した最新版。Gemini/Claudeと共有のinsertText方式、送信はボタンクリック方式。
- 自動送信は初期値オフ。既存の保存設定は引き継ぎます。
- ツールバーへのピン留めは利用者が拡張機能メニューから行います。

Chrome Web Store向けZIPを作成した段階で、アップロードや公開、CRX署名は実施していません。1.1.1が既にストアに登録されている場合は提出時に版番号を確認してください。

参考: https://developer.chrome.com/docs/webstore/prepare
参考: https://developer.chrome.com/docs/extensions/reference/api/action

## 初回抽出対策

インストール前から開いていたYouTubeタブやYouTubeトップからのページ内遷移でcontent.jsが未読み込みの場合、抽出ボタン操作時に同梱スクリプトを注入して復旧します。未到達のエラーだけ再試行し、URLの変更・二重登録を検査します。初回インストール実機での通し動作は未検証です。
