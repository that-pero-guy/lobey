<?php
declare(strict_types=1);

namespace Lobey\Core;

class Env {
    private static array $vars = [];

    public static function load(string $path): void {
        if (!file_exists($path)) {
            return;
        }
        $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            return;
        }
        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                continue;
            }
            [$key, $val] = explode('=', $trimmed, 2);
            $val = trim($val);
            if (
                (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                (str_starts_with($val, "'") && str_ends_with($val, "'"))
            ) {
                $val = substr($val, 1, -1);
            }
            self::$vars[trim($key)] = $val;
        }
    }

    public static function get(string $key, string $default = ''): string {
        return self::$vars[$key] ?? $_ENV[$key] ?? $default;
    }
}
