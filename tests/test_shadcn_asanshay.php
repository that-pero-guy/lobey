<?php
/**
 * ============================================================================
 * LOBEY OS — SHADCN ASANSHAY & MICRO-INTERACTIONS PHP VERIFICATION
 * Validates asset files, exports, CSS definitions, and public integration.
 * ============================================================================
 */

declare(strict_types=1);

echo "=========================================================\n";
echo "  LOBEY OS — SHADCN ASANSHAY & MICRO-INTERACTIONS TEST\n";
echo "=========================================================\n\n";

$baseDir = dirname(__DIR__);
$testsTotal = 0;
$testsPassed = 0;

function assertTest(string $name, bool $condition, string $detail = ''): void {
    global $testsTotal, $testsPassed;
    $testsTotal++;
    if ($condition) {
        echo "  [PASS] {$name}\n";
        $testsPassed++;
    } else {
        echo "  [FAIL] {$name}" . ($detail ? " — {$detail}" : '') . "\n";
    }
}

// 1. Check file existence
$jsFile = $baseDir . '/public/assets/js/ui/shadcn-asanshay.js';
assertTest('shadcn-asanshay.js exists', file_exists($jsFile));

$interactionsFile = $baseDir . '/public/assets/js/ui/interactions.js';
assertTest('interactions.js exists', file_exists($interactionsFile));

$componentsFile = $baseDir . '/public/assets/js/ui/components.js';
assertTest('components.js exists', file_exists($componentsFile));

$cssFile = $baseDir . '/public/assets/css/app.css';
assertTest('app.css exists', file_exists($cssFile));

$builderFile = $baseDir . '/public/assets/js/modules/website-builder.js';
assertTest('website-builder.js exists', file_exists($builderFile));

// 2. Validate component exports in components.js
$componentsContent = file_get_contents($componentsFile);
assertTest(
    'components.js re-exports shadcn-asanshay.js',
    str_contains($componentsContent, "export * from './shadcn-asanshay.js';")
);

assertTest(
    'components.js re-exports interactions.js',
    str_contains($componentsContent, "export * from './interactions.js';")
);

// 3. Validate Asanshay primitives in shadcn-asanshay.js
$asanshayContent = file_get_contents($jsFile);
$expectedFunctions = [
    'ensureAsanshaySvgFilters',
    'renderMorphingText',
    'renderMorphingTextInString',
    'bindMorphingText',
    'renderMotionBlurText',
    'updateMotionBlurText',
    'renderTextWrap',
    'renderWindowBadge',
    'renderLongPressButton',
    'renderHoldToDeleteButton',
    'bindLongPressButton',
    'bindHoldToDelete',
    'renderNumberInput',
    'bindNumberInput',
    'renderReveal',
    'bindReveal',
    'renderReasoningBlock',
    'bindReasoningBlock',
    'renderToolCallCard',
    'renderChatInput',
    'bindChatInput',
    'renderCommandPrompt',
    'openAsanshayShowcaseModal',
    'initShadcnAsanshay'
];

foreach ($expectedFunctions as $fn) {
    assertTest("shadcn-asanshay.js exports {$fn}", str_contains($asanshayContent, "export function {$fn}"));
}

// 4. Validate Micro-Interactions Engine in interactions.js
$interactionsContent = file_get_contents($interactionsFile);
$expectedInteractions = [
    'initGlobalInteractions',
    'initTactileRipples',
    'initCursorSpotlight',
    'initCopyToClipboardMicro',
    'initFormControlsMicro',
    'animateCounters',
    'observeScrollReveals',
    'triggerMicroBurst',
    'observeDynamicContent'
];

foreach ($expectedInteractions as $fn) {
    assertTest("interactions.js exports {$fn}", str_contains($interactionsContent, "export function {$fn}"));
}

