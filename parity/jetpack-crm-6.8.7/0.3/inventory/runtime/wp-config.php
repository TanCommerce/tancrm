<?php
define('DB_NAME','wp');
define('DB_USER','fixture');
define('DB_PASSWORD',getenv('FIXTURE_PASSWORD'));
define('DB_HOST','db');
define('DB_CHARSET','utf8mb4');
define('WP_HOME','http://fixture.invalid');
define('WP_SITEURL',WP_HOME);
define('DISABLE_WP_CRON',true);
define('WP_HTTP_BLOCK_EXTERNAL',true);
define('AUTOMATIC_UPDATER_DISABLED',true);
define('WP_ENVIRONMENT_TYPE','local');
define('WP_DEBUG',false);
define('WP_MEMORY_LIMIT','256M');
$table_prefix='wp_';
if(!defined('ABSPATH')) define('ABSPATH', __DIR__.'/');
require_once ABSPATH.'wp-settings.php';
