<?php
declare(strict_types=1);

/**
 * Lobey OS — Coconut UI Microinteractions & Optical Polish Verification Test
 */

$baseDir = dirname(__DIR__);
$cssFile = $baseDir . '/public/assets/css/coconut-ui.css';
$jsFile = $baseDir . '/public/assets/js/ui/coconut-ui.js';
$appJsFile = $baseDir . '/public/assets/js/app.js';
$interactionsJsFile = $baseDir . '/public/assets/js/ui/interactions.js';
$indexPhpFile = $baseDir . '/public/index.php';
$swJsFile = $baseDir . '/public/sw.js';

$passed = 0;
$failed = 0;

function assertCondition(string $name, bool $condition, string $detail = ''): void {
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo " [PASS] {$name}\n";
    } else {
        $failed++;
        echo " [FAIL] {$name}" . ($detail ? " — {$detail}" : "") . "\n";
    }
}

echo "=======================================================================\n";
echo "  COCONUT UI — MICROINTERACTIONS & OPTICAL CENTERING TEST\n";
echo "=======================================================================\n\n";

// --- SUITE 1: CSS Architecture & Token Foundations ---
echo "--- TEST SUITE 1: CSS Architecture & Token Foundations ---\n";
assertCondition("coconut-ui.css file exists", file_exists($cssFile));
$cssContent = file_get_contents($cssFile);

assertCondition("CSS defines --co-spring timing function", str_contains($cssContent, '--co-spring:'));
assertCondition("CSS defines --co-optical-nudge variable", str_contains($cssContent, '--co-optical-nudge:'));
assertCondition("CSS defines --co-press-scale variable", str_contains($cssContent, '--co-press-scale:'));
assertCondition("CSS defines .co-spring-pressed class", str_contains($cssContent, '.co-spring-pressed'));
assertCondition("CSS defines .co-particle-burst and keyframes", str_contains($cssContent, '.co-particle-burst') && str_contains($cssContent, '@keyframes coParticleFly'));
assertCondition("CSS defines .co-icon-aligned optical helper", str_contains($cssContent, '.co-icon-aligned'));
assertCondition("CSS defines @media (prefers-reduced-motion) safety guard", str_contains($cssContent, 'prefers-reduced-motion: reduce'));

// --- SUITE 2: Optical Centering & Modern Web Design Rules ---
echo "\n--- TEST SUITE 2: Optical Centering & Modern Web Design Rules ---\n";
assertCondition("CSS centers empty states with flexbox", str_contains($cssContent, '.lobey-empty-state') && str_contains($cssContent, 'justify-content: center'));
assertCondition("CSS styles empty state icons", str_contains($cssContent, '.lobey-empty-icon'));
assertCondition("CSS centers modal-dialog vertically and horizontally", str_contains($cssContent, '.modal-dialog') && str_contains($cssContent, 'min-height: calc(100dvh - 2rem)'));
assertCondition("CSS centers status badges in tables", str_contains($cssContent, '.table-col-status') && str_contains($cssContent, 'text-align: center'));
assertCondition("CSS enforces tabular-nums for numeric table columns", str_contains($cssContent, '.table-col-numeric') && str_contains($cssContent, 'font-variant-numeric: tabular-nums'));
assertCondition("CSS aligns table action buttons", str_contains($cssContent, '.table-col-actions') && str_contains($cssContent, 'text-align: right'));
assertCondition("CSS balances text line wrapping on headings", str_contains($cssContent, 'text-wrap: balance'));
assertCondition("CSS balances paragraph text-wrap pretty", str_contains($cssContent, 'text-wrap: pretty'));
assertCondition("CSS centers pagination controls", str_contains($cssContent, '.pagination') && str_contains($cssContent, 'justify-content: center'));
assertCondition("CSS positions toast notifications at viewport bottom-right", str_contains($cssContent, '.co-toast-region') && str_contains($cssContent, 'right: 1.5rem'));

// --- SUITE 3: JavaScript Engine & Microinteraction APIs ---
echo "\n--- TEST SUITE 3: JavaScript Engine & Microinteraction APIs ---\n";
assertCondition("coconut-ui.js module exists", file_exists($jsFile));
$jsContent = file_get_contents($jsFile);

assertCondition("JS exports initCoconutUI", str_contains($jsContent, 'export function initCoconutUI'));
assertCondition("JS exports showCoconutToast", str_contains($jsContent, 'export function showCoconutToast'));
assertCondition("JS exports triggerCoconutBurst", str_contains($jsContent, 'export function triggerCoconutBurst'));
assertCondition("JS exports observeCoconutReveals", str_contains($jsContent, 'export function observeCoconutReveals'));
assertCondition("JS exports enhanceOpticalCentering", str_contains($jsContent, 'export function enhanceOpticalCentering'));
assertCondition("JS implements pointerdown spring press physics", str_contains($jsContent, 'initCoconutSpringPress'));
assertCondition("JS implements magnetic 3D card tilt & spotlight", str_contains($jsContent, 'initCoconutMagneticCards'));
assertCondition("JS implements smooth spring disclosure accordion", str_contains($jsContent, 'initCoconutDisclosures'));
assertCondition("JS implements dynamic MutationObserver for SPA changes", str_contains($jsContent, 'observeCoconutDynamicContent'));

// --- SUITE 4: Pipeline Wiring & App Integration ---
echo "\n--- TEST SUITE 4: Pipeline Wiring & App Integration ---\n";
$indexContent = file_get_contents($indexPhpFile);
assertCondition("index.php links coconut-ui.css with kernel versioning", str_contains($indexContent, '/assets/css/coconut-ui.css?v=<?= LOBEY_OS_KERNEL_VERSION ?>'));

$appJsContent = file_get_contents($appJsFile);
assertCondition("app.js imports initCoconutUI", str_contains($appJsContent, 'initCoconutUI'));
assertCondition("app.js calls initCoconutUI()", str_contains($appJsContent, 'initCoconutUI();'));

$interactionsContent = file_get_contents($interactionsJsFile);
assertCondition("interactions.js connects with coconut-ui.js", str_contains($interactionsContent, "from './coconut-ui.js'"));
assertCondition("interactions.js triggers Coconut celebratory bursts", str_contains($interactionsContent, 'triggerCoconutBurst'));

$swContent = file_get_contents($swJsFile);
assertCondition("sw.js caches coconut-ui.css in APP_SHELL_ASSETS", str_contains($swContent, "'/assets/css/coconut-ui.css'"));
assertCondition("sw.js caches coconut-ui.js in APP_SHELL_ASSETS", str_contains($swContent, "'/assets/js/ui/coconut-ui.js'"));

echo "\n=======================================================================\n";
echo "  SUMMARY: {$passed} Passed, {$failed} Failed\n";
echo "=======================================================================\n";

exit($failed > 0 ? 1 : 0);
