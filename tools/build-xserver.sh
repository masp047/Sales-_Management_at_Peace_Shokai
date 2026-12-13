#!/bin/sh
# web/index.html から Xserver 版の画面本体 _app.html を作る。
# 足すもの：api.php 経由で GAS を呼ぶ印、PWA の manifest・アイコン・テーマ色。
# _app.html は index.php がログインを確かめてから出す。
set -e
cd "$(dirname "$0")/.."
sed 's|<meta name="robots" content="noindex, nofollow">|<meta name="robots" content="noindex, nofollow">\n<meta name="psm-proxy" content="api.php">\n<link rel="manifest" href="manifest.webmanifest">\n<meta name="theme-color" content="#1656A5">\n<link rel="shortcut icon" href="favicon.ico">\n<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="売上管理">|' web/index.html > xserver/_app.html
echo "xserver/_app.html を作りました"
