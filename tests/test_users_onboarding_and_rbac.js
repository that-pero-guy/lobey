/**
 * ============================================================================
 * LOBEY OS — FRONTEND ONBOARDING & ROLE CONTROLS (Node.js Test Harness)
 * Verifies frontend permissions engine, scoping filters, subdomain slugification,
 * password strength scoring, and mandatory onboarding gate logic.
 * ============================================================================
 */

import assert from 'node:assert/strict';

// Polyfill browser sessionStorage in Node.js test environment
if (typeof globalThis.sessionStorage === 'undefined') {
    const store = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => store.get(k) || null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear(),
    };
}
import {
    PAGE_GROUPS,
    SCOPE_OPTIONS,
    ACTION_FLAGS,
    canAccessPage,
    canAccessAnyPage,
    canPerformAction,
    getDataScope,
    shouldMaskFinance,
    filterScopedClassArms,
    filterScopedSubjects,
    filterScopedStudents,
    filterScopedLedger,
    isSupportReadOnly,
    isSupportOverride,
    getEffectiveMatrix
} from '../public/assets/js/ui/permissions.js';

import { slugifySubdomain } from '../public/assets/js/ui/components.js';

console.log('=======================================================================');
console.log('  LOBEY OS — FRONTEND ONBOARDING & ROLE CONTROLS JAVASCRIPT TESTS');
console.log('=======================================================================\n');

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

// -------------------------------------------------------------
// TEST SUITE 1: Permission Schema & Matrix Definitions
// -------------------------------------------------------------
console.log('--- TEST SUITE 1: Permission Schema & Matrix Definitions ---');

it('PAGE_GROUPS contains exactly 4 functional groups with 13 distinct page keys', () => {
    assert.equal(PAGE_GROUPS.length, 4, 'Should have 4 page groups');
    const allKeys = PAGE_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    assert.equal(allKeys.length, 13, 'Should have exactly 13 total page keys');
    const uniqueKeys = new Set(allKeys);
    assert.equal(uniqueKeys.size, 13, 'All 13 page keys must be unique');

    assert.ok(uniqueKeys.has('academics.students'), 'Has academics.students');
    assert.ok(uniqueKeys.has('academics.gradebook'), 'Has academics.gradebook');
    assert.ok(uniqueKeys.has('bursary.ledger'), 'Has bursary.ledger');
    assert.ok(uniqueKeys.has('settings.roles'), 'Has settings.roles');
    assert.ok(uniqueKeys.has('settings.billing'), 'Has settings.billing');
});

it('SCOPE_OPTIONS defines 4 strict scope tiers', () => {
    assert.equal(SCOPE_OPTIONS.length, 4, 'Should have 4 scope tiers');
    const scopeValues = SCOPE_OPTIONS.map((s) => s.value);
    assert.deepEqual(scopeValues, ['all', 'assigned_classes_only', 'assigned_subjects_only', 'self_created_only']);
});

it('ACTION_FLAGS defines all 6 action and visibility flags', () => {
    assert.equal(ACTION_FLAGS.length, 6, 'Should have 6 action flags');
    const actionKeys = ACTION_FLAGS.map((a) => a.key);
    assert.deepEqual(actionKeys, [
        'can_create',
        'can_edit',
        'can_edit_locked_terms',
        'can_delete',
        'can_export_print',
        'mask_financial_figures'
    ]);
});

// -------------------------------------------------------------
// TEST SUITE 2: Role Page Access & Action Permissions
// -------------------------------------------------------------
console.log('\n--- TEST SUITE 2: Role Page Access & Action Permissions ---');

const ownerOperator = { role: 'school_owner' };
const principalOperator = { role: 'principal' };
const bursarOperator = { role: 'bursar' };
const teacherOperator = { role: 'teacher', assigned_class_arms: ['arm-1'], assigned_subjects: ['sub-math'] };
const guestOperator = { role: 'guest' };

it('School Owner has universal access to all 13 pages and full unmasked actions', () => {
    const allKeys = PAGE_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    allKeys.forEach((key) => {
        assert.equal(canAccessPage(ownerOperator, key), true, `Owner should have access to ${key}`);
    });
    assert.equal(canPerformAction(ownerOperator, 'can_create'), true);
    assert.equal(canPerformAction(ownerOperator, 'can_edit'), true);
    assert.equal(canPerformAction(ownerOperator, 'can_delete'), true);
    assert.equal(canPerformAction(ownerOperator, 'can_edit_locked_terms'), true);
    assert.equal(shouldMaskFinance(ownerOperator), false, 'Finance should never be masked for school owner');
    assert.equal(getDataScope(ownerOperator), 'all');
});

it('Principal has operational and academic access, but settings.billing is blocked', () => {
    assert.equal(canAccessPage(principalOperator, 'academics.students'), true);
    assert.equal(canAccessPage(principalOperator, 'academics.gradebook'), true);
    assert.equal(canAccessPage(principalOperator, 'settings.roles'), true);
    assert.equal(canAccessPage(principalOperator, 'settings.billing'), false, 'Principal must NOT access billing');
    assert.equal(shouldMaskFinance(principalOperator), false);
    assert.equal(getDataScope(principalOperator), 'all');
});

