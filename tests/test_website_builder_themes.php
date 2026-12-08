<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Autoloader.php';
\Lobey\Core\Autoloader::register();
\Lobey\Core\Env::load(dirname(__DIR__) . '/.env');

use Lobey\Database\TenantDB;
use Lobey\Modules\Settings\TenantConfigService;

echo "=========================================================\n";
echo "  LOBEY OS — WEBSITE BUILDER THEMES & CUSTOMIZATION TESTS\n";
echo "=========================================================\n\n";

$pdo = new PDO(
    'mysql:host=' . \Lobey\Core\Env::get('DB_HOST', '127.0.0.1') . ';dbname=' . \Lobey\Core\Env::get('DB_NAME', 'lobey_os'),
    \Lobey\Core\Env::get('DB_USER', 'root'),
    \Lobey\Core\Env::get('DB_PASS', ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);

$passed = 0;
$failed = 0;

function assertTest(bool $condition, string $name, string $details = ''): void {
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo " [PASS] {$name}\n";
    } else {
        $failed++;
        echo " [FAIL] {$name}" . ($details ? ": {$details}" : '') . "\n";
    }
}

// Find or create test tenant
$stmt = $pdo->query("SELECT id FROM tenants LIMIT 1");
$tid = $stmt->fetchColumn();
if (!$tid) {
    die("No active tenant found to run tests against.\n");
}

$tenantDb = new TenantDB($pdo, (string)$tid);
$configSvc = new TenantConfigService($tenantDb);

function getWebsiteConfig(PDO $pdo, string $tid): array {
    $stmt = $pdo->prepare("SELECT website_config_json FROM tenants WHERE id = :tid");
    $stmt->execute([':tid' => $tid]);
    $raw = $stmt->fetchColumn();
    return json_decode((string)$raw, true) ?: [];
}

// -------------------------------------------------------------
// TEST SUITE 1: All 10 Presets Sanitization & Recognition
// -------------------------------------------------------------
echo "\n--- TEST SUITE 1: 10 Presets Recognition & Sanitization ---\n";

$expectedPresets = [
    'heritage_ivory',
    'modern_campus',
    'obsidian_editorial',
    'emerald_scholar',
    'crimson_prep',
    'sapphire_polytech',
    'pastel_montessori',
    'pacific_academy',
    'regal_amethyst',
    'nordic_minimal'
];

foreach ($expectedPresets as $presetId) {
    $configSvc->updateInstitutionalSettings([
        'website_config' => ['preset' => $presetId]
    ]);
    $cfg = getWebsiteConfig($pdo, $tid);
    assertTest(
        isset($cfg['preset']) && $cfg['preset'] === $presetId,
        "Preset '{$presetId}' is recognized and saved"
    );
}

// -------------------------------------------------------------
// TEST SUITE 2: Legacy Presets & Fallbacks
// -------------------------------------------------------------
echo "\n--- TEST SUITE 2: Legacy Preset Aliases & Fallbacks ---\n";

$legacyMappings = [
    'stem'       => 'sapphire_polytech',
    'polytech'   => 'sapphire_polytech',
    'early'      => 'pastel_montessori',
    'montessori' => 'pastel_montessori',
    'ocean'      => 'pacific_academy',
    'pacific'    => 'pacific_academy',
    'arts'       => 'regal_amethyst',
    'amethyst'   => 'regal_amethyst',
    'minimal'    => 'nordic_minimal',
    'nordic'     => 'nordic_minimal',
    'editorial'  => 'obsidian_editorial',
    'classic'    => 'heritage_ivory',
    'modern'     => 'modern_campus',
    'community'  => 'emerald_scholar'
];

foreach ($legacyMappings as $alias => $mapped) {
    $configSvc->updateInstitutionalSettings([
        'website_config' => ['preset' => $alias]
    ]);
    $cfg = getWebsiteConfig($pdo, $tid);
    assertTest(
        ($cfg['preset'] ?? null) === 'heritage_ivory',
        "Removed legacy alias '{$alias}' normalizes strictly to 'heritage_ivory'"
    );
}

$configSvc->updateInstitutionalSettings([
    'website_config' => ['preset' => 'unknown_invalid_theme_xyz']
]);
$invalidCfg = getWebsiteConfig($pdo, $tid);
assertTest(
    ($invalidCfg['preset'] ?? null) === 'heritage_ivory',
    "Invalid preset safely falls back to 'heritage_ivory'"
);

