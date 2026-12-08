<?php
declare(strict_types=1);

namespace Lobey\Core;

use PDO;
use Throwable;

/**
 * Lobey OS - Zero-Dependency SMTP Mailer
 *
 * Supports implicit SSL (port 465), STARTTLS (port 587), and plain SMTP (port 25)
 * for cPanel Mail, Google Workspace, Microsoft 365, SES, and Postmark.
 */
class Mailer {
    private string $host;
    private int $port;
    private string $encryption; // 'ssl', 'tls', or 'none'
    private string $username;
    private string $password;
    private string $fromAddress;
    private string $fromName;
    private int $timeout;

    public function __construct(
        string $host,
        int $port = 465,
        string $encryption = 'ssl',
        string $username = '',
        string $password = '',
        string $fromAddress = '',
        string $fromName = 'Lobey OS',
        int $timeout = 15
    ) {
        $this->host        = trim($host);
        $this->port        = $port > 0 ? $port : 465;
        $this->encryption  = strtolower(trim($encryption ?: 'ssl'));
        $this->username    = trim($username);
        $this->password    = $password;
        $this->fromAddress = trim($fromAddress ?: $this->username);
        $this->fromName    = trim($fromName ?: 'Lobey OS');
        $this->timeout     = $timeout;
    }

    /**
     * Build a Mailer instance from system .env MAIL_* configuration.
     */
    public static function fromEnv(): self {
        $port = (int)Env::get('MAIL_PORT', '465');
        $enc  = Env::get('MAIL_ENCRYPTION', $port === 587 ? 'tls' : ($port === 465 ? 'ssl' : 'none'));

        return new self(
            Env::get('MAIL_HOST', ''),
            $port,
            $enc,
            Env::get('MAIL_USER', ''),
            Env::get('MAIL_PASS', ''),
            Env::get('MAIL_FROM_ADDRESS', Env::get('MAIL_USER', '')),
            Env::get('MAIL_FROM_NAME', 'Lobey OS')
        );
    }

