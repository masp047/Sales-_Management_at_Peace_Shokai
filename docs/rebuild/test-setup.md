# テスト版の置き方（v01.01 土台）

テスト版は **GitHub Pages（画面）＋ GAS（台帳と Drive の処理）** で動かします。マスダさんの作業は次の4つです。

## 1. リポジトリを公開にして、Pages を有効にする

1. GitHub のリポジトリ → **Settings → General → Danger Zone → Change repository visibility** で **Public** にする。
2. **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にする。
3. この変更（PR）を main にマージすると、`web/` の画面が Pages に出ます。URL は `https://masp047.github.io/Sales-_Management_at_Peace_Shokai/` です。

公開すると、ソースと今までの履歴（請求書様式の振込先・Drive の ID など）は誰でも見られます。証憑・台帳の中身は Drive にあるので外には出ません。

## 2. GAS のプロジェクトを作る

1. https://script.google.com で「新しいプロジェクト」を作り、名前を「ピース商会売上管理_テスト版」にする。
2. 左の歯車（プロジェクトの設定）で「appsscript.json マニフェスト ファイルをエディタで表示する」に印を付ける。
3. リポジトリの `gas/` にあるファイルを、同じ名前で作って中身を貼る：`appsscript.json`・`Config.gs`・`Setup.gs`・`Db.gs`・`Api.gs`。
4. 関数 **setupTest** を選んで「実行」。許可を求められたら許可する。
   - マイドライブに「ピース商会売上管理_テスト版」フォルダ（台帳・仕入証憑・発行書類・月次報告書）と、「マスタ」「台帳_2026年度」のスプレッドシートができます。
   - 本物の「ピース商会売上報告書.xlsm」には触れません。

## 3. Claude API のキーを入れて、Web アプリとして公開する

1. プロジェクトの設定 → **スクリプト プロパティ** に `CLAUDE_API_KEY` を追加し、Claude API のキーを入れる（取り込みの段で使います）。
2. 同じ所にある `API_KEY` の値（合言葉）を控える。
3. 右上の **デプロイ → 新しいデプロイ → 種類：ウェブアプリ**。実行ユーザー＝自分、アクセスできるユーザー＝**全員**。
4. 出てきた **ウェブアプリの URL**（…/exec）を控える。

アクセスは「全員」ですが、合言葉が合わない呼び出しには何も返しません。

## 4. 画面を開いて、つながりを確かめる

1. Pages の URL を開く。最初は「接続の設定」が出ます。
2. GAS の URL と合言葉を入れて「保存してつながりを確かめる」。
3. ホームに「台帳につながりました（v01.01・テスト版）」と件数が出れば、土台はできています。

合言葉と URL はその端末のブラウザにだけ記憶します。

## 5. 新しい版を GAS に入れ直すとき（v01.02 から）

1. リポジトリの `gas/` で変わったファイルを、GAS の同じ名前のファイルに貼り直す。新しいファイルは「＋」→「スクリプト」で作る。
   - v01.02：新しく `Claude.gs`・`Evidence.gs`。変更は `Api.gs`・`Config.gs`・`Setup.gs`。
2. 右上の「デプロイ」→「**デプロイを管理**」→ 鉛筆（編集）→ バージョン「**新バージョン**」→「デプロイ」。
   - 「新しいデプロイ」にすると URL が変わってしまうので、必ず「デプロイを管理」から更新します。
3. 画面（Pages）は、変更を main にマージすると自動で新しくなります。フッターの版で確かめられます。

## 6. v01.05（残りの画面を全部）を入れるとき

1. `gas/` のファイルを全部、GAS に貼り直す（新しく `Issue.gs`・`Report.gs`・`Admin.gs`。`Pricing.gs`・`Api.gs`・`Config.gs`・`Setup.gs` も変更）。
2. **setupTest** をもう一度実行する（作成済みの物は作り直さず、マスタ_設定に足りない項目だけ足します）。
3. **installMonthlyTrigger** を1回実行する（毎日23時台に「今日が月次報告書を作る日か」を確かめる自動実行が入ります）。カレンダーの許可を求められたら許可します（日本の祝日を見るため）。
4. 「デプロイを管理」→ 鉛筆 →「新バージョン」で更新。

## 7. GAS を自動で更新する（v01.10〜）

GitHub に GAS のコードが入るたびに、GitHub Actions（`.github/workflows/deploy-gas.yml`）が GAS に貼り付け、**今のデプロイを新バージョンにします**。URL は変わらないので、config.php も直さなくてよくなります。

最初に一度だけ（GAS を持っている Google アカウントで）：

1. https://script.google.com/home/usersettings を開き、「Google Apps Script API」を **オン** にする。
2. パソコンの PowerShell で `npx @google/clasp@2.4.2 login` を実行し、開いたブラウザで許可する。
3. できたファイル `C:\Users\（名前）\.clasprc.json` をメモ帳で開き、中身を全部コピーする。
4. GitHub のリポジトリの Settings → Secrets and variables → Actions に3つ入れる。
   - `CLASPRC_JSON`：3 でコピーした中身
   - `GAS_SCRIPT_ID`：GAS の「プロジェクトの設定」の「スクリプト ID」
   - `GAS_DEPLOYMENT_ID`：config.php の gas_url のうち `/s/` と `/exec` の間の文字

これ以降、GAS を手で貼り直したり「デプロイを管理」で新バージョンにしたりする作業はいりません。「新しいデプロイ」を作ると URL が変わってつながらなくなるので、作らないでください。
