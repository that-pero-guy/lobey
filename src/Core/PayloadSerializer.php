<?php
declare(strict_types=1);

namespace Lobey\Core;

/**
 * Lean Payload Serializer for Lobey OS APIs
 *
 * Recursively strips sensitive and internal database fields (like password_hash,
 * offline_pin_hash, encrypted_credentials) before serialization and outputs
 * minimal JSON payloads with JSON_UNESCAPED_SLASHES.
 */
class PayloadSerializer {
    private const INTERNAL_FIELDS = [
        'password_hash'         => true,
        'offline_pin_hash'      => true,
        'encrypted_credentials' => true,
        'vault_ciphertext'      => true,
        'app_master_key'        => true,
    ];

    /**
     * Recursively strip internal database fields from array payloads.
     */
    public static function stripInternalFields(mixed $data, array $preserveKeys = []): mixed {
        if (!is_array($data)) {
            return $data;
        }
        $clean = [];
        foreach ($data as $key => $value) {
            if (is_string($key) && isset(self::INTERNAL_FIELDS[$key]) && !in_array($key, $preserveKeys, true)) {
                continue;
            }
            $clean[$key] = is_array($value) ? self::stripInternalFields($value, $preserveKeys) : $value;
        }
        return $clean;
    }

    /**
     * Serialize payload to lean JSON with JSON_UNESCAPED_SLASHES.
     */
    public static function toJson(mixed $data, int $flags = JSON_UNESCAPED_SLASHES, array $preserveKeys = []): string {
        $clean = self::stripInternalFields($data, $preserveKeys);
        return (string)json_encode($clean, $flags);
    }
}
