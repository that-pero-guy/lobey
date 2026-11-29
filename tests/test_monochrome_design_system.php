<?php
declare(strict_types=1);

/**
 * Test Suite: Single-Source-of-Truth Monochrome UI Design System & Theme Lock
 */

$cssPath = __DIR__ . '/../public/assets/css/app.css';
$wbCssPath = __DIR__ . '/../public/assets/css/website-studio.css';
$componentsJsPath = __DIR__ . '/../public/assets/js/ui/components.js';
$disclosureJsPath = __DIR__ . '/../public/assets/js/ui/disclosure.js';
$indexPhpPath = __DIR__ . '/../public/index.php';

$appCss = file_get_contents($cssPath);
$wbCss = file_get_contents($wbCssPath);
$componentsJs = file_get_contents($componentsJsPath);
$disclosureJs = file_get_contents($disclosureJsPath);
$indexPhp = file_get_contents($indexPhpPath);

$passed = 0;
$failed = 0;

function assertCondition($cond, $label) {
    global $passed, $failed;
    if ($cond) {
        echo " [PASS] $label\n";
        $passed++;
    } else {
        echo " [FAIL] $label\n";
        $failed++;
    }
}

echo "=======================================================================\n";
echo "  MONOCHROME UI DESIGN SYSTEM & THEME LOCK VERIFICATION\n";
echo "=======================================================================\n\n";

echo "--- SECTION 1: Single-Source Monochrome Design Tokens (:root in app.css) ---\n";
assertCondition(strpos($appCss, '--lobey-bg-canvas: #0B0C0E;') !== false, 'Token --lobey-bg-canvas: #0B0C0E exists');
assertCondition(strpos($appCss, '--lobey-bg-surface: #121418;') !== false, 'Token --lobey-bg-surface: #121418 exists');
assertCondition(strpos($appCss, '--lobey-bg-elevated: #181B21;') !== false, 'Token --lobey-bg-elevated: #181B21 exists');
assertCondition(strpos($appCss, '--lobey-bg-inset: #0E1013;') !== false, 'Token --lobey-bg-inset: #0E1013 exists');
assertCondition(strpos($appCss, '--lobey-text-primary: #F3F2EE;') !== false, 'Token --lobey-text-primary: #F3F2EE exists');
assertCondition(strpos($appCss, '--lobey-text-secondary: #9296A0;') !== false, 'Token --lobey-text-secondary: #9296A0 exists');
assertCondition(strpos($appCss, '--lobey-text-muted: #666B76;') !== false, 'Token --lobey-text-muted: #666B76 exists');
assertCondition(strpos($appCss, '--lobey-border-subtle: rgba(255, 255, 255, 0.08);') !== false, 'Token --lobey-border-subtle exists');
assertCondition(strpos($appCss, '--lobey-border-strong: rgba(255, 255, 255, 0.16);') !== false, 'Token --lobey-border-strong exists');
assertCondition(strpos($appCss, '--lobey-focus-ring: #F3F2EE;') !== false, 'Token --lobey-focus-ring: #F3F2EE exists');
assertCondition(strpos($appCss, "'Instrument Serif'") !== false, 'Typography role Instrument Serif exists');
assertCondition(strpos($appCss, "'Plus Jakarta Sans'") !== false, 'Typography role Plus Jakarta Sans exists');
assertCondition(strpos($appCss, "'JetBrains Mono'") !== false, 'Typography role JetBrains Mono exists');
assertCondition(strpos($appCss, 'tabular-nums') !== false, 'Tabular-nums defined for numeric/score/currency data');

echo "\n--- SECTION 2: Bootstrap 5.3 Component Surface Overrides Globally ---\n";
// Modals & Drawers
assertCondition(preg_match('/\.modal-content.*?var\(--lobey-bg-surface\)/s', $appCss), '.modal-content forced to var(--lobey-bg-surface)');
assertCondition(preg_match('/\.offcanvas.*?var\(--lobey-bg-surface\)/s', $appCss), '.offcanvas forced to var(--lobey-bg-surface)');
assertCondition(preg_match('/\.btn-close.*?filter:\s*invert\(1\)\s*grayscale\(100%\)/s', $appCss), '.btn-close inverted and grayscaled');
assertCondition(strpos($appCss, 'rgba(5, 6, 8, 0.78)') !== false, 'Modal/offcanvas backdrop styled with rgba(5, 6, 8, 0.78)');

// Menus & Dropdowns
assertCondition(preg_match('/\.dropdown-menu.*?var\(--lobey-bg-surface\)/s', $appCss), '.dropdown-menu forced to var(--lobey-bg-surface)');
assertCondition(strpos($appCss, '0 12px 32px rgba(0, 0, 0, 0.55)') !== false, 'Dropdown menu has 0 12px 32px shadow');
assertCondition(preg_match('/\.dropdown-item:hover.*?var\(--lobey-bg-elevated\)/s', $appCss), '.dropdown-item hover forced to var(--lobey-bg-elevated)');

// Collapsibles & Accordions
assertCondition(strpos($appCss, '--bs-accordion-bg: var(--lobey-bg-surface)') !== false, '--bs-accordion-bg overridden');
assertCondition(strpos($appCss, '--bs-accordion-color: var(--lobey-text-primary)') !== false, '--bs-accordion-color overridden');
assertCondition(strpos($appCss, '--bs-accordion-active-bg: var(--lobey-bg-elevated)') !== false, '--bs-accordion-active-bg overridden');
assertCondition(strpos($appCss, '--bs-accordion-active-color: var(--lobey-text-primary)') !== false, '--bs-accordion-active-color overridden');
assertCondition(strpos($appCss, '--bs-accordion-border-color: var(--lobey-border-subtle)') !== false, '--bs-accordion-border-color overridden');

