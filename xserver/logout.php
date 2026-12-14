<?php
declare(strict_types=1);
require __DIR__ . '/_sso.php';
psm_logout();
psm_relogin_page();
