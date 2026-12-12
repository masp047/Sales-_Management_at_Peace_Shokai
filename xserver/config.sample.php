<?php
// このファイルを config.php という名前で写し、値を入れてください。
// config.php はリポジトリに入れません（.gitignore 済み）。
return [
  'gas_url' => 'https://script.google.com/macros/s/XXXXXXXX/exec', // GAS のウェブアプリの URL
  'gas_key' => 'GAS のスクリプトプロパティ API_KEY の値',
  // ログイン状態の署名に使う、でたらめな長い文字列（32文字以上）。人に見せない。
  // 作り方の例：サーバーパネルのターミナルで  php -r 'echo bin2hex(random_bytes(32));'
  'session_secret' => 'ここに64文字ほどのでたらめな文字列',
  // 使える人を絞るとき。空のままなら、テラでログインできる人は全員使える。
  'allowed_roles' => [],          // 例: ['admin', 'manager']（テラの role の値）
  'allowed_staff' => [],          // 例: ['S0011']（テラの社員番号）
  // テラのボタンができるまでのテスト用の入口 test-login.php の合言葉（8文字以上）。空なら使えない。
  'test_password' => '',
];
