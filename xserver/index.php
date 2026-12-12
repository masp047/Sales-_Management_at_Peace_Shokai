<?php
/**
 * 画面を出す前の確認：ログイン中でなければ「テラから開き直してください」を出す。
 * 画面本体は _app.html（外から直接は開けない）。
 */
declare(strict_types=1);
require __DIR__ . '/_sso.php';
$u = psm_user();
if (!$u) psm_relogin_page();
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
$html = file_get_contents(__DIR__ . '/_app.html');
$meta = '<meta name="psm-user" content="' . htmlspecialchars($u['name'] ?: $u['sid'], ENT_QUOTES) . '">';
// 最初の1か所（head の中）だけに足す
$at = strpos($html, '<meta name="psm-proxy" content="api.php">');
echo $at === false ? $html : substr_replace($html, $meta . "\n", $at, 0);