// -------------------------------------------------------------
// TEST SUITE 3: Colors & Surface Tone Customization
// -------------------------------------------------------------
echo "\n--- TEST SUITE 3: Color Customization & Surface Tones ---\n";

$configSvc->updateInstitutionalSettings([
    'website_config' => [
        'accent_color'           => '#06b6d4',
        'secondary_accent_color' => '#f59e0b',
        'color_mode'             => 'dark',
        'surface_shade'          => 'dark_canvas'
    ]
]);

$cfg = getWebsiteConfig($pdo, $tid);
assertTest($cfg['accent_color'] === '#06b6d4', "Primary accent color '#06b6d4' preserved");
assertTest($cfg['secondary_accent_color'] === '#f59e0b', "Secondary accent color '#f59e0b' preserved");
assertTest($cfg['color_mode'] === 'dark', "Color mode 'dark' preserved");
assertTest($cfg['surface_shade'] === 'dark_canvas', "Surface shade 'dark_canvas' preserved");

$configSvc->updateInstitutionalSettings([
    'website_config' => [
        'accent_color'           => 'not-a-color-injection',
        'secondary_accent_color' => '#123456789extra',
        'color_mode'             => 'illegal_mode',
        'surface_shade'          => 'invalid_shade'
    ]
]);
$badCfg = getWebsiteConfig($pdo, $tid);
assertTest($badCfg['accent_color'] === '', "Malformed accent color discarded");
assertTest($badCfg['secondary_accent_color'] === '', "Malformed secondary accent discarded");
assertTest($badCfg['color_mode'] === 'auto', "Invalid color mode falls back to 'auto'");
assertTest($badCfg['surface_shade'] === 'default', "Invalid surface shade falls back to 'default'");

// -------------------------------------------------------------
// TEST SUITE 4: Typography, Shapes & Layout Architecture
// -------------------------------------------------------------
echo "\n--- TEST SUITE 4: Typography, Shapes & Layout Architecture ---\n";

$configSvc->updateInstitutionalSettings([
    'website_config' => [
        'font_pairing'   => 'mono_tech',
        'font_scale'     => 'generous',
        'border_radius'  => 'pill',
        'hero_layout'    => 'split',
        'hero_pattern'   => 'grid',
        'card_elevation' => 'elevated',
        'navbar_style'   => 'floating_pill'
    ]
]);

$tsCfg = getWebsiteConfig($pdo, $tid);
assertTest($tsCfg['font_pairing'] === 'mono_tech', "Font pairing 'mono_tech' preserved");
assertTest($tsCfg['font_scale'] === 'generous', "Font scale 'generous' preserved");
assertTest($tsCfg['border_radius'] === 'pill', "Border radius 'pill' preserved");
assertTest($tsCfg['hero_layout'] === 'split', "Hero layout 'split' preserved");
assertTest($tsCfg['hero_pattern'] === 'grid', "Hero pattern 'grid' preserved");
assertTest($tsCfg['card_elevation'] === 'elevated', "Card elevation 'elevated' preserved");
assertTest($tsCfg['navbar_style'] === 'floating_pill', "Navbar style 'floating_pill' preserved");

// Fallbacks for invalid values
$configSvc->updateInstitutionalSettings([
    'website_config' => [
        'font_pairing'   => 'comic_sans_unknown',
        'font_scale'     => 'gigantic',
        'border_radius'  => 'circular_loop',
        'hero_layout'    => 'inverted_pyramid',
        'hero_pattern'   => 'polka_dots',
        'card_elevation' => 'floating_cloud',
        'navbar_style'   => 'disappearing'
    ]
]);
$ieCfg = getWebsiteConfig($pdo, $tid);
assertTest($ieCfg['font_pairing'] === 'system', "Invalid font pairing falls back to 'system'");
assertTest($ieCfg['font_scale'] === 'normal', "Invalid font scale falls back to 'normal'");
assertTest($ieCfg['border_radius'] === 'classic', "Invalid border radius falls back to 'classic'");
assertTest($ieCfg['hero_layout'] === 'preset', "Invalid hero layout falls back to 'preset'");
assertTest($ieCfg['hero_pattern'] === 'none', "Invalid hero pattern falls back to 'none'");
assertTest($ieCfg['card_elevation'] === 'subtle', "Invalid card elevation falls back to 'subtle'");
assertTest($ieCfg['navbar_style'] === 'sticky_glass', "Invalid navbar style falls back to 'sticky_glass'");

