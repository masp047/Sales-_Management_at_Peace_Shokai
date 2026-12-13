<?php
/**
 * ピース商会売上管理（Xserver 版）：画面からの呼び出しを GAS に中継する。
 * GAS の URL と合言葉は config.php にだけ置き、画面には出さない。
 */
declare(strict_types=1);
require __DIR__ . '/_sso.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function out(array $o, int $code = 200): void { http_response_code($code); echo json_encode($o, JSON_UNESCAPED_UNICODE); exit; }

if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['ok' => false, 'error' => 'POST だけ受け付けます'], 405);
// データの読み書きは、ログイン中の人だけ
$user = psm_user();
if (!$user) out(['ok' => false, 'login' => false, 'error' => 'テラから開き直してください', 'terra' => TERRA_TOP], 401);
$cfgFile = __DIR__ . '/config.php';
if (!is_file($cfgFile)) out(['ok' => false, 'error' => 'config.php がありません（config.sample.php を写して作ってください）'], 500);
$cfg = require $cfgFile;

$raw = file_get_contents('php://input');
$req = json_decode($raw ?: '', true);
if (!is_array($req) || !isset($req['action']) || !is_string($req['action']) || !preg_match('/^[A-Za-z]{2,40}$/', $req['action'])) {
  out(['ok' => false, 'error' => '呼び出しの形が違います'], 400);
}
// 画面が直接 GAS を呼ぶための通行証（10分）。合言葉そのものは渡さず、合言葉で署名した札を渡す
$gasUrl = (string)($cfg['gas_url'] ?? '');
if (is_file(__DIR__ . '/_gas.php')) { $g = require __DIR__ . '/_gas.php'; if (!empty($g['gas_url'])) $gasUrl = (string)$g['gas_url']; }
if ($req['action'] === 'diagRelay') {   // 原因調べ：Xserver から合言葉なしの POST が通るか
  $c = curl_init($gasUrl);
  curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => '{"action":"diag"}', CURLOPT_HTTPHEADER => ['Content-Type: text/plain;charset=utf-8'], CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_POSTREDIR => 0, CURLOPT_TIMEOUT => 60]);
  $r = (string)curl_exec($c); $h = (string)parse_url((string)curl_getinfo($c, CURLINFO_EFFECTIVE_URL), PHP_URL_HOST); curl_close($c);
  $j = json_decode($r, true);
  out(is_array($j) && !empty($j['ok']) ? ['ok' => true] : ['ok' => false, 'error' => '行き先 ' . $h . ' ' . mb_substr(trim(preg_replace('/\s+/u', ' ', strip_tags($r))), 0, 60)]);
}
if ($req['action'] === 'ticket') {
  $exp = time() + 600;
  $p = rtrim(strtr(base64_encode(json_encode(['sid' => $user['sid'], 'name' => $user['name'], 'exp' => $exp], JSON_UNESCAPED_UNICODE)), '+/', '-_'), '=');
  $sig = rtrim(strtr(base64_encode(hash_hmac('sha256', $p, (string)$cfg['gas_key'], true)), '+/', '-_'), '=');
  out(['ok' => true, 'data' => ['gasUrl' => $gasUrl, 'ticket' => $p . '.' . $sig, 'exp' => $exp, 'name' => $user['name'] ?: $user['sid']]]);
}
$body = json_encode(['key' => $cfg['gas_key'], 'action' => $req['action'], 'payload' => $req['payload'] ?? new stdClass(),
  'user' => ['staff_id' => $user['sid'], 'name' => $user['name']]], JSON_UNESCAPED_UNICODE);

$ch = curl_init($gasUrl);
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_POSTFIELDS => $body,
  CURLOPT_HTTPHEADER => ['Content-Type: text/plain;charset=utf-8', 'Accept: application/json'],
  CURLOPT_USERAGENT => 'PeaceShokaiSales/1.0 (+Xserver)',
  CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,  // IPv6 で Google に断られることがあるため IPv4 でつなぐ
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_FOLLOWLOCATION => true,   // GAS は応答を別の場所へ転送するので、たどる
  CURLOPT_POSTREDIR => 0,           // 転送先には GET でたどる（GAS の作法）
  CURLOPT_CONNECTTIMEOUT => 15,
  CURLOPT_TIMEOUT => 330,           // 読み取りや報告書づくりは時間がかかる
]);
$res = curl_exec($ch);
$code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$err = curl_error($ch);
$eff = curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
curl_close($ch);
if ($res === false) out(['ok' => false, 'error' => 'GAS につながりませんでした：' . $err], 502);
$json = json_decode($res, true);
if (!is_array($json)) {
  // 何が返ってきたかの手がかり（ページの題名と、最後にたどり着いた場所）を添える
  $title = preg_match('/<title>(.*?)<\/title>/is', (string)$res, $m) ? trim(html_entity_decode(strip_tags($m[1]))) : '';
  $text = trim(preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags(preg_replace('/<(script|style)\b.*?<\/\1>/is', '', (string)$res)))));
  $host = (string)parse_url((string)$eff, PHP_URL_HOST);
  out(['ok' => false, 'error' => 'GAS の答えが読めませんでした（HTTP ' . $code . '、行き先 ' . $host . '、呼び先 ' . '…' . substr((string)preg_replace('#^.*/s/([^/]+)/.*$#', '$1', $gasUrl), -6) . '（' . (is_file(__DIR__ . '/_gas.php') ? '自動' : 'config.php') . '）、題名「' . mb_substr($title, 0, 80) . '」、中身「' . mb_substr($text, 0, 160) . '」）'], 502);
}
echo $res;
