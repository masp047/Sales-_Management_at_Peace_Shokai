<?php
/**
 * テラにボタンが付くまでの、テスト用の入口（合言葉でログイン）。
 * config.php の test_password が空なら使えない。テラでの確認が済んだら空にするか、このファイルを消す。
 * （テラの決まり：移行が終わるまで、ほかのログイン方法は残してよい）
 */
declare(strict_types=1);
require __DIR__ . '/_sso.php';
header('Cache-Control: no-store');
$pw = (string)(psm_cfg()['test_password'] ?? '');
if (strlen($pw) < 8) { http_response_code(404); exit('Not Found'); }

$msg = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  usleep(800000);                                  // 総当たりを遅くする
  if (hash_equals($pw, (string)($_POST['pw'] ?? ''))) {
    psm_login(['staff_id' => 'TEST', 'name' => 'テスト', 'email' => 'test', 'role' => 'test']);
    header('Location: ./'); exit;
  }
  $msg = '合言葉が違います';
}
header('Content-Type: text/html; charset=utf-8');
?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>ピース商会売上管理｜テスト用の入口</title>
<style>body{font-family:"Noto Sans JP",sans-serif;color:#1C2530;background:#fff;line-height:2.1;margin:0;display:grid;place-items:center;min-height:100vh}
main{max-width:28rem;padding:2rem;border-top:1px solid #D9DDE1;border-bottom:1px solid #D9DDE1}h1{font-size:1.2rem;margin:0 0 .5rem}
input{font:inherit;padding:6px 10px;border:1px solid #D9DDE1;border-radius:8px;width:16rem}
button{font:inherit;padding:6px 18px;border-radius:8px;background:#1656A5;color:#fff;border:1px solid #1656A5;cursor:pointer}.err{color:#B3261E}</style></head>
<body><main><h1>ピース商会売上管理</h1><p>テスト用の入口です（テラのボタンができるまで）。</p>
<form method="post"><p><input type="password" name="pw" placeholder="合言葉" autofocus required></p><p><button>入る</button></p></form>
<p class="err"><?= htmlspecialchars($msg, ENT_QUOTES) ?></p></main></body></html>
