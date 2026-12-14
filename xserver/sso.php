<?php
/**
 * テラの通行証を確かめて、このシステムのログイン状態を作る。
 * ログインしていなくても呼べる（受け口 sso.html から呼ばれる）。
 */
declare(strict_types=1);
require __DIR__ . '/_sso.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function sso_out(array $o, int $code = 200): void { http_response_code($code); echo json_encode($o, JSON_UNESCAPED_UNICODE); exit; }

if ($_SERVER['REQUEST_METHOD'] !== 'POST') sso_out(['ok' => false, 'error' => 'POST だけ受け付けます'], 405);
// 別のサイトからの送りつけを断る（同じサーバーの sso.html からだけ受ける）
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$oh = (string)parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '');
if ($origin !== '' && strcasecmp($oh, (string)($_SERVER['HTTP_HOST'] ?? '')) !== 0) sso_out(['ok' => false, 'error' => '呼び出し元が違います'], 403);

$req = json_decode(file_get_contents('php://input') ?: '', true);
$token = is_array($req) && is_string($req['token'] ?? null) ? $req['token'] : '';
unset($req);
if (strncmp($token, 'ns1.', 4) !== 0 || strlen($token) > 4096) sso_out(['ok' => false, 'error' => '通行証の形が違います'], 400);

$u = psm_terra_check($token);
$token = '';
if (!$u['ok']) sso_out(['ok' => false, 'error' => $u['error']], 401);
if (!psm_allowed((string)$u['staff_id'], (string)($u['role'] ?? ''))) sso_out(['ok' => false, 'error' => 'このシステムを使える人に入っていません'], 403);

try { psm_login($u); } catch (Throwable $e) { sso_out(['ok' => false, 'error' => $e->getMessage()], 500); }
sso_out(['ok' => true]);