// -------------------------------------------------------------
// TEST SUITE 5: Full Round-Trip Persistence
// -------------------------------------------------------------
echo "\n--- TEST SUITE 5: Full Database Round-Trip Persistence ---\n";

$fullPayload = [
    'is_published'           => true,
    'preset'                 => 'sapphire_polytech',
    'accent_color'           => '#06B6D4',
    'secondary_accent_color' => '#38BDF8',
    'color_mode'             => 'dark',
    'surface_shade'          => 'dark_canvas',
    'font_pairing'           => 'mono_tech',
    'font_scale'             => 'generous',
    'border_radius'          => 'sharp',
    'hero_layout'            => 'split',
    'hero_pattern'           => 'grid',
    'card_elevation'         => 'elevated',
    'navbar_style'           => 'sticky_glass',
    'hero_title'             => 'Polytechnic Engineering & Computing Institute',
    'hero_subtitle'          => 'Empowering the next generation of engineers and tech leaders.'
];

$configSvc->updateInstitutionalSettings(['website_config' => $fullPayload]);

// Read raw JSON straight from DB
$rawStmt = $pdo->prepare("SELECT website_config_json FROM tenants WHERE id = :tid");
$rawStmt->execute([':tid' => $tid]);
$dbJson = $rawStmt->fetchColumn();
$stored = json_decode((string)$dbJson, true);

assertTest(is_array($stored), "website_config_json is valid JSON in database");
assertTest($stored['preset'] === 'sapphire_polytech', "Database stores preset 'sapphire_polytech'");
assertTest($stored['accent_color'] === '#06B6D4', "Database stores accent_color '#06B6D4'");
assertTest($stored['secondary_accent_color'] === '#38BDF8', "Database stores secondary_accent_color '#38BDF8'");
assertTest($stored['color_mode'] === 'dark', "Database stores color_mode 'dark'");
assertTest($stored['surface_shade'] === 'dark_canvas', "Database stores surface_shade 'dark_canvas'");
assertTest($stored['font_pairing'] === 'mono_tech', "Database stores font_pairing 'mono_tech'");
assertTest($stored['font_scale'] === 'generous', "Database stores font_scale 'generous'");
assertTest($stored['border_radius'] === 'sharp', "Database stores border_radius 'sharp'");
assertTest($stored['hero_layout'] === 'split', "Database stores hero_layout 'split'");
assertTest($stored['hero_pattern'] === 'grid', "Database stores hero_pattern 'grid'");
assertTest($stored['card_elevation'] === 'elevated', "Database stores card_elevation 'elevated'");
assertTest($stored['navbar_style'] === 'sticky_glass', "Database stores navbar_style 'sticky_glass'");
assertTest($stored['is_published'] === true, "Database stores is_published true");

// -------------------------------------------------------------
// TEST SUITE 6: Deep Card Architecture, Buttons & Element Decks
// -------------------------------------------------------------
echo "\n--- TEST SUITE 6: Detailed Card Architecture, Buttons & Elements ---\n";

$suite6Payload = [
    'card_border_style'   => 'accent_top',
    'card_hover_effect'   => 'lift',
    'card_padding'        => 'spacious',
    'card_icon_style'     => 'solid_badge',
    'section_spacing'     => 'spacious',
    'section_divider'     => 'gradient_fade',
    'section_backgrounds' => 'alternating_tint',
    'button_style'        => 'gradient',
    'button_radius'       => 'pill',
    'heading_weight'      => 'extrabold',
    'footer_style'        => 'institutional_4col',
    'features'            => [
        [
            'icon'        => 'fa-solid fa-microchip',
            'badge'       => 'STEM',
            'title'       => 'Advanced Robotics Garage',
            'description' => 'Precision fabrication, 3D printing and microcontroller coding.'
        ],
        [
            'icon'        => 'fa-solid fa-futbol',
            'badge'       => 'Athletics',
            'title'       => 'Olympic Pavilion',
            'description' => 'Multi-sport court complex and competition swimming pool.'
        ]
    ],
    'testimonials'        => [
        [
            'quote'  => 'An exceptional school combining academic depth with true character.',
            'author' => 'Dr. Sarah Al-Mansour',
            'role'   => "Parent of Class of '25",
            'rating' => 5
        ]
    ],
    'section_order'       => ['features', 'stats', 'programs', 'about', 'testimonials', 'announcements', 'contact']
];