// Forms & Tables
assertCondition(preg_match('/\.form-control.*?var\(--lobey-bg-inset\)/s', $appCss), '.form-control dark surface background applied');
assertCondition(strpos($appCss, '--bs-table-bg: transparent') !== false, '--bs-table-bg: transparent overridden');
assertCondition(strpos($appCss, '--bs-table-color: var(--lobey-text-primary)') !== false, '--bs-table-color overridden');
assertCondition(strpos($appCss, '--bs-table-hover-bg: var(--lobey-bg-elevated)') !== false, '--bs-table-hover-bg overridden');
assertCondition(strpos($appCss, '--bs-table-border-color: var(--lobey-border-subtle)') !== false, '--bs-table-border-color overridden');

// Global Light Surface Eradication
assertCondition(preg_match('/\.bg-light.*?var\(--lobey-bg-elevated\)/s', $appCss), '.bg-light globally overridden to elevated dark surface');
assertCondition(preg_match('/\.bg-white.*?var\(--lobey-bg-elevated\)/s', $appCss), '.bg-white globally overridden to elevated dark surface');
assertCondition(preg_match('/\.text-dark.*?var\(--lobey-text-primary\)/s', $appCss), '.text-dark globally overridden to var(--lobey-text-primary)');

echo "\n--- SECTION 3: Studio Stylesheets & Dynamic Content Sanitization ---\n";
assertCondition(strpos($wbCss, 'color-scheme: dark;') !== false, 'website-studio.css set to color-scheme: dark');
assertCondition(strpos($wbCss, '--wb-surface: var(--lobey-bg-canvas') !== false, 'website-studio.css uses --lobey-bg-canvas');
assertCondition(strpos($wbCss, '--wb-surface-raised: var(--lobey-bg-elevated') !== false, 'website-studio.css uses --lobey-bg-elevated');
assertCondition(strpos($componentsJs, 'normalizeMonochromeContent') !== false, 'components.js exports normalizeMonochromeContent');
assertCondition(strpos($disclosureJs, 'normalizeMonochromeContent(bodyHtml)') !== false, 'disclosure.js sanitizes modal & drawer bodyHtml');
assertCondition(strpos($indexPhp, "document.documentElement.setAttribute('data-bs-theme', 'dark');") !== false, 'index.php locks data-bs-theme="dark" early');

echo "\n--- SECTION 4: Restored Multi-Theme Engine (Without Overriding Default Monochrome) ---\n";
$appJs = file_get_contents(__DIR__ . '/../public/assets/js/app.js');

// Verify [data-bs-theme="dark"] does not blindly override non-default [data-theme] palettes
assertCondition(strpos($appCss, 'html[data-bs-theme="dark"]:not([data-theme])') !== false, '[data-bs-theme="dark"] scoped so non-default themes are never overridden');

// Theme definitions & distinct chromatic accents in app.css
assertCondition(strpos($appCss, '[data-theme="midnight"]') !== false && strpos($appCss, '#0d1117') !== false && strpos($appCss, '#6ea0ff') !== false, 'Midnight theme & indigo accent defined in app.css');
assertCondition(strpos($appCss, '[data-theme="ocean"]') !== false && strpos($appCss, '#0a1423') !== false && strpos($appCss, '#38bdf8') !== false, 'Ocean theme & sky-cyan accent defined in app.css');
assertCondition(strpos($appCss, '[data-theme="forest"]') !== false && strpos($appCss, '#0b160d') !== false && strpos($appCss, '#34d399') !== false, 'Forest theme & emerald accent defined in app.css');
assertCondition(strpos($appCss, '[data-theme="sunset"]') !== false && strpos($appCss, '#160e0b') !== false && strpos($appCss, '#fb923c') !== false, 'Sunset theme & amber accent defined in app.css');
assertCondition(strpos($appCss, '[data-theme="rose"]') !== false && strpos($appCss, '#150b11') !== false && strpos($appCss, '#fb7185') !== false, 'Rose theme & rose accent defined in app.css');
assertCondition(strpos($appCss, '[data-theme="light"]') !== false && strpos($appCss, '#f6f5f1') !== false, 'Daylight (Ivory) light theme defined in app.css');

// Theme registry in app.js
assertCondition(strpos($appJs, "id: 'midnight'") !== false, 'Midnight theme registered in app.js');
assertCondition(strpos($appJs, "id: 'ocean'") !== false, 'Ocean theme registered in app.js');
assertCondition(strpos($appJs, "id: 'forest'") !== false, 'Forest theme registered in app.js');
assertCondition(strpos($appJs, "id: 'sunset'") !== false, 'Sunset theme registered in app.js');
assertCondition(strpos($appJs, "id: 'rose'") !== false, 'Rose theme registered in app.js');
assertCondition(strpos($appJs, "id: 'light'") !== false, 'Daylight theme registered in app.js');

// Theme options in index.php FAB
assertCondition(strpos($indexPhp, "id:'midnight'") !== false, 'Midnight theme in index.php FAB');
assertCondition(strpos($indexPhp, "id:'ocean'") !== false, 'Ocean theme in index.php FAB');
assertCondition(strpos($indexPhp, "id:'forest'") !== false, 'Forest theme in index.php FAB');
assertCondition(strpos($indexPhp, "id:'sunset'") !== false, 'Sunset theme in index.php FAB');
assertCondition(strpos($indexPhp, "id:'rose'") !== false, 'Rose theme in index.php FAB');
assertCondition(strpos($indexPhp, "id:'light'") !== false, 'Daylight theme in index.php FAB');

echo "\n=======================================================================\n";
echo "  SUMMARY: $passed Passed, $failed Failed\n";
echo "=======================================================================\n";

if ($failed > 0) exit(1);