it('Senior Bursar is restricted to bursary pages and student directory only', () => {
    assert.equal(canAccessPage(bursarOperator, 'bursary.overview'), true);
    assert.equal(canAccessPage(bursarOperator, 'bursary.ledger'), true);
    assert.equal(canAccessPage(bursarOperator, 'bursary.receipts'), true);
    assert.equal(canAccessPage(bursarOperator, 'academics.students'), true);
    assert.equal(canAccessPage(bursarOperator, 'academics.gradebook'), false, 'Bursar must not access gradebook');
    assert.equal(canAccessPage(bursarOperator, 'settings.roles'), false, 'Bursar must not access staff roles');
    assert.equal(shouldMaskFinance(bursarOperator), false);
});

it('Teacher default has academic pages, bursary blocked, and finance figures masked', () => {
    assert.equal(canAccessPage(teacherOperator, 'academics.students'), true);
    assert.equal(canAccessPage(teacherOperator, 'academics.gradebook'), true);
    assert.equal(canAccessPage(teacherOperator, 'academics.attendance'), true);
    assert.equal(canAccessPage(teacherOperator, 'bursary.ledger'), false, 'Teacher must not access bursary ledger');
    assert.equal(canAccessPage(teacherOperator, 'bursary.overview'), false, 'Teacher must not access bursary overview');
    assert.equal(shouldMaskFinance(teacherOperator), true, 'Teacher must have financial figures masked');
    assert.equal(canPerformAction(teacherOperator, 'can_delete'), false, 'Teacher cannot delete records');
    assert.equal(getDataScope(teacherOperator), 'assigned_classes_only');
});

it('Support Read-Only mode blocks all mutating actions while keeping read access', () => {
    const supportReadOnlyOp = {
        role: 'school_owner',
        is_support_read_only: true,
        is_impersonating: true
    };
    assert.equal(isSupportReadOnly(supportReadOnlyOp), true);
    assert.equal(canPerformAction(supportReadOnlyOp, 'can_create'), false, 'Create action blocked in read-only audit');
    assert.equal(canPerformAction(supportReadOnlyOp, 'can_edit'), false, 'Edit action blocked in read-only audit');
    assert.equal(canPerformAction(supportReadOnlyOp, 'can_delete'), false, 'Delete action blocked in read-only audit');
});

it('Superadmin Full Control Override allows all administrative actions unconditionally', () => {
    const supportOverrideOp = {
        role: 'support_admin',
        is_support_override: true
    };
    assert.equal(isSupportOverride(supportOverrideOp), true);
    assert.equal(canAccessPage(supportOverrideOp, 'settings.billing'), true);
    assert.equal(canPerformAction(supportOverrideOp, 'can_create'), true);
    assert.equal(canPerformAction(supportOverrideOp, 'can_delete'), true);
    assert.equal(getDataScope(supportOverrideOp), 'all');
});

// -------------------------------------------------------------
// TEST SUITE 3: Data Scoping & Multi-Scope Filtering
// -------------------------------------------------------------
console.log('\n--- TEST SUITE 3: Data Scoping & Multi-Scope Filtering ---');

const mockClassArms = [
    { id: 'arm-1', name: 'JSS 1 Gold' },
    { id: 'arm-2', name: 'JSS 1 Silver' },
    { id: 'arm-3', name: 'JSS 2 Diamond' }
];

const mockSubjects = [
    { id: 'sub-math', name: 'Mathematics' },
    { id: 'sub-eng', name: 'English' },
    { id: 'sub-sci', name: 'Basic Science' }
];

const mockStudents = [
    { id: 'stu-1', name: 'Alice', class_arm_id: 'arm-1' },
    { id: 'stu-2', name: 'Bob',   class_arm_id: 'arm-2' },
    { id: 'stu-3', name: 'Charlie', class_arm_id: 'arm-1' }
];

const mockLedger = [
    { id: 'led-1', amount: 50000, recorded_by: 'user-bursar' },
    { id: 'led-2', amount: 35000, recorded_by: 'user-clerk' }
];

it('filterScopedClassArms returns all arms for school owner or scope=all', () => {
    const result = filterScopedClassArms(mockClassArms, ownerOperator);
    assert.equal(result.length, 3, 'Owner sees all 3 class arms');
});

it('filterScopedClassArms filters strictly to assigned class arms for Form Teacher', () => {
    const result = filterScopedClassArms(mockClassArms, teacherOperator);
    assert.equal(result.length, 1, 'Teacher assigned to arm-1 only sees 1 arm');
    assert.equal(result[0].id, 'arm-1');
});

it('filterScopedSubjects filters to assigned subjects when scope=assigned_subjects_only', () => {
    const subjectTeacherOp = {
        role: 'teacher',
        permissions_matrix: {
            pages: { 'academics.gradebook': true },
            data_rules: { scope: 'assigned_subjects_only', actions: {} }
        },
        assigned_subjects: ['sub-math']
    };
    const result = filterScopedSubjects(mockSubjects, subjectTeacherOp);
    assert.equal(result.length, 1, 'Subject teacher sees only assigned subjects');
    assert.equal(result[0].id, 'sub-math');
});

