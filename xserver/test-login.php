<?php
/**
 * テスト用の入口（合言葉でログイン）は、テラからのログインが確かめられたので閉じました（2026-12-14, v01.39）。
 * いつも「Not Found」を返します。ログインはテラ（sso.html）からだけです。
 */
declare(strict_types=1);
header('Cache-Control: no-store');
http_response_code(404);
exit('Not Found');
