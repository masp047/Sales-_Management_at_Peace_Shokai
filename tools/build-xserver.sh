#!/bin/sh
# web/index.html から Xserver 版の index.html を作る（api.php 経由で GAS を呼ぶ印を足すだけ）
set -e
cd "$(dirname "$0")/.."
sed 's|<meta name="robots" content="noindex, nofollow">|<meta name="robots" content="noindex, nofollow">\n<meta name="psm-proxy" content="api.php">|' web/index.html > xserver/index.html
echo "xserver/index.html を作りました"
