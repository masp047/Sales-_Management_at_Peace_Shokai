#!/bin/sh
# web/index.html から Xserver 版の画面本体 _app.html を作る（api.php 経由で GAS を呼ぶ印を足すだけ）。
# _app.html は index.php がログインを確かめてから出す。
set -e
cd "$(dirname "$0")/.."
sed 's|<meta name="robots" content="noindex, nofollow">|<meta name="robots" content="noindex, nofollow">\n<meta name="psm-proxy" content="api.php">|' web/index.html > xserver/_app.html
echo "xserver/_app.html を作りました"
