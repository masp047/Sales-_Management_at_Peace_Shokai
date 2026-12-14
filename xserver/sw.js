/**
 * ピース商会売上管理の Service Worker（PWA）。
 * 守ること：ログイン後の画面・API の答え・テラの受け口と通行証は、絶対にキャッシュしない。
 * キャッシュするのは、アイコン・manifest・つながらないときの案内ページだけ。
 */
const VERSION = "v01.33";
const CACHE = "psm-static-" + VERSION;
const STATIC = ["offline.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png", "favicon.ico"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("psm-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin || req.method !== "GET") return;      // POST（api.php・sso.php）は触らない
  const path = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  const isStatic = STATIC.includes(url.pathname.replace(new URL("./", self.registration.scope).pathname, ""));
  if (isStatic) {                                                         // アイコンなどだけキャッシュから
    e.respondWith(caches.match(req).then(r => r || fetch(req)));
    return;
  }
  if (req.mode === "navigate" && !/^(sso\.html|sso\.php|test-login\.php|logout\.php)$/.test(path)) {
    // 画面はいつもサーバーから（ログインを毎回確かめるため）。つながらないときだけ案内を出す
    e.respondWith(fetch(req).catch(() => caches.match("offline.html")));
  }
  // それ以外は何もしない（ブラウザの普通の動き。キャッシュに入れない）
});