    /**
     * Resolve a tenant's Custom SMTP Mailer vault config, falling back to system .env MAIL_*.
     */
    public static function forTenant(PDO $pdo, string $tenantId, ?string $masterKey = null): self {
        if ($masterKey !== null && $masterKey !== '') {
            try {
                $stmt = $pdo->prepare("
                    SELECT encrypted_credentials
                    FROM tenant_modules
                    WHERE tenant_id = :tid
                      AND module_slug = 'custom_smtp_mailer'
                      AND is_enabled = 1
                    LIMIT 1
                ");
                $stmt->execute([':tid' => $tenantId]);
                $encrypted = $stmt->fetchColumn();

                if (is_string($encrypted) && $encrypted !== '') {
                    $cfg = CryptoVault::decryptJson($encrypted, $masterKey);
                    $host = trim((string)($cfg['smtp_host'] ?? $cfg['host'] ?? ''));
                    if ($host !== '') {
                        $port = (int)($cfg['smtp_port'] ?? $cfg['port'] ?? 465);
                        $enc  = (string)($cfg['smtp_encryption'] ?? $cfg['encryption'] ?? ($port === 587 ? 'tls' : 'ssl'));
                        $user = (string)($cfg['smtp_user'] ?? $cfg['username'] ?? '');
                        $pass = (string)($cfg['smtp_pass'] ?? $cfg['password'] ?? '');
                        $from = (string)($cfg['from_email'] ?? $cfg['from_address'] ?? $user);
                        $name = (string)($cfg['from_name'] ?? 'School Notice');
                        return new self($host, $port, $enc, $user, $pass, $from, $name);
                    }
                }
            } catch (Throwable) {
                // Fall back to system mailer if tenant vault decryption fails
            }
        }

        return self::fromEnv();
    }

    public function isConfigured(): bool {
        return $this->host !== '' && $this->fromAddress !== '' && filter_var($this->fromAddress, FILTER_VALIDATE_EMAIL) !== false;
    }

    /**
     * Dispatch an email over SMTP.
     *
     * @return array{success: bool, provider: string, error: ?string}
     */
    public function send(string $to, string $subject, string $body, bool $isHtml = false, ?string $replyTo = null): array {
        $to = trim($to);
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return ['success' => false, 'provider' => 'smtp', 'error' => "Invalid recipient email: {$to}"];
        }
        if (!$this->isConfigured()) {
            return ['success' => false, 'provider' => 'smtp', 'error' => 'SMTP is not configured (set MAIL_HOST and MAIL_FROM_ADDRESS in .env).'];
        }

        $transportHost = ($this->encryption === 'ssl' ? 'ssl://' : 'tcp://') . $this->host;
        $socket = @stream_socket_client(
            "{$transportHost}:{$this->port}",
            $errno,
            $errstr,
            $this->timeout,
            STREAM_CLIENT_CONNECT
        );

        if (!$socket) {
            return ['success' => false, 'provider' => 'smtp', 'error' => "SMTP connection failed ({$errno}): {$errstr}"];
        }

        stream_set_timeout($socket, $this->timeout);

        try {
            $this->expectCode($socket, [220]);

            $ehloHost = preg_replace('/[^a-zA-Z0-9.-]/', '', (string)($_SERVER['HTTP_HOST'] ?? Env::get('APP_BASE_DOMAIN', 'localhost'))) ?: 'localhost';
            $this->command($socket, "EHLO {$ehloHost}", [250]);

            if ($this->encryption === 'tls') {
                $this->command($socket, 'STARTTLS', [220]);
                $cryptoOk = @stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT);
                if ($cryptoOk !== true) {
                    throw new \RuntimeException('Failed to negotiate STARTTLS encryption.');
                }
                $this->command($socket, "EHLO {$ehloHost}", [250]);
            }

            if ($this->username !== '') {
                $this->command($socket, 'AUTH LOGIN', [334]);
                $this->command($socket, base64_encode($this->username), [334]);
                $this->command($socket, base64_encode($this->password), [235]);
            }

            $this->command($socket, "MAIL FROM:<{$this->fromAddress}>", [250]);
            $this->command($socket, "RCPT TO:<{$to}>", [250, 251]);
            $this->command($socket, 'DATA', [354]);

            $headers = $this->buildHeaders($to, $subject, $isHtml, $replyTo);
            $normalizedBody = str_replace(["\r\n", "\r"], "\n", $body);
            // Dot-stuffing per RFC 5321
            $normalizedBody = preg_replace('/^\./m', '..', $normalizedBody) ?? $normalizedBody;
            $crlfBody = str_replace("\n", "\r\n", $normalizedBody);

            fwrite($socket, $headers . "\r\n\r\n" . $crlfBody . "\r\n.\r\n");
            $this->expectCode($socket, [250]);

            @fwrite($socket, "QUIT\r\n");
            @fclose($socket);

            return ['success' => true, 'provider' => 'smtp', 'error' => null];
        } catch (Throwable $e) {
            @fwrite($socket, "QUIT\r\n");
            @fclose($socket);
            return ['success' => false, 'provider' => 'smtp', 'error' => $e->getMessage()];
        }
    }

    private function buildHeaders(string $to, string $subject, bool $isHtml, ?string $replyTo): string {
        $encodedFromName = '=?UTF-8?B?' . base64_encode($this->fromName) . '?=';
        $encodedSubject  = '=?UTF-8?B?' . base64_encode(str_replace(["\r", "\n"], '', $subject)) . '?=';
        $contentType     = $isHtml ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8';
        $domain          = substr(strrchr($this->fromAddress, '@') ?: '@localhost', 1);
        $messageId       = sprintf('<%s.%s@%s>', bin2hex(random_bytes(8)), time(), $domain);

        $headers = [
            'Date: ' . date('r'),
            "From: {$encodedFromName} <{$this->fromAddress}>",
            "To: <{$to}>",
            "Subject: {$encodedSubject}",
            "Message-ID: {$messageId}",
            'MIME-Version: 1.0',
            "Content-Type: {$contentType}",
            'Content-Transfer-Encoding: 8bit',
        ];

        if ($replyTo !== null && filter_var(trim($replyTo), FILTER_VALIDATE_EMAIL)) {
            $headers[] = 'Reply-To: <' . trim($replyTo) . '>';
        }

        return implode("\r\n", $headers);
    }

    /**
     * @param resource $socket
     * @param int[] $expectedCodes
     */
    private function command($socket, string $cmd, array $expectedCodes): string {
        fwrite($socket, $cmd . "\r\n");
        return $this->expectCode($socket, $expectedCodes);
    }

    /**
     * @param resource $socket
     * @param int[] $expectedCodes
     */
    private function expectCode($socket, array $expectedCodes): string {
        $response = '';
        while (($line = fgets($socket, 1024)) !== false) {
            $response .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }

        $code = (int)substr($response, 0, 3);
        if (!in_array($code, $expectedCodes, true)) {
            throw new \RuntimeException('SMTP error: ' . trim($response ?: 'No response from server'));
        }
        return $response;
    }
}
