<?php
declare(strict_types=1);

namespace Lobey\Core;

use RuntimeException;

/**
 * AES-256-GCM Cryptographic Vault
 *
 * Implements authenticated encryption with associated data (AEAD) using aes-256-gcm.
 * Generates a unique 12-byte IV (Initialization Vector) per encryption,
 * appends the 16-byte authentication tag, and packages them as:
 * base64_encode(iv . tag . ciphertext).
 *
 * Guarantees that any tampering with encrypted credentials in the database
 * immediately fails authentication and throws an exception, preventing silent
 * credential corruption or bit-flipping attacks.
 */
class CryptoVault {
    private const CIPHER = 'aes-256-gcm';
    private const IV_LENGTH = 12;   // Recommended 96-bit (12-byte) IV for GCM
    private const TAG_LENGTH = 16;  // Standard 128-bit (16-byte) GMAC authentication tag

    /**
     * Encrypt a plaintext string using AES-256-GCM.
     *
     * @param string $plaintext Data to encrypt
     * @param string $hexKey 64-character hex-encoded 32-byte master key
     * @return string Base64-encoded payload (iv . tag . ciphertext)
     * @throws RuntimeException If master key is invalid or encryption fails
     */
    public static function encrypt(string $plaintext, string $hexKey): string {
        $key = hex2bin($hexKey);
        if ($key === false || strlen($key) !== 32) {
            throw new RuntimeException('APP_MASTER_KEY must be a valid 64-character hex string (32 bytes).');
        }

        $iv = random_bytes(self::IV_LENGTH);
        $tag = '';
        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            self::TAG_LENGTH
        );

        if ($ciphertext === false) {
            throw new RuntimeException('Failed to encrypt payload with AES-256-GCM.');
        }

        return base64_encode($iv . $tag . $ciphertext);
    }

    /**
     * Decrypt and authenticate a base64-encoded AES-256-GCM payload.
     *
     * @param string $payload Base64-encoded payload (iv . tag . ciphertext)
     * @param string $hexKey 64-character hex-encoded 32-byte master key
     * @return string Decrypted plaintext
     * @throws RuntimeException If payload is corrupted, tampered, or key is invalid
     */
    public static function decrypt(string $payload, string $hexKey): string {
        $key = hex2bin($hexKey);
        if ($key === false || strlen($key) !== 32) {
            throw new RuntimeException('APP_MASTER_KEY must be a valid 64-character hex string (32 bytes).');
        }

        $raw = base64_decode($payload, true);
        $minLen = self::IV_LENGTH + self::TAG_LENGTH;
        if ($raw === false || strlen($raw) < $minLen) {
            throw new RuntimeException('Corrupted encrypted payload: insufficient length.');
        }

        $iv = substr($raw, 0, self::IV_LENGTH);
        $tag = substr($raw, self::IV_LENGTH, self::TAG_LENGTH);
        $ciphertext = substr($raw, $minLen);

        $decrypted = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            $key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );

        if ($decrypted === false) {
            throw new RuntimeException('Module credential integrity check failed: payload tampered or key invalid.');
        }

        return $decrypted;
    }

    /**
     * Encrypt an array of secrets/credentials to a tamper-proof base64 string.
     *
     * @param array $secrets Key-value pairs of secrets
     * @param string $hexKey Master key
     * @return string Base64-encoded payload
     */
    public static function encryptJson(array $secrets, string $hexKey): string {
        $json = json_encode($secrets, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return self::encrypt($json, $hexKey);
    }

    /**
     * Decrypt and verify an array of secrets from a tamper-proof base64 string.
     *
     * @param string $payload Base64-encoded payload
     * @param string $hexKey Master key
     * @return array Decoded secret associative array
     * @throws RuntimeException If payload has been tampered with or key is invalid
     */
    public static function decryptJson(string $payload, string $hexKey): array {
        $decrypted = self::decrypt($payload, $hexKey);
        $decoded = json_decode($decrypted, true);
        return is_array($decoded) ? $decoded : [];
    }
}