it('filterScopedStudents filters students by assigned class arms', () => {
    const result = filterScopedStudents(mockStudents, teacherOperator);
    assert.equal(result.length, 2, 'Teacher with arm-1 sees Alice and Charlie');
    assert.deepEqual(result.map((s) => s.name), ['Alice', 'Charlie']);
});

it('filterScopedLedger filters to self-created entries for clerk with self_created_only', () => {
    const clerkOp = {
        id: 'user-clerk',
        role: 'teacher',
        permissions_matrix: {
            pages: { 'bursary.receipts': true },
            data_rules: { scope: 'self_created_only' }
        }
    };
    const result = filterScopedLedger(mockLedger, clerkOp);
    assert.equal(result.length, 1);
    assert.equal(result[0].id, 'led-2');
});

// -------------------------------------------------------------
// TEST SUITE 4: Onboarding Subdomain & Password Assessment
// -------------------------------------------------------------
console.log('\n--- TEST SUITE 4: Onboarding Subdomain & Password Assessment ---');

it('slugifySubdomain produces canonical lowercase kebab-case subdomains', () => {
    assert.equal(slugifySubdomain('St. Jude\'s High School'), 'st-jude-s-high-school');
    assert.equal(slugifySubdomain('  Green   Springs   Academy  '), 'green-springs-academy');
    assert.equal(slugifySubdomain('École Spéciale 2026'), 'ecole-speciale-2026');
    assert.equal(slugifySubdomain('--leading-and-trailing--'), 'leading-and-trailing');
    assert.equal(slugifySubdomain('A'.repeat(50)).length, 40, 'Caps length at 40 chars');
});

// Implementation of assessPasswordStrength from onboarding.js
function assessPasswordStrength(password) {
    if (!password) {
        return { score: 0, label: 'Enter password', bars: 0, statusClass: '' };
    }
    let score = 0;
    if (password.length >= 8) score++;
    if (password.length >= 12) score++;
    if (/[a-zA-Z]/.test(password) && /\d/.test(password)) score++;
    if (/[^a-zA-Z0-9]/.test(password) || (/[a-z]/.test(password) && /[A-Z]/.test(password))) score++;

    if (score <= 1) {
        return { score: 1, label: 'Weak (min 8 chars, mix letters/numbers)', bars: 1, statusClass: 'is-weak' };
    }
    if (score === 2) {
        return { score: 2, label: 'Fair (add numbers or uppercase)', bars: 2, statusClass: 'is-fair' };
    }
    if (score === 3) {
        return { score: 3, label: 'Good', bars: 3, statusClass: 'is-good' };
    }
    return { score: 4, label: 'Strong & Secure', bars: 4, statusClass: 'is-strong' };
}

it('assessPasswordStrength grades password entropy accurately', () => {
    assert.equal(assessPasswordStrength('').score, 0, 'Empty password has score 0');
    assert.equal(assessPasswordStrength('short').score, 1, 'Short password has score 1 (weak)');
    assert.equal(assessPasswordStrength('pass1234').score, 2, 'Medium password has score 2 (fair)');
    assert.equal(assessPasswordStrength('Password123').score, 3, 'Medium mixed password has score 3 (good)');
    assert.equal(assessPasswordStrength('StrongP@ssw0rd!2026').score, 4, 'Full complexity password has score 4 (strong)');
});

// -------------------------------------------------------------
// TEST SUITE 5: Mandatory Onboarding Gate Logic
// -------------------------------------------------------------
console.log('\n--- TEST SUITE 5: Mandatory Onboarding Gate Logic ---');

function checkMandatoryOnboardingRequired(tenant, armCount = 0, subjectCount = 0) {
    if (!tenant?.id) return false;
    if (tenant.onboarding_status?.completed === true) return false;
    if (armCount > 0 && subjectCount > 0) return false;
    return true;
}

it('checkMandatoryOnboardingRequired blocks unconfigured new school', () => {
    const newTenant = { id: 't-new', school_name: 'New School', onboarding_status: { completed: false } };
    assert.equal(checkMandatoryOnboardingRequired(newTenant, 0, 0), true, 'Must require onboarding for fresh school');
});

it('checkMandatoryOnboardingRequired permits school when onboarding_status.completed is true', () => {
    const completedTenant = { id: 't-ready', school_name: 'Ready School', onboarding_status: { completed: true } };
    assert.equal(checkMandatoryOnboardingRequired(completedTenant, 0, 0), false, 'Does not block completed school');
});

it('checkMandatoryOnboardingRequired is backward-compatible with legacy schools having arms and subjects', () => {
    const legacyTenant = { id: 't-legacy', school_name: 'Legacy School' };
    assert.equal(checkMandatoryOnboardingRequired(legacyTenant, 5, 12), false, 'Legacy school with classes and subjects auto-passes');
});

console.log('\n=======================================================================');
console.log(`  RESULTS: ${passedTests}/${totalTests} tests passed.`);
console.log('=======================================================================\n');

if (passedTests !== totalTests) {
    process.exit(1);
}
