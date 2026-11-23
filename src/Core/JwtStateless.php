<?php
declare(strict_types=1);

namespace Lobey\Core;

use RuntimeException;

class JwtStateless {
    public static function issue(array $claims, string $secret, int $ttlSeconds = 604800): string {
        $header = self::base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $claims['iat'] = time();
        $claims['exp'] = time() + $ttlSeconds;
        $payload = self::base64UrlEncode(json_encode($claims));
        $signature = self::base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", $secret, true));

        return "{$header}.{$payload}.{$signature}";
    }

    public static function verify(string $token, string $secret): array {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            throw new RuntimeException('Malformed JWT token.');
        }

        [$header, $payload, $sig] = $parts;
        $expectedSig = self::base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", $secret, true));

        if (!hash_equals($expectedSig, $sig)) {
            throw new RuntimeException('Invalid token signature.');
        }

        $data = json_decode(self::base64UrlDecode($payload), true);
        if (!is_array($data) || ($data['exp'] ?? 0) < time()) {
            throw new RuntimeException('Token expired.');
        }

        return $data;
    }

    public static function extractBearerToken(): ?string {
        $header = $_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? '';

        if ($header === '' && function_exists('getallheaders')) {
            $headers = getallheaders();
            foreach ($headers as $k => $v) {
                if (strtolower((string)$k) === 'authorization') {
                    $header = (string)$v;
                    break;
                }
            }
        }

        if (preg_match('/^\s*Bearer\s+(.+)\s*$/i', $header, $matches)) {
            return trim($matches[1]);
        }

        // Support cookie fallback for authenticated browser sessions where Apache or fetch strips Authorization
        $cookieToken = $_COOKIE['lobey_tenant_jwt'] ?? $_COOKIE['lobey_office_jwt'] ?? '';
        if ($cookieToken !== '' && is_string($cookieToken)) {
            return trim($cookieToken);
        }

        return null;
    }

    private static function base64UrlEncode(string $data): string {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): string {
        $remainder = strlen($data) % 4;
        if ($remainder) {
            $data .= str_repeat('=', 4 - $remainder);
        }
        return base64_decode(strtr($data, '-_', '+/'));
    }
}
