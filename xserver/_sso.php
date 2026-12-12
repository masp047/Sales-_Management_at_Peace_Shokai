<?php
/**
 * ピース商会売上管理（Xserver 版）：テラ（T.E.R.R.A.）のログインを使う共通部品。
 * このファイルは外から直接開けない（.htaccess で止める）。
 *
 * ログイン状態は、このシステム自身の Cookie（署名つき、最長12時間）で持つ。
 * 通行証そのものはどこにも保存しない。
 */
declare(strict_types=1);

const PSM_COOKIE   = 'psm_sess';
const PSM_MAX_SEC  = 12 * 3600;                    // 長くても12時間
const TERRA_TOP    = 'https://ns-scoring.vercel.app/';
const TERRA_CHECK  = 'https://ns-scoring.vercel.app/api/auth';

function psm_cfg(): array {
  static $cfg = null;
  if ($cfg !== null) return $cfg;
  $f = __DIR__ . '/config.php';
  if (!is_file($f)) { $cfg = []; return $cfg; }
  $cfg = require $f;
  return $cfg;
}

function psm_secret(): string {
  $s = (string)(psm_cfg()['session_secret'] ?? '');
  if (strlen($s) < 32) throw new RuntimeException('config.php の session_secret が短すぎます（32文字以上）');
  return $s;
}

function psm_b64(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function psm_unb64(string $s): string { return (string)base64_decode(strtr($s, '-_', '+/')); }

/** Cookie の置き場所（このシステムのフォルダだけに効かせる） */
function psm_cookie_path(): string {
  $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
  return $dir === '' ? '/' : $dir . '/';
}

/** ログイン状態を作る。$u = staff_id, name, email, role */
function psm_login(array $u): void {
  $now = time();
  $payload = psm_b64(json_encode([
    'sid' => (string)$u['staff_id'], 'name' => (string)($u['name'] ?? ''),
    'email' => (string)($u['email'] ?? ''), 'role' => (string)($u['role'] ?? ''),
    'iat' => $now, 'exp' => $now + PSM_MAX_SEC,
  ], JSON_UNESCAPED_UNICODE));
  $sig = psm_b64(hash_hmac('sha256', $payload, psm_secret(), true));
  setcookie(PSM_COOKIE, $payload . '.' . $sig, [
    'expires' => $now + PSM_MAX_SEC, 'path' => psm_cookie_path(),
    'secure' => true, 'httponly' => true, 'samesite' => 'Lax',
  ]);
}

function psm_logout(): void {
  setcookie(PSM_COOKIE, '', ['expires' => 1, 'path' => psm_cookie_path(), 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
}

/** ログイン中の人（いなければ null） */
function psm_user(): ?array {
  $c = $_COOKIE[PSM_COOKIE] ?? '';
  if (!is_string($c) || strlen($c) > 2048 || substr_count($c, '.') !== 1) return null;
  [$payload, $sig] = explode('.', $c);
  try { $want = psm_b64(hash_hmac('sha256', $payload, psm_secret(), true)); } catch (Throwable $e) { return null; }
  if (!hash_equals($want, $sig)) return null;
  $u = json_decode(psm_unb64($payload), true);
  if (!is_array($u) || empty($u['sid']) || (int)($u['exp'] ?? 0) < time()) return null;
  if ($u['sid'] === 'TEST') { if (strlen((string)(psm_cfg()['test_password'] ?? '')) < 8) return null; }   // 合言葉を空にしたらテスト用ログインも無効
  elseif (!psm_allowed($u['sid'], $u['role'] ?? '')) return null;   // 使える人の設定を後から絞っても効く
  return $u;
}

/** 使える人か（config.php の allowed_roles / allowed_staff。空なら全員） */
function psm_allowed(string $sid, string $role): bool {
  $cfg = psm_cfg();
  $roles = $cfg['allowed_roles'] ?? [];
  $staff = $cfg['allowed_staff'] ?? [];
  if ($roles && !in_array($role, $roles, true)) return false;
  if ($staff && !in_array($sid, $staff, true)) return false;
  return true;
}

/** テラに通行証が本物か問い合わせる。通行証はこの関数の中だけで使い、保存もログ出力もしない。 */
function psm_terra_check(string $token): array {
  if (strncmp($token, 'ns1.', 4) !== 0 || strlen($token) > 4096) return ['ok' => false, 'error' => '通行証の形が違います'];
  $ch = curl_init(TERRA_CHECK);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode(['act' => 'check', 'token' => $token]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 20,
  ]);
  $res = curl_exec($ch);
  curl_close($ch);
  $token = '';                                   // 使い終わったらすぐ捨てる
  if ($res === false) return ['ok' => false, 'error' => 'テラにつながりませんでした'];
  $j = json_decode((string)$res, true);
  if (!is_array($j) || ($j['ok'] ?? false) !== true || empty($j['email']) || empty($j['staff_id'])) {
    return ['ok' => false, 'error' => '通行証を確かめられませんでした（期限切れの可能性があります）'];
  }
  return $j;
}

/** ログインが切れているときの画面（エラーではなく、開き直しの案内） */
function psm_relogin_page(): void {
  http_response_code(401);
  header('Content-Type: text/html; charset=utf-8');
  header('Cache-Control: no-store');
  $top = htmlspecialchars(TERRA_TOP, ENT_QUOTES);
  echo <<<HTML
<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>ピース商会売上管理</title>
<style>body{font-family:"Noto Sans JP",sans-serif;color:#1C2530;background:#fff;line-height:2.1;margin:0;display:grid;place-items:center;min-height:100vh}
main{max-width:28rem;padding:2rem;border-top:1px solid #D9DDE1;border-bottom:1px solid #D9DDE1}h1{font-size:1.2rem;margin:0 0 .5rem}
a.btn{display:inline-block;margin-top:1rem;padding:.5rem 1.2rem;border-radius:8px;background:#1656A5;color:#fff;text-decoration:none}</style></head>
<body><main><h1>ピース商会売上管理</h1><p>テラから開き直してください。</p>
<p>ログインの期限が切れたか、まだテラからログインしていません。</p>
<a class="btn" href="{$top}">テラを開く</a></main></body></html>
HTML;
  exit;
}
