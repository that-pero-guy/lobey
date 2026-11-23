<?php
declare(strict_types=1);

namespace Lobey\Core;

class Autoloader {
    public static function register(): void {
        spl_autoload_register(function (string $class): void {
            $prefix = 'Lobey\\';
            $baseDir = dirname(__DIR__) . '/';
            $len = strlen($prefix);

            if (strncmp($prefix, $class, $len) !== 0) {
                return;
            }

            $relativeClass = substr($class, $len);
            $file = $baseDir . str_replace('\\', '/', $relativeClass) . '.php';

            if (file_exists($file)) {
                require $file;
            }
        });
    }
}