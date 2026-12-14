# 介護きろく（Webアプリ）

音声やキーボードで介護の記録をつけ、PDF・CSVで書き出せるアプリです。
画面は GitHub Pages、ログインとデータ保存は Firebase で動きます。
データはログインした本人しか読めません（firestore.rules で制限）。

## ファイル

| ファイル | 内容 |
|---|---|
| index.html / style.css / app.js | アプリ本体 |
| config.js | Firebaseの設定（自分で貼り付ける） |
| firestore.rules | 本人だけが読み書きできるルール |
| manifest.json / icon-*.png | ホーム画面用のアイコンと設定 |

## 準備（PCで1回だけ）

### 1. Firebaseプロジェクトを作る
1. https://console.firebase.google.com で「プロジェクトを追加」（名前は例：kaigo-kiroku）
2. Googleアナリティクスはオフでよい

### 2. Googleログインをオンにする
1. 「構築 → Authentication → 始める」
2. 「Sign-in method」→「Google」を有効にして保存

### 3. GitHub PagesのURLを許可する
1. Authentication →「設定」→「承認済みドメイン」
2. 「ドメインを追加」で `あなたのユーザー名.github.io` を追加

### 4. Webアプリを登録して設定をコピー
1. プロジェクトの設定（⚙）→「マイアプリ」→ `</>`（ウェブ）を追加
2. 表示された `firebaseConfig` の中身を **config.js** に貼り付ける
   （apiKeyなどは公開されても問題ない値です。データはルールで守られます）

### 5. Firestore（データベース）を作る
1. 「構築 → Firestore Database → データベースを作成」
2. 場所は `asia-northeast1（東京）`、本番環境モードで作成
3. 「ルール」タブを開き、**firestore.rules** の中身を全部貼り付けて「公開」

### 6. GitHub Pagesで公開
1. GitHubで新しいリポジトリを作る（例：kaigo-kiroku）
2. このフォルダのファイルを全部アップロード（「Add file → Upload files」）
3. Settings → Pages → Branch を `main` / `/(root)` にして保存
4. 数分後 `https://あなたのユーザー名.github.io/kaigo-kiroku/` で開ける

※ 無料プランのGitHubではリポジトリは公開になりますが、中身はアプリのコードだけです。
　 介護の記録はFirebaseにあり、お母さんのアカウント以外からは読めません。

## お母さんのiPhoneに入れる
1. URLを **Safari** で開く（LINEで送った場合は「Safariで開く」を選ぶ）
2. 共有ボタン（□に↑）→「ホーム画面に追加」→「追加」
3. ホーム画面のアイコンから開き、「Googleでログイン」

## 使い方
- 🎤「話す」を押して話す →「。」ごとに箇条書きになる → 「記録する」
- マイクボタンが動かないときは、キーボードのマイクで音声入力できます
- 記録をタップすると直したり削除したりできます
- 「書き出し」で期間を選び、PDF / CSV を作って「共有」→ LINEなどで送れます
- 電波がないときも記録でき、電波が戻ると自動で保存されます

## うまくいかないとき
- **ログインで「auth/unauthorized-domain」** → 手順3のドメインを確認
- **ログインできない（ホーム画面から開いたとき）** → 一度Safariで開いてログインできるか確認
- **記録が「読み込めませんでした（permission-denied）」** → 手順5のルールを公開したか確認
