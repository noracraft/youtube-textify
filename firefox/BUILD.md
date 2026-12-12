# Firefox 1.1.1 — build and review instructions

This source corresponds to the current unsigned Firefox XPI. JavaScript, HTML and CSS are unminified and copied verbatim into the package. There are no external libraries, transpilers, bundlers, API keys, or downloaded executable code.

## Build

Requirements: Python 3.9 or newer, standard library only. No install step or network is needed.

```sh
python3 build_xpi.py
```

The output is `youtube-textify-1.1.1-firefox-unsigned.xpi`. The file list is explicit in `build_xpi.py`. ZIP ordering, timestamps and permissions are fixed. Tests, documentation and the packaging script are excluded from the XPI.

## Test

Requirements: Node.js 18 or newer. No npm dependencies are needed.

```sh
node --test tests/reliability.test.cjs
```

The automated tests cover extraction fallback, composer detection, host access, script recovery, duplicate-send prevention, silent uncertain-send results, manual-send defaults and preservation of explicit preferences. They use mocked browser APIs and composers; they do not submit prompts to AI websites.

## Manual review

- Firefox 142 or later; Manifest V3. Existing ID preserved: `youtube-textify@noracraf.com`. Version 1.1.1 supersedes the submitted 1.1.0 release.
- Firefox uses `background.scripts`. The Chrome-only manifest fields are removed from this Firefox package. Shared background code contains an `importScripts` fallback, which is skipped in Firefox because the configuration is loaded first.
- Open a captioned YouTube watch page, reload it after installing, and use the extension action's 「抽出する」 button. 「保存」 downloads a text file.
- 「設定」 selects ChatGPT/Gemini/Claude and edits the shared prompt. 「プロンプトを自動送信する」 is off by default and marked Beta. Existing explicitly saved preferences are retained.
- 「AI整形」 requests access to the selected AI host from the user click, opens a new chat and inserts the prompt. Default behavior stops at insertion. If the user enables automatic submission, the extension attempts to click the send button at most once. Failure to confirm submission does not produce a warning; actual insertion failures are reported.
- Appropriate AI service accounts may be required; no developer account, paid API or API key is required. ChatGPT uses a temporary chat. Gemini and Claude use ordinary new chats, governed by the services' settings.
- `scripting` is used only to inject bundled composer scripts if a readiness probe finds no listener. Script reinjection is idempotent. A prompt with unknown delivery state is never automatically replayed.
- `websiteContent` is declared for transferring subtitles and formatting instructions to the user-selected AI website. There is no developer backend, analytics, advertising or remotely loaded executable code.
- Settings use browser sync storage if available. Text, source-tab URL and job status use session storage and are removed on source-tab closure or session end.
- The 512px icon is the author's provided asset and is used in the manifest, toolbar and settings page.
- Listing copy in `docs/amo-*` must be applied separately in AMO. The manifest description uses the author's 121-character short version; the AMO summary retains the original 143-character version.

## Validation scope

Automated tests pass. Settings layout, selection, save/reload and the default manual-send setting were verified in a local browser preview. Current ChatGPT composer attributes were inspected during the earlier fix; multiline insertion was checked with local fixtures for all three providers. End-to-end submission through the installed Firefox extension on logged-in AI services remains unverified.

This file is an unsigned submission package. It has not been uploaded, published or signed through Mozilla.

## 今回の表示修正

- Firefoxの新規インストール時にツールバーへ配置するため、action.default_areaをnavbarに設定。既存プロファイルが記憶する配置は変更しません。
- 拡張機能一覧・ツールバー・設定画面のアイコンを、提供された紫色アイコンに統一。旧アイコンのキャッシュとの区別のため参照先をicons/textify-ai512.pngへ変更（元画像と同一内容）。
- 設定画面のAIサービス表記を修正し、自動送信の「オフにすると入力まで行います…」を削除。
- バージョン1.1.1、自動送信の初期値オフを維持。

Mozilla仕様: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/action#default_area

## ChatGPTの貼り付け方式を差し戻し

改行対策として追加したpasteイベント・DataTransfer・insertHTML処理をすべて削除し、ai-inject.jsを改行対策前と同一のinsertText方式へ戻しました。ChatGPTの改行表示の問題は残る可能性がありますが、ユーザーが貼り付け動作を確認していた方式を優先しています。

送信ボタンクリック方式、入力欄の下書き保護、二重送信防止、接続切断時の未到達指示の再接続、現在のAI表記、自動送信の初期値オフは維持。Gemini/Claudeも従来と同じinsertText方式です。バージョン1.1.1、内部composerRevisionは6。

検証: 自動テスト68件。実際のChatGPTでの復旧は未確認です。

## 初回抽出のスクリプト不足を復旧

インストール時点ですでに開いていたYouTubeタブや、トップ画面から動画へページ内遷移したタブでは、動画ページ限定の静的コンテンツスクリプトがない状態になり得ます。抽出時にReceiving end does not existとなった場合だけ、現在の動画URLを確認し、同梱content.jsをメインフレームへ注入して再試行します。二重登録を防止し、応答ポート切断など処理済みか不明な失敗は繰り返しません。

68件の自動テストで初回スクリプト不足、通常時、権限不足、動画切り替え、二重注入を確認。インストール直後の実機検証は未実施です。版番号は1.1.1を維持。