// 5. Validate CSS definitions in app.css
$cssContent = file_get_contents($cssFile);
$expectedCssClasses = [
    '#asanshay-threshold',
    '.asanshay-morphing-text-wrap',
    '.asanshay-morph-stage',
    '.asanshay-morph-word',
    '.asanshay-motion-blur-wrap',
    '.asanshay-text-balance',
    '.asanshay-text-pretty',
    '.asanshay-text-fluid',
    '.asanshay-window-badge',
    '.asanshay-window-badge-dots',
    '.asanshay-long-press',
    '.asanshay-long-press-fill',
    '.lobey-hold-to-delete',
    '.asanshay-number-scrubber',
    '.asanshay-reveal',
    '.asanshay-reasoning',
    '.asanshay-tool-call',
    '.asanshay-chat-input-shell',
    '.asanshay-command-bar',
    '.micro-interactive-host',
    '.micro-ripple',
    '@keyframes microRippleWave',
    '@keyframes microCheckBounce',
    '.form-check-input.micro-toggled',
    '.micro-copy-pill',
    '@keyframes microPopIn',
    '@keyframes microPopOut',
    '.micro-particle-burst',
    '.micro-particle',
    '@keyframes microParticleFly',
    '@keyframes microPulseWave',
    '.wb-status-live::before',
    '.wb-accent-swatch:hover',
    '.table tbody tr:hover'
];

foreach ($expectedCssClasses as $cls) {
    assertTest("app.css includes rule {$cls}", str_contains($cssContent, $cls));
}

// 6. Validate website-builder.js integration
$builderContent = file_get_contents($builderFile);
assertTest(
    'website-builder imports shadcn-asanshay components',
    str_contains($builderContent, 'from \'../ui/shadcn-asanshay.js\';')
);

assertTest(
    'website-builder uses renderLongPressButton for reset',
    str_contains($builderContent, 'renderLongPressButton({') && str_contains($builderContent, 'wb-reset-theme-customizations')
);

assertTest(
    'website-builder binds long-press hold-to-confirm on reset button',
    str_contains($builderContent, 'bindLongPressButton(resetBtn,')
);

assertTest(
    'website-builder has Asanshay UI Playground button',
    str_contains($builderContent, 'wb-open-asanshay-showcase') && str_contains($builderContent, 'openAsanshayShowcaseModal')
);

assertTest(
    'website-builder uses asanshay-text-balance and renderMorphingTextInString for hero titles',
    str_contains($builderContent, 'ss-hero-title asanshay-text-balance') && str_contains($builderContent, 'renderMorphingTextInString(')
);

assertTest(
    'website-builder auto-initializes Asanshay components in live preview',
    str_contains($builderContent, 'initShadcnAsanshay(previewHost)')
);

assertTest(
    'website-builder triggers micro celebration confetti burst on save',
    str_contains($builderContent, 'triggerMicroBurst(saveBtn)')
);

// 8. Validate Hold-to-Delete for Critical Actions (Deleting & Uninstallation)
$marketplaceFile = __DIR__ . '/../public/assets/js/modules/marketplace.js';
$disclosureFile = __DIR__ . '/../public/assets/js/ui/disclosure.js';
$marketplaceContent = file_get_contents($marketplaceFile);
$disclosureContent = file_get_contents($disclosureFile);

assertTest(
    'marketplace uses hold-to-delete for app uninstallation modal',
    str_contains($marketplaceContent, 'lobey-hold-to-delete') &&
    str_contains($marketplaceContent, 'Hold to Uninstall App') &&
    str_contains($marketplaceContent, 'bindLongPressButton(uninstallConfirmBtn')
);

assertTest(
    'disclosure confirmAction uses hold-to-delete for critical and destructive actions',
    str_contains($disclosureContent, 'lobey-hold-to-delete') &&
    str_contains($disclosureContent, 'bindLongPressButton(okBtn') &&
    str_contains($disclosureContent, 'asanshay-long-press--danger')
);

echo "\nSummary: {$testsPassed} / {$testsTotal} assertions passed.\n";
if ($testsPassed !== $testsTotal) {
    exit(1);
}
echo "Shadcn Asanshay & Micro-Interactions PHP verification completed successfully!\n\n";
