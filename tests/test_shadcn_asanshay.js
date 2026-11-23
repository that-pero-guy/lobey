/**
 * ============================================================================
 * LOBEY OS — SHADCN ASANSHAY & MICRO-INTERACTIONS TEST HARNESS (Node.js)
 * Tests UI generation, HTML safety, data attributes, regex parsing, and micro-physics.
 * ============================================================================
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import components directly
import {
    renderMorphingText,
    renderMorphingTextInString,
    renderMotionBlurText,
    renderTextWrap,
    renderWindowBadge,
    renderLongPressButton,
    renderHoldToDeleteButton,
    bindLongPressButton,
    bindHoldToDelete,
    renderNumberInput,
    renderReveal,
    renderReasoningBlock,
    renderToolCallCard,
    renderChatInput,
    renderCommandPrompt
} from '../public/assets/js/ui/shadcn-asanshay.js';

// Import micro-interactions engine directly
import {
    initGlobalInteractions,
    initTactileRipples,
    initCursorSpotlight,
    initCopyToClipboardMicro,
    initFormControlsMicro,
    animateCounters,
    observeScrollReveals,
    triggerMicroBurst,
    observeDynamicContent
} from '../public/assets/js/ui/interactions.js';

console.log('=========================================================');
console.log('  LOBEY OS — SHADCN ASANSHAY & MICRO-INTERACTIONS TESTS');
console.log('=========================================================\n');

let totalTests = 0;
let passedTests = 0;

function it(name, fn) {
    totalTests++;
    try {
        fn();
        console.log(`  ✓ ${name}`);
        passedTests++;
    } catch (err) {
        console.error(`  ✗ ${name}`);
        console.error(`    ${err.message}`);
    }
}

// 1. MORPHING TEXT
it('renderMorphingText renders valid container with JSON texts and morph stage', () => {
    const html = renderMorphingText(['Creativity', 'Science', 'Leadership'], {
        id: 'hero-morph',
        intervalMs: 3000,
        morphTimeMs: 650
    });
    assert.match(html, /id="hero-morph"/);
    assert.match(html, /class="asanshay-morphing-text-wrap/);
    assert.match(html, /data-asanshay-morph/);
    assert.match(html, /data-texts="\[&quot;Creativity&quot;,&quot;Science&quot;,&quot;Leadership&quot;\]"/);
    assert.match(html, /data-interval="3000"/);
    assert.match(html, /data-morph-time="650"/);
    assert.match(html, /<span class="asanshay-morph-word asanshay-morph-word--1">Creativity<\/span>/);
});

// 2. MORPHING TEXT IN STRING (Inline bracket parser)
it('renderMorphingTextInString parses [Word1|Word2] and preserves literal text', () => {
    const input = 'Inspiring [Excellence|Integrity|Character] in our school & community';
    const result = renderMorphingTextInString(input);
    assert.match(result, /^Inspiring /);
    assert.match(result, /class="asanshay-morphing-text-wrap asanshay-morph-inline/);
    assert.match(result, /in our school &amp; community$/);
    assert.match(result, /data-texts="\[&quot;Excellence&quot;,&quot;Integrity&quot;,&quot;Character&quot;\]"/);
});

it('renderMorphingTextInString safely handles strings without morphing tokens', () => {
    const plain = 'Normal headline <with> special characters & symbols';
    const result = renderMorphingTextInString(plain);
    assert.equal(result, 'Normal headline &lt;with&gt; special characters &amp; symbols');
});

// 3. MOTION BLUR TEXT
it('renderMotionBlurText splits words into kinetic tokens with stagger delays', () => {
    const html = renderMotionBlurText('Future Ready Scholars', { staggerMs: 40 });
    assert.match(html, /class="asanshay-motion-blur-wrap/);
    assert.match(html, /animation-delay: 0ms;.*Future/);
    assert.match(html, /animation-delay: 40ms;.*Ready/);
    assert.match(html, /animation-delay: 80ms;.*Scholars/);
});

// 4. TEXT WRAP UTILITIES
it('renderTextWrap supports balance, pretty and custom HTML tags', () => {
    const heading = renderTextWrap('Balanced Academic Headline', { mode: 'balance', tag: 'h2' });
    assert.match(heading, /^<h2 class="asanshay-text-balance ">Balanced Academic Headline<\/h2>$/);

    const paragraph = renderTextWrap('Prose without single word orphans at end', { mode: 'pretty', tag: 'p' });
    assert.match(paragraph, /^<p class="asanshay-text-pretty ">Prose without single word orphans at end<\/p>$/);

    const fluid = renderTextWrap('Fluid Size Text', { mode: 'fluid', tag: 'span' });
    assert.match(fluid, /^<span class="asanshay-text-fluid ">Fluid Size Text<\/span>$/);
});

// 5. WINDOW BADGE
it('renderWindowBadge renders macOS traffic lights and live status pip', () => {
    const badge = renderWindowBadge({
        label: 'ds.asanshay.com',
        dots: true,
        pip: true,
        status: 'live',
        variant: 'glass'
    });
    assert.match(badge, /class="asanshay-window-badge asanshay-window-badge--glass asanshay-window-badge--live "/);
    assert.match(badge, /asanshay-dot--red/);
    assert.match(badge, /asanshay-dot--yellow/);
    assert.match(badge, /asanshay-dot--green/);
    assert.match(badge, /asanshay-window-badge-pip is-live/);
    assert.match(badge, /<span class="asanshay-window-badge-label">ds\.asanshay\.com<\/span>/);
});

// 6. LONG PRESS BUTTON & HOLD-TO-DELETE
it('renderLongPressButton outputs hold-to-confirm markup with fill container and timer', () => {
    const btn = renderLongPressButton({
        id: 'confirm-reset',
        label: 'Hold to Reset Defaults',
        icon: 'rotate-left',
        durationMs: 1400,
        variant: 'warning'
    });
    assert.match(btn, /id="confirm-reset"/);
    assert.match(btn, /data-asanshay-longpress/);
    assert.match(btn, /data-duration="1400"/);
    assert.match(btn, /class="asanshay-long-press asanshay-long-press--warning "/);
    assert.match(btn, /<span class="asanshay-long-press-fill" aria-hidden="true"><\/span>/);
    assert.match(btn, /<span class="asanshay-long-press-label">Hold to Reset Defaults<\/span>/);
    assert.match(btn, /<span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true">Hold<\/span>/);
});

it('renderHoldToDeleteButton outputs hold-to-delete markup with danger variant and fill container', () => {
    const btn = renderHoldToDeleteButton({
        id: 'confirm-delete-action',
        label: 'Hold to Delete Record',
        durationMs: 1500
    });
    assert.match(btn, /id="confirm-delete-action"/);
    assert.match(btn, /data-asanshay-longpress/);
    assert.match(btn, /data-duration="1500"/);
    assert.match(btn, /asanshay-long-press--danger/);
    assert.match(btn, /lobey-hold-to-delete/);
    assert.match(btn, /<span class="asanshay-long-press-fill" aria-hidden="true"><\/span>/);
    assert.match(btn, /<span class="asanshay-long-press-label">Hold to Delete Record<\/span>/);
    assert.match(btn, /<span class="asanshay-long-press-timer small text-muted-ink" aria-hidden="true">Hold<\/span>/);
});

it('marketplace and disclosure enforce hold-to-delete for uninstallation and critical actions', () => {
    const marketplaceCode = fs.readFileSync(path.join(__dirname, '../public/assets/js/modules/marketplace.js'), 'utf8');
    const disclosureCode = fs.readFileSync(path.join(__dirname, '../public/assets/js/ui/disclosure.js'), 'utf8');
    const cssCode = fs.readFileSync(path.join(__dirname, '../public/assets/css/app.css'), 'utf8');

    assert.match(marketplaceCode, /lobey-hold-to-delete/);
    assert.match(marketplaceCode, /Hold to Uninstall App/);
    assert.match(marketplaceCode, /bindLongPressButton\(uninstallConfirmBtn/);

    assert.match(disclosureCode, /lobey-hold-to-delete/);
    assert.match(disclosureCode, /Hold to/);
    assert.match(disclosureCode, /bindLongPressButton\(okBtn/);

    assert.match(cssCode, /\.lobey-hold-to-delete/);
    assert.match(cssCode, /\.asanshay-long-press--danger\.is-completed/);
    assert.match(cssCode, /\.asanshay-long-press--danger\.is-pressing/);
});

// 7. NUMBER INPUT & DRAG SCRUBBER
it('renderNumberInput outputs spinbutton scrubber with step buttons and min/max bounds', () => {
    const num = renderNumberInput({
        id: 'font-scale-control',
        label: 'Font Scale',
        value: 100,
        min: 80,
        max: 140,
        step: 2,
        unit: '%'
    });
    assert.match(num, /id="font-scale-control"/);
    assert.match(num, /data-asanshay-number/);
    assert.match(num, /data-min="80"/);
    assert.match(num, /data-max="140"/);
    assert.match(num, /data-step="2"/);
    assert.match(num, /data-step-down/);
    assert.match(num, /data-step-up/);
    assert.match(num, /role="spinbutton"/);
    assert.match(num, /aria-valuenow="100"/);
    assert.match(num, /<span class="asanshay-number-val">100<\/span>/);
    assert.match(num, /<span class="asanshay-number-unit">%<\/span>/);
});

// 8. REVEAL WRAPPER
it('renderReveal outputs in-view scroll animation wrapper with directional classes', () => {
    const rev = renderReveal('<p>Animated content</p>', { delayMs: 150, direction: 'up' });
    assert.match(rev, /class="asanshay-reveal asanshay-reveal--up "/);
    assert.match(rev, /data-asanshay-reveal/);
    assert.match(rev, /data-reveal-delay="150"/);
    assert.match(rev, /<p>Animated content<\/p>/);
});

// 9. AI REASONING BLOCK
it('renderReasoningBlock renders collapsible thinking disclosure with timer and steps', () => {
    const reasoning = renderReasoningBlock({
        id: 'ai-think-card',
        durationSec: 2.1,
        summary: 'Calculated honors ranking',
        steps: [
            { label: 'Validated semester weighting', done: true },
            { label: 'Generated final report card', done: true }
        ]
    });
    assert.match(reasoning, /id="ai-think-card"/);
    assert.match(reasoning, /data-asanshay-reasoning/);
    assert.match(reasoning, /class="asanshay-reasoning  "/);
    assert.match(reasoning, /<span class="asanshay-reasoning-timer">2\.1s<\/span>/);
    assert.match(reasoning, /Calculated honors ranking/);
    assert.match(reasoning, /Validated semester weighting/);
    assert.match(reasoning, /Generated final report card/);
});

// 10. AI TOOL CALL CARD
it('renderToolCallCard formats tool execution with input and output JSON blocks', () => {
    const card = renderToolCallCard({
        toolName: 'sync_theme_tokens',
        status: 'completed',
        inputJson: { preset: 'heritage_ivory', accent: '#9A7432' },
        outputJson: { status: 'success', synced: true }
    });
    assert.match(card, /class="asanshay-tool-call "/);
    assert.match(card, /sync_theme_tokens/);
    assert.match(card, /completed/);
    assert.match(card, /&quot;preset&quot;: &quot;heritage_ivory&quot;/);
    assert.match(card, /&quot;status&quot;: &quot;success&quot;/);
});

// 11. CHAT INPUT & COMMAND PROMPT
it('renderChatInput and renderCommandPrompt produce accessible controls', () => {
    const chat = renderChatInput({ id: 'custom-chat-input', placeholder: 'Ask AI...' });
    assert.match(chat, /id="custom-chat-input"/);
    assert.match(chat, /class="asanshay-chat-textarea"/);
    assert.match(chat, /placeholder="Ask AI\.\.\."/);

    const cmd = renderCommandPrompt({ id: 'spotlight-bar', shortcut: '⌘K' });
    assert.match(cmd, /id="spotlight-bar"/);
    assert.match(cmd, /class="asanshay-command-bar"/);
    assert.match(cmd, /<kbd class="asanshay-kbd">⌘K<\/kbd>/);
});

// 12. APP-WIDE MICRO-INTERACTIONS ENGINE
it('interactions.js exports master initializer and specialized micro-interaction handlers', () => {
    assert.equal(typeof initGlobalInteractions, 'function');
    assert.equal(typeof initTactileRipples, 'function');
    assert.equal(typeof initCursorSpotlight, 'function');
    assert.equal(typeof initCopyToClipboardMicro, 'function');
    assert.equal(typeof initFormControlsMicro, 'function');
    assert.equal(typeof animateCounters, 'function');
    assert.equal(typeof observeScrollReveals, 'function');
    assert.equal(typeof triggerMicroBurst, 'function');
    assert.equal(typeof observeDynamicContent, 'function');
});

// 13. CSS APPARATUS INTEGRITY
it('public/assets/css/app.css contains all required Asanshay and Micro-Interaction rules and physics', () => {
    const cssPath = path.resolve(__dirname, '../public/assets/css/app.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');

    const requiredTokens = [
        '#asanshay-threshold',
        '.asanshay-morphing-text-wrap',
        '.asanshay-morph-stage',
        '.asanshay-morph-word',
        '.asanshay-motion-blur-wrap',
        '.asanshay-motion-token',
        '@keyframes asanshayMotionBlurIn',
        '.asanshay-text-balance',
        '.asanshay-text-pretty',
        '.asanshay-text-fluid',
        '.asanshay-window-badge',
        '.asanshay-dot--red',
        '.asanshay-dot--yellow',
        '.asanshay-dot--green',
        '.asanshay-long-press',
        '.asanshay-long-press-fill',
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

    for (const token of requiredTokens) {
        assert.ok(cssContent.includes(token), `CSS is missing token: "${token}"`);
    }
});

console.log(`\nResults: ${passedTests}/${totalTests} tests passed.`);
if (passedTests !== totalTests) {
    process.exit(1);
}
console.log('All Shadcn Asanshay & Micro-Interactions tests passed successfully!\n');