$configSvc->updateInstitutionalSettings(['website_config' => $suite6Payload]);
$s6Cfg = getWebsiteConfig($pdo, $tid);

assertTest($s6Cfg['card_border_style'] === 'accent_top', "Card border style 'accent_top' preserved");
assertTest($s6Cfg['card_hover_effect'] === 'lift', "Card hover effect 'lift' preserved");
assertTest($s6Cfg['card_padding'] === 'spacious', "Card padding 'spacious' preserved");
assertTest($s6Cfg['card_icon_style'] === 'solid_badge', "Card icon style 'solid_badge' preserved");
assertTest($s6Cfg['section_spacing'] === 'spacious', "Section spacing 'spacious' preserved");
assertTest($s6Cfg['section_divider'] === 'gradient_fade', "Section divider 'gradient_fade' preserved");
assertTest($s6Cfg['section_backgrounds'] === 'alternating_tint', "Section backgrounds 'alternating_tint' preserved");
assertTest($s6Cfg['button_style'] === 'gradient', "Button style 'gradient' preserved");
assertTest($s6Cfg['button_radius'] === 'pill', "Button radius 'pill' preserved");
assertTest($s6Cfg['heading_weight'] === 'extrabold', "Heading weight 'extrabold' preserved");
assertTest($s6Cfg['footer_style'] === 'institutional_4col', "Footer style 'institutional_4col' preserved");
assertTest(is_array($s6Cfg['features']) && count($s6Cfg['features']) === 2, "Features array stored with 2 cards");
assertTest($s6Cfg['features'][0]['title'] === 'Advanced Robotics Garage', "First feature card title stored accurately");
assertTest($s6Cfg['features'][0]['badge'] === 'STEM', "First feature card badge stored accurately");
assertTest(is_array($s6Cfg['testimonials']) && count($s6Cfg['testimonials']) === 1, "Testimonials array stored with 1 quote");
assertTest($s6Cfg['testimonials'][0]['author'] === 'Dr. Sarah Al-Mansour', "Testimonial author stored accurately");
assertTest($s6Cfg['testimonials'][0]['rating'] === 5, "Testimonial rating stored accurately");
assertTest($s6Cfg['section_order'][0] === 'features', "Section order reordered with 'features' first");

// Fallback tests for Suite 6
$configSvc->updateInstitutionalSettings([
    'website_config' => [
        'card_border_style'   => 'wild_border',
        'card_hover_effect'   => 'explosive_zoom',
        'card_padding'        => 'huge',
        'card_icon_style'     => 'golden_shield',
        'section_spacing'     => 'colossal',
        'section_divider'     => 'laser_beam',
        'section_backgrounds' => 'psychedelic',
        'button_style'        => 'holographic',
        'button_radius'       => 'torus',
        'heading_weight'      => 'ultra_black',
        'footer_style'        => 'spaceship'
    ]
]);
$fbCfg = getWebsiteConfig($pdo, $tid);
assertTest($fbCfg['card_border_style'] === 'default', "Invalid card border style falls back to 'default'");
assertTest($fbCfg['card_hover_effect'] === 'lift', "Invalid card hover effect falls back to 'lift'");
assertTest($fbCfg['card_padding'] === 'comfortable', "Invalid card padding falls back to 'comfortable'");
assertTest($fbCfg['card_icon_style'] === 'soft_circle', "Invalid card icon style falls back to 'soft_circle'");
assertTest($fbCfg['section_spacing'] === 'normal', "Invalid section spacing falls back to 'normal'");
assertTest($fbCfg['section_divider'] === 'clean', "Invalid section divider falls back to 'clean'");
assertTest($fbCfg['section_backgrounds'] === 'uniform', "Invalid section backgrounds falls back to 'uniform'");
assertTest($fbCfg['button_style'] === 'solid', "Invalid button style falls back to 'solid'");
assertTest($fbCfg['button_radius'] === 'theme', "Invalid button radius falls back to 'theme'");
assertTest($fbCfg['heading_weight'] === 'bold', "Invalid heading weight falls back to 'bold'");
assertTest($fbCfg['footer_style'] === 'institutional_4col', "Invalid footer style falls back to 'institutional_4col'");

echo "\n=========================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=========================================================\n";

if ($failed > 0) {
    exit(1);
}
