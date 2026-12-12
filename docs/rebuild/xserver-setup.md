# テスト版を Xserver に置く（アプリ v01.06）

Xserver 版は、画面（`index.html`）と、GAS へ中継する `api.php` の2つで動きます。GAS の URL と合言葉はサーバーの `config.php` にだけ置くので、画面での「接続の設定」はいりません。GAS 側（台帳・Drive・Claude API・月次報告書）は今のまま使います。

## 1. 置くファイル（リポジトリの `xserver/` フォルダ）

| ファイル | 役目 |
| :--- | :--- |
| `index.html` | 画面（`web/index.html` から `tools/build-xserver.sh` で作ったもの） |
| `api.php` | 画面からの呼び出しを GAS に中継する |
| `config.sample.php` | 設定の見本。これを写して `config.php` を作る |
| `.htaccess` | `config.php` を外から読めなくする。Basic 認証の書き方の見本つき |

## 2. 手順

1. Xserver のサーバーパネルの「ファイル管理」か FTP で、置きたいサブディレクトリ（例：`public_html/peace/`）を作る。
2. 上の4つのファイルをそのサブディレクトリに上げる。
3. `config.sample.php` を写して `config.php` という名前にし、中の2つの値を入れる。
   - `gas_url`：GAS のウェブアプリの URL（…/exec）
   - `gas_key`：GAS のスクリプトプロパティ `API_KEY` の値
4. ログインをかける。テストの間は、サーバーパネルの「**アクセス制限**」でそのサブディレクトリにユーザー名とパスワードを設定するのがいちばん簡単です。
5. ブラウザで `https://（ドメイン）/（サブディレクトリ）/` を開き、ホームに「台帳につながりました」と出れば完了です。

## 3. 更新するとき

- 画面を直したら `xserver/index.html` を上げ直すだけです。`config.php` は上げ直しません。
- GAS を直したときは、今までどおり GAS に貼り直して「デプロイを管理」→「新バージョン」。

## 4. 本番との違い

- テスト版は Claude API を GAS から呼んでいます。本番では Xserver（PHP）から呼ぶ形に移します（全体設計書 4章）。
- 認証は、本番の方法の指示をいただいてから替えます。
