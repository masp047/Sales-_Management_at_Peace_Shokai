# ピース商会 売上管理

メーカーからの請求書・納品書などの証憑を読み取って商品ごとに記帳し、粗利率から売買価格を決めて、売上・粗利を管理・月次報告するための仕組みです。

- 画面（Claude Artifact）: https://claude.ai/artifact/TdFMa3Fe182GcqpwZudNcC
- 画面のソース: [`artifact/index.html`](artifact/index.html)
- 設計とデータ定義: [`docs/design.md`](docs/design.md)

## Google Drive の構成（フォルダ「ピース商会」）

| 名前 | 種類 | ID |
|---|---|---|
| ピース商会_取引台帳 | スプレッドシート（シート「取引台帳」） | `15fRTvyg62NSZfOMwjtiGQJrVMXDS56XZwfIjnPjofkw` |
| 証憑_売上 | フォルダ | `1jpivCXU8Wr3bD04jyy67LVuT1nz_HMoW` |
| 証憑_仕入経費 | フォルダ | `1voJ5Abh-z_OoF7jFjdMl_rVaaK7F9njp` |
| 月次売上報告 | フォルダ | `1VJVUbsTOXNz8_EQUXPTUvdvdpyJeWT4y` |

## 更新の流れ

1. `artifact/index.html` を編集する
2. Claude に「Artifact に反映して」と頼む（publish）
3. 変更をコミットしてプルリクエストで残す
