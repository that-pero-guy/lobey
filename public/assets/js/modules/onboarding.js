import { WizardEngine } from '../ui/wizard-engine.js';
import {
    escapeHtml,
    slugifySubdomain,
    bindImeSafeSlugInput,
    setFieldError,
    clearFieldError,
    setButtonLoading
} from '../ui/components.js';
import { renderVerifyResultSkeleton } from '../ui/skeletons.js';
import { toast } from '../ui/notifications.js';
import {
    probePlatformSession,
    logoutRemoteSession,
    rememberRecentWorkspace,
    subscribeCrossTabSession,
    renderPresenceBadge,
    formatHeartbeatAgo
} from '../ui/presence.js';

function safeParseJson(value, fallback) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string') return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

/**
 * Assesses password complexity and returns score 0-4 + UX labels
 */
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

/**
 * ============================================================================
 * 1. Progressive 4-Step School Onboarding & Registration Wizard (/register)
 * ============================================================================
 */
export async function mountRegisterWizard({ mountEl, overviewData, navigateTo }) {
    const baseDomain = overviewData.base_domain || 'lobey.local';
    const curricula = (overviewData.curricula || []).map((c) => ({
        ...c,
        calendar: safeParseJson(c.calendar_structure, { type: 'terms', count: 3, labels: ['First Term', 'Second Term', 'Third Term'] }),
        levels: safeParseJson(c.level_hierarchy, { stages: [] }),
        assessments: safeParseJson(c.assessment_schema, { columns: [], total: 100 }),
        grading: safeParseJson(c.grading_scale, [])
    }));

    const defaultCurrId = curricula[0]?.id || 'curr-ng-nerdc-01';
    const plans = overviewData.plans || [];
    const urlParams = new URLSearchParams(window.location.search);
    const paramSub = slugifySubdomain(urlParams.get('subdomain') || '');
    const paramPlan = String(urlParams.get('plan') || '').trim().toLowerCase();
    const initialPlanSlug = plans.some((p) => p.slug === paramPlan) ? paramPlan : 'starter';

    let slugManuallyEdited = false;
    let lastCheckedSlug = '';
    let lastCheckResult = null;
    let checkDebounceTimer = null;

    async function checkSubdomainAvailability(slug) {
        if (!slug || slug.length < 2) {
            return { available: false, valid: false, reason: 'Use at least 2 lowercase letters, numbers, or hyphens.' };
        }
        if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
            return { available: false, valid: false, reason: 'Cannot start or end with a hyphen. Use lowercase letters, numbers, or hyphens.' };
        }
        try {
            const res = await fetch(`/api/v1/auth/check-subdomain?subdomain=${encodeURIComponent(slug)}`);
            if (!res.ok) {
                return { available: true, valid: true, reason: 'Format looks valid.' };
            }
            const data = await res.json();
            lastCheckedSlug = slug;
            lastCheckResult = data;
            return data;
        } catch {
            return { available: true, valid: true, reason: 'Offline format check passed (availability will be confirmed on submission).' };
        }
    }

    function renderCurriculumPreview(curr) {
        if (!curr) {
            return `<div class="surface-inset p-3 small text-subtle-ink">Select a curriculum preset above to preview its academic structure.</div>`;
        }
        const terms = curr.calendar?.labels || [];
        const cols = curr.assessments?.columns || [];
        const stages = curr.levels?.stages || [];
        const topGrades = (curr.grading || []).slice(0, 5);

        return `
            <div class="surface-inset p-3 p-md-4 mt-3">
                <div class="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom border-secondary border-opacity-10">
                    <div>
                        <div class="small fw-semibold text-white">Default Structure Preview</div>
                        <div class="text-subtle-ink" style="font-size:0.76rem;">${escapeHtml(curr.name)} \u2022 You can customize weights later</div>
                    </div>
                    <span class="font-mono-subtle text-muted-ink">${escapeHtml(curr.code)}</span>
                </div>

                <div class="row g-3 small">
                    <div class="col-md-6">
                        <div class="text-subtle-ink mb-1" style="font-size:0.74rem; text-transform:uppercase; letter-spacing:0.05em;">Academic Calendar (${terms.length} ${escapeHtml(curr.calendar?.type || 'terms')})</div>
                        <div class="d-flex flex-wrap gap-1">
                            ${terms.map((t) => `<span class="badge rounded-pill border border-secondary border-opacity-25 bg-transparent text-light fw-normal px-2 py-1">${escapeHtml(t)}</span>`).join('')}
                        </div>
                    </div>

                    <div class="col-md-6">
                        <div class="text-subtle-ink mb-1" style="font-size:0.74rem; text-transform:uppercase; letter-spacing:0.05em;">Assessment Weights (${curr.assessments?.total || 100}% total)</div>
                        <div class="d-flex flex-wrap gap-1">
                            ${cols.map((c) => `<span class="badge rounded-pill border border-secondary border-opacity-25 bg-transparent text-light fw-normal px-2 py-1">${escapeHtml(c.label)}: ${c.max}%</span>`).join('')}
                        </div>
                    </div>

                    ${stages.length > 0 ? `
                        <div class="col-12">
                            <div class="text-subtle-ink mb-1" style="font-size:0.74rem; text-transform:uppercase; letter-spacing:0.05em;">Class Stages</div>
                            <div class="text-muted-ink">
                                ${stages.map((s) => `<span class="text-white">${escapeHtml(s.stage)}</span> (${s.classes.length})`).join(' \u00b7 ')}
                            </div>
                        </div>
                    ` : ''}

                    ${topGrades.length > 0 ? `
                        <div class="col-12">
                            <div class="text-subtle-ink mb-1" style="font-size:0.74rem; text-transform:uppercase; letter-spacing:0.05em;">Grading Scale Sample</div>
                            <div class="d-flex flex-wrap gap-2 text-muted-ink" style="font-size:0.78rem;">
                                ${topGrades.map((g) => `<span><strong class="text-white">${escapeHtml(g.grade)}</strong> (${g.min}-${g.max}%)</span>`).join(' \u00b7 ')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    const wizard = new WizardEngine({
        container: mountEl,
        maxWidth: '760px',
        persistKey: 'lobey_register_wizard_v1',
        submitLabel: 'Provision Workspace',
        loadingLabel: 'Provisioning workspace...',
        initialState: {
            school_name: '',
            subdomain: paramSub,
            plan_slug: initialPlanSlug,
            curriculum_preset_id: defaultCurrId,
            owner_name: '',
            owner_email: '',
            owner_phone: '',
            owner_password: '',
            owner_password_confirm: '',
            owner_pin: '',
            agree_terms: true,
            verify_immediately: false
        },
        steps: [
            // ----------------------------------------------------------------
            // STEP 1 - Workspace Identity & Plan Tier Choice
            // ----------------------------------------------------------------
            {
                id: 'identity',
                label: 'Workspace Identity',
                title: 'Register your institution',
                subtitle: 'Choose a distinct institution name, dedicated web address, and select your school operating tier.',
                render: (state) => `
                    <div class="lobey-form-narrow mx-0" style="max-width: 600px;">
                        <div class="mb-3">
                            <label for="reg-school-name" class="lobey-label d-flex justify-content-between">
                                <span>Institution Name</span>
                                <span class="text-subtle-ink small">Required</span>
                            </label>
                            <input
                                id="reg-school-name"
                                name="school_name"
                                type="text"
                                required
                                minlength="3"
                                autocomplete="organization"
                                value="${escapeHtml(state.school_name)}"
                                placeholder="e.g. Westwood Park School"
                                class="form-control lobey-input"
                            />
                            <div class="lobey-field-hint">Official name printed on report cards, fee receipts, and portal logins.</div>
                        </div>

                        <div class="mb-3">
                            <label for="reg-subdomain" class="lobey-label d-flex justify-content-between">
                                <span>Dedicated Workspace Address</span>
                                <span class="text-subtle-ink small">Permanent Domain</span>
                            </label>
                            <div class="input-group">
                                <input
                                    id="reg-subdomain"
                                    name="subdomain"
                                    type="text"
                                    required
                                    autocomplete="off"
                                    autocapitalize="off"
                                    spellcheck="false"
                                    value="${escapeHtml(state.subdomain)}"
                                    placeholder="westwood"
                                    class="form-control lobey-input font-mono-subtle"
                                />
                                <span class="input-group-text lobey-input-addon font-mono-subtle">.${escapeHtml(baseDomain)}</span>
                            </div>
                            <div id="slug-availability-status" class="lobey-field-status text-subtle-ink" aria-live="polite"></div>
                        </div>

                        <div class="surface-inset p-3 mb-4 small">
                            <div class="d-flex justify-content-between align-items-center mb-1">
                                <span class="text-subtle-ink" style="font-size:0.72rem; text-transform:uppercase; letter-spacing:0.05em;">Live Web Address Preview</span>
                                <span class="status-dot online"></span>
                            </div>
                            <div class="font-mono-subtle text-white" id="slug-live-preview">
                                https://${escapeHtml(state.subdomain || 'your-school')}.${escapeHtml(baseDomain)}
                            </div>
                        </div>

                        <div class="mb-2">
                            <label class="lobey-label d-flex justify-content-between align-items-center mb-2">
                                <span>Select School Operating Tier</span>
                                <span class="text-subtle-ink small">Change anytime</span>
                            </label>
                            <div class="row g-2" role="radiogroup" aria-label="Subscription Tier">
                                <div class="col-md-4">
                                    <button type="button" class="lobey-plan-choice-card ${state.plan_slug === 'starter' ? 'selected' : ''}" data-plan-choice="starter" role="radio" aria-checked="${state.plan_slug === 'starter'}">
                                        <div>
                                            <div class="d-flex justify-content-between align-items-center mb-1">
                                                <span class="fw-semibold text-white small">Starter</span>
                                                <span class="badge bg-secondary bg-opacity-25 text-white" style="font-size:0.65rem;">Free Forever</span>
                                            </div>
                                            <div class="text-white fw-bold mb-2">0 <span class="text-subtle-ink font-mono-subtle small fw-normal">NGN</span></div>
                                            <ul class="list-unstyled text-muted-ink mb-0" style="font-size:0.74rem; line-height: 1.5;">
                                                <li>\u2713 Up to 200 Students</li>
                                                <li>\u2713 0ms Offline PWA</li>
                                                <li>\u2713 Continuous Assessment</li>
                                                <li>\u2713 Receipts &amp; Invoices</li>
                                            </ul>
                                        </div>
                                    </button>
                                </div>
                                <div class="col-md-4">
                                    <button type="button" class="lobey-plan-choice-card ${state.plan_slug === 'growth' ? 'selected' : ''}" data-plan-choice="growth" role="radio" aria-checked="${state.plan_slug === 'growth'}">
                                        <div>
                                            <div class="d-flex justify-content-between align-items-center mb-1">
                                                <span class="fw-semibold text-white small">Growth</span>
                                                <span class="badge bg-warning bg-opacity-25 text-warning border border-warning border-opacity-25" style="font-size:0.65rem;">Popular</span>
                                            </div>
                                            <div class="text-white fw-bold mb-2">45,000 <span class="text-subtle-ink font-mono-subtle small fw-normal">NGN/term</span></div>
                                            <ul class="list-unstyled text-muted-ink mb-0" style="font-size:0.74rem; line-height: 1.5;">
                                                <li>\u2713 Up to 1,500 Students</li>
                                                <li>\u2713 Paystack Parent Checkout</li>
                                                <li>\u2713 CBT Exam Studio</li>
                                                <li>\u2713 Multi-Staff RBAC</li>
                                            </ul>
                                        </div>
                                    </button>
                                </div>
                                <div class="col-md-4">
                                    <button type="button" class="lobey-plan-choice-card ${state.plan_slug === 'enterprise' ? 'selected' : ''}" data-plan-choice="enterprise" role="radio" aria-checked="${state.plan_slug === 'enterprise'}">
                                        <div>
                                            <div class="d-flex justify-content-between align-items-center mb-1">
                                                <span class="fw-semibold text-white small">Enterprise</span>
                                                <span class="badge bg-info bg-opacity-25 text-info" style="font-size:0.65rem;">Unlimited</span>
                                            </div>
                                            <div class="text-white fw-bold mb-2">Custom <span class="text-subtle-ink font-mono-subtle small fw-normal">Tier</span></div>
                                            <ul class="list-unstyled text-muted-ink mb-0" style="font-size:0.74rem; line-height: 1.5;">
                                                <li>\u2713 Unlimited Students</li>
                                                <li>\u2713 Multi-Campus Mesh</li>
                                                <li>\u2713 Custom Domain</li>
                                                <li>\u2713 Priority 24/7 SLA</li>
                                            </ul>
                                        </div>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                `,
                afterMount: (bodyEl, state) => {
                    const nameInput = bodyEl.querySelector('#reg-school-name');
                    const slugInput = bodyEl.querySelector('#reg-subdomain');
                    const previewEl = bodyEl.querySelector('#slug-live-preview');
                    const statusEl = bodyEl.querySelector('#slug-availability-status');

                    bodyEl.querySelectorAll('[data-plan-choice]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const pSlug = btn.dataset.planChoice;
                            state.plan_slug = pSlug;
                            bodyEl.querySelectorAll('[data-plan-choice]').forEach((b) => {
                                const isSel = b.dataset.planChoice === pSlug;
                                b.classList.toggle('selected', isSel);
                                b.setAttribute('aria-checked', String(isSel));
                            });
                        });
                    });

                    if (state.subdomain) slugManuallyEdited = true;

                    const updatePreviewAndCheck = (slug) => {
                        if (previewEl) {
                            previewEl.textContent = `https://${slug || 'your-school'}.${baseDomain}`;
                        }
                        if (!statusEl) return;
                        clearTimeout(checkDebounceTimer);

                        if (!slug) {
                            statusEl.className = 'lobey-field-status text-subtle-ink';
                            statusEl.textContent = 'Lowercase letters, numbers, and hyphens only.';
                            return;
                        }

                        statusEl.className = 'lobey-field-status is-checking';
                        statusEl.innerHTML = `<span class="spinner-border spinner-border-sm me-1" style="width:13px;height:13px;border-width:2px;" aria-hidden="true"></span><span>Checking availability...</span>`;

                        checkDebounceTimer = setTimeout(async () => {
                            const res = await checkSubdomainAvailability(slug);
                            if (slugInput.value !== slug) return;
                            if (res.available && res.valid) {
                                statusEl.className = 'lobey-field-status is-available';
                                statusEl.innerHTML = `<i class="fa-solid fa-check" aria-hidden="true"></i> ${escapeHtml(res.reason)}`;
                                clearFieldError(slugInput);
                            } else {
                                statusEl.className = 'lobey-field-status is-unavailable';
                                statusEl.innerHTML = `<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${escapeHtml(res.reason)}`;
                            }
                        }, 280);
                    };

                    // IME-safe slug sanitization
                    bindImeSafeSlugInput(slugInput, (cleaned) => {
                        slugManuallyEdited = cleaned.length > 0;
                        clearFieldError(slugInput);
                        updatePreviewAndCheck(cleaned);
                    });

                    // Auto-suggest slug from institution name (IME-safe)
                    let nameComposing = false;
                    const syncSuggestedSlug = () => {
                        clearFieldError(nameInput);
                        if (!slugManuallyEdited) {
                            const suggested = slugifySubdomain(nameInput.value);
                            slugInput.value = suggested;
                            updatePreviewAndCheck(suggested);
                        }
                    };
                    nameInput?.addEventListener('compositionstart', () => { nameComposing = true; });
                    nameInput?.addEventListener('compositionend', () => { nameComposing = false; syncSuggestedSlug(); });
                    nameInput?.addEventListener('input', () => { if (!nameComposing) syncSuggestedSlug(); });

                    if (state.subdomain) {
                        updatePreviewAndCheck(state.subdomain);
                    } else if (statusEl) {
                        statusEl.textContent = 'Lowercase letters, numbers, and hyphens only.';
                    }
                },
                collect: (bodyEl) => ({
                    school_name: bodyEl.querySelector('#reg-school-name')?.value.trim() || '',
                    subdomain: slugifySubdomain(bodyEl.querySelector('#reg-subdomain')?.value || ''),
                    plan_slug: bodyEl.querySelector('[data-plan-choice].selected')?.dataset.planChoice || 'starter'
                }),
                validate: async (state, bodyEl) => {
                    const nameInput = bodyEl.querySelector('#reg-school-name');
                    const slugInput = bodyEl.querySelector('#reg-subdomain');
                    let valid = true;

                    if (!state.school_name || state.school_name.length < 3) {
                        setFieldError(nameInput, 'Enter an institution name of at least 3 characters.');
                        valid = false;
                    }

                    const check = (lastCheckedSlug === state.subdomain && lastCheckResult)
                        ? lastCheckResult
                        : await checkSubdomainAvailability(state.subdomain);

                    if (!check.valid || !check.available) {
                        setFieldError(slugInput, check.reason || 'Choose an available workspace address.');
                        valid = false;
                    }
                    return valid;
                }
            },

            // ----------------------------------------------------------------
            // STEP 2 - Domain Configuration (Curriculum & Academic Structure)
            // ----------------------------------------------------------------
            {
                id: 'domain',
                label: 'Domain Setup',
                title: 'Select your academic framework',
                subtitle: 'Choose the regional curriculum preset that best matches your school. Default terms, class levels, and assessment weights will be pre-configured.',
                render: (state) => {
                    const selected = curricula.find((c) => c.id === state.curriculum_preset_id) || curricula[0];
                    return `
                        <div class="row g-2" role="radiogroup" aria-label="Curriculum Preset">
                            ${curricula.map((c) => {
                                const isSel = c.id === (selected?.id);
                                return `
                                    <div class="col-md-6">
                                        <button type="button" class="lobey-option-card h-100 ${isSel ? 'selected' : ''}" data-curr-option="${escapeHtml(c.id)}" role="radio" aria-checked="${isSel}">
                                            <div class="d-flex align-items-start gap-2">
                                                <span class="lobey-option-radio" aria-hidden="true"></span>
                                                <div class="min-w-0">
                                                    <div class="fw-semibold text-white small mb-1">${escapeHtml(c.name)}</div>
                                                    <div class="text-subtle-ink" style="font-size:0.76rem;">${escapeHtml(c.region)}</div>
                                                </div>
                                            </div>
                                        </button>
                                    </div>
                                `;
                            }).join('')}
                        </div>

                        <div id="curr-preview-slot">
                            ${renderCurriculumPreview(selected)}
                        </div>
                    `;
                },
                afterMount: (bodyEl, state, api) => {
                    const previewSlot = bodyEl.querySelector('#curr-preview-slot');
                    bodyEl.querySelectorAll('[data-curr-option]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const id = btn.dataset.currOption;
                            api.setState({ curriculum_preset_id: id });
                            bodyEl.querySelectorAll('[data-curr-option]').forEach((b) => {
                                const active = b.dataset.currOption === id;
                                b.classList.toggle('selected', active);
                                b.setAttribute('aria-checked', String(active));
                            });
                            const curr = curricula.find((c) => c.id === id);
                            if (previewSlot) previewSlot.innerHTML = renderCurriculumPreview(curr);
                        });
                    });
                },
                validate: (state) => {
                    if (!state.curriculum_preset_id) return 'Please choose a curriculum framework to continue.';
                    return true;
                }
            },

            // ----------------------------------------------------------------
            // STEP 3 - Administrator & Offline Security Setup
            // ----------------------------------------------------------------
            {
                id: 'admin',
                label: 'Admin & PIN',
                title: 'Administrator & security credentials',
                subtitle: 'Configure your primary administrator credentials and a numeric offline PIN for instant terminal switching.',
                render: (state) => `
                    <div class="lobey-form-narrow mx-0" style="max-width: 560px;">
                        <div class="mb-3">
                            <label for="reg-owner-name" class="lobey-label">Administrator Full Name</label>
                            <div class="input-group">
                                <span class="input-group-text lobey-input-addon"><i class="fa-solid fa-user" aria-hidden="true"></i></span>
                                <input id="reg-owner-name" name="owner_name" type="text" required autocomplete="name"
                                    value="${escapeHtml(state.owner_name)}" placeholder="e.g. Dr. Grace Danjuma"
                                    class="form-control lobey-input" />
                            </div>
                        </div>

                        <div class="row g-2 mb-3">
                            <div class="col-md-7">
                                <label for="reg-owner-email" class="lobey-label">Administrator Work Email</label>
                                <div class="input-group">
                                    <span class="input-group-text lobey-input-addon"><i class="fa-solid fa-envelope" aria-hidden="true"></i></span>
                                    <input id="reg-owner-email" name="owner_email" type="email" required autocomplete="email"
                                        value="${escapeHtml(state.owner_email)}" placeholder="principal@school.edu.ng"
                                        class="form-control lobey-input" />
                                </div>
                                <div class="lobey-field-hint">Used for sign-in and password resets.</div>
                            </div>
                            <div class="col-md-5">
                                <label for="reg-owner-phone" class="lobey-label">Phone / WhatsApp</label>
                                <div class="input-group">
                                    <span class="input-group-text lobey-input-addon"><i class="fa-solid fa-phone" aria-hidden="true"></i></span>
                                    <input id="reg-owner-phone" name="owner_phone" type="tel" autocomplete="tel"
                                        value="${escapeHtml(state.owner_phone || '')}" placeholder="08012345678"
                                        class="form-control lobey-input font-mono-subtle" />
                                </div>
                                <div class="lobey-field-hint">Urgent workspace alerts.</div>
                            </div>
                        </div>

                        <div class="row g-2 mb-3">
                            <div class="col-md-6">
                                <label for="reg-owner-password" class="lobey-label">Account Password</label>
                                <div class="input-group">
                                    <input id="reg-owner-password" name="owner_password" type="password" required minlength="8" autocomplete="new-password"
                                        value="${escapeHtml(state.owner_password)}" placeholder="At least 8 chars"
                                        class="form-control lobey-input" />
                                    <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#reg-owner-password" aria-label="Toggle password visibility">
                                        <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                    </button>
                                </div>
                                <!-- Password Strength Meter -->
                                <div class="lobey-password-meter" id="password-meter-wrap">
                                    <div class="lobey-password-meter-bars">
                                        <div class="lobey-password-meter-seg" id="meter-seg-1"></div>
                                        <div class="lobey-password-meter-seg" id="meter-seg-2"></div>
                                        <div class="lobey-password-meter-seg" id="meter-seg-3"></div>
                                        <div class="lobey-password-meter-seg" id="meter-seg-4"></div>
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center" style="font-size:0.72rem;">
                                        <span class="text-subtle-ink">Strength:</span>
                                        <span id="password-strength-label" class="fw-semibold text-muted-ink">Enter password</span>
                                    </div>
                                </div>
                            </div>

                            <div class="col-md-6">
                                <label for="reg-owner-password-confirm" class="lobey-label">Confirm Password</label>
                                <div class="input-group">
                                    <input id="reg-owner-password-confirm" name="owner_password_confirm" type="password" required minlength="8" autocomplete="new-password"
                                        value="${escapeHtml(state.owner_password_confirm || '')}" placeholder="Re-enter password"
                                        class="form-control lobey-input" />
                                    <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#reg-owner-password-confirm" aria-label="Toggle confirm password visibility">
                                        <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                    </button>
                                </div>
                                <div id="password-match-status" class="small mt-1" style="font-size:0.72rem; min-height: 1.1rem;"></div>
                            </div>
                        </div>

                        <div class="mb-4">
                            <label for="reg-owner-pin" class="lobey-label d-flex justify-content-between align-items-center">
                                <span>Offline Terminal Switcher PIN (4-6 digits)</span>
                                <span class="badge bg-primary bg-opacity-10 text-primary" style="font-size:0.65rem;">0ms Switch</span>
                            </label>
                            <div class="input-group" style="max-width: 260px;">
                                <input id="reg-owner-pin" name="owner_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"
                                    value="${escapeHtml(state.owner_pin)}" placeholder="\u2022\u2022\u2022\u2022"
                                    class="form-control lobey-input font-mono-subtle text-center" style="letter-spacing: 0.35em;" />
                                <button type="button" class="btn btn-ghost-minimal px-3" data-toggle-secret="#reg-owner-pin" aria-label="Show PIN">
                                    <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                </button>
                            </div>
                            <div class="lobey-field-hint">Your quick authorization PIN to switch operator profiles on shared staff room computers while offline.</div>
                        </div>

                        <div class="surface-inset p-3 mb-2">
                            <div class="form-check mb-2">
                                <input class="form-check-input" type="checkbox" id="reg-agree-terms" name="agree_terms" ${state.agree_terms ? 'checked' : ''} required>
                                <label class="form-check-label small text-muted-ink" for="reg-agree-terms">
                                    I agree to the <a href="/terms" target="_blank" class="text-white text-decoration-underline">Terms of Service</a> and <a href="/privacy" target="_blank" class="text-white text-decoration-underline">Student Data Protection Policy</a>.
                                </label>
                            </div>
                            <div class="form-check mb-0">
                                <input class="form-check-input" type="checkbox" id="reg-verify-now" name="verify_immediately" ${state.verify_immediately ? 'checked' : ''}>
                                <label class="form-check-label small text-muted-ink" for="reg-verify-now">
                                    Activate workspace immediately <span class="text-subtle-ink">(Fast-track for instant access &amp; local testing)</span>
                                </label>
                            </div>
                        </div>
                    </div>
                `,
                afterMount: (bodyEl, state) => {
                    const pinInput = bodyEl.querySelector('#reg-owner-pin');
                    const passInput = bodyEl.querySelector('#reg-owner-password');
                    const confirmInput = bodyEl.querySelector('#reg-owner-password-confirm');
                    const strengthLabel = bodyEl.querySelector('#password-strength-label');
                    const matchStatus = bodyEl.querySelector('#password-match-status');
                    const seg1 = bodyEl.querySelector('#meter-seg-1');
                    const seg2 = bodyEl.querySelector('#meter-seg-2');
                    const seg3 = bodyEl.querySelector('#meter-seg-3');
                    const seg4 = bodyEl.querySelector('#meter-seg-4');
                    const segs = [seg1, seg2, seg3, seg4];

                    const updateStrengthMeter = () => {
                        const val = passInput?.value || '';
                        const res = assessPasswordStrength(val);
                        if (strengthLabel) {
                            strengthLabel.textContent = res.label;
                            strengthLabel.className = `fw-semibold ${res.score >= 3 ? 'text-success' : (res.score === 2 ? 'text-warning' : 'text-danger')}`;
                        }
                        segs.forEach((seg, idx) => {
                            if (!seg) return;
                            seg.className = 'lobey-password-meter-seg';
                            if (idx < res.bars) {
                                seg.classList.add(res.statusClass);
                            }
                        });
                    };

                    const updatePasswordMatch = () => {
                        const pass = passInput?.value || '';
                        const conf = confirmInput?.value || '';
                        if (!matchStatus) return;
                        if (!conf) {
                            matchStatus.innerHTML = '';
                            return;
                        }
                        if (pass === conf) {
                            matchStatus.innerHTML = `<span class="text-success"><i class="fa-solid fa-check me-1"></i>Passwords match</span>`;
                            clearFieldError(confirmInput);
                        } else {
                            matchStatus.innerHTML = `<span class="text-warning"><i class="fa-solid fa-xmark me-1"></i>Passwords do not match</span>`;
                        }
                    };

                    passInput?.addEventListener('input', () => {
                        updateStrengthMeter();
                        updatePasswordMatch();
                        clearFieldError(passInput);
                    });

                    confirmInput?.addEventListener('input', () => {
                        updatePasswordMatch();
                        clearFieldError(confirmInput);
                    });

                    pinInput?.addEventListener('input', () => {
                        pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
                        clearFieldError(pinInput);
                    });

                    bodyEl.querySelectorAll('input').forEach((inp) => {
                        inp.addEventListener('input', () => clearFieldError(inp));
                    });

                    if (passInput?.value) updateStrengthMeter();
                    if (confirmInput?.value) updatePasswordMatch();
                },
                collect: (bodyEl) => ({
                    owner_name: bodyEl.querySelector('#reg-owner-name')?.value.trim() || '',
                    owner_email: bodyEl.querySelector('#reg-owner-email')?.value.trim() || '',
                    owner_phone: bodyEl.querySelector('#reg-owner-phone')?.value.trim() || '',
                    owner_password: bodyEl.querySelector('#reg-owner-password')?.value || '',
                    owner_password_confirm: bodyEl.querySelector('#reg-owner-password-confirm')?.value || '',
                    owner_pin: (bodyEl.querySelector('#reg-owner-pin')?.value || '').replace(/\D/g, '').slice(0, 6),
                    agree_terms: Boolean(bodyEl.querySelector('#reg-agree-terms')?.checked),
                    verify_immediately: Boolean(bodyEl.querySelector('#reg-verify-now')?.checked)
                }),
                validate: (state, bodyEl) => {
                    let ok = true;
                    if (!state.owner_name || state.owner_name.length < 2) {
                        setFieldError(bodyEl.querySelector('#reg-owner-name'), 'Enter the administrator\'s full name.');
                        ok = false;
                    }
                    if (!state.owner_email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.owner_email)) {
                        setFieldError(bodyEl.querySelector('#reg-owner-email'), 'Enter a valid email address.');
                        ok = false;
                    }
                    if (!state.owner_password || state.owner_password.length < 8) {
                        setFieldError(bodyEl.querySelector('#reg-owner-password'), 'Password must be at least 8 characters.');
                        ok = false;
                    }
                    if (state.owner_password !== state.owner_password_confirm) {
                        setFieldError(bodyEl.querySelector('#reg-owner-password-confirm'), 'Passwords do not match. Please re-enter.');
                        ok = false;
                    }
                    if (!/^\d{4,6}$/.test(state.owner_pin)) {
                        setFieldError(bodyEl.querySelector('#reg-owner-pin'), 'Enter a 4 to 6 digit numeric PIN.');
                        ok = false;
                    }
                    if (!state.agree_terms) {
                        setFieldError(bodyEl.querySelector('#reg-agree-terms'), 'You must agree to the Terms of Service to proceed.');
                        ok = false;
                    }
                    return ok;
                }
            },

            // ----------------------------------------------------------------
            // STEP 4 - Review & Commit Summary (before Verification Gate Handoff)
            // ----------------------------------------------------------------
            {
                id: 'review',
                label: 'Review & Verify',
                title: 'Review your workspace details',
                subtitle: 'Confirm every detail below before provisioning your dedicated school workspace.',
                nextLabel: 'Provision Workspace',
                render: (state, api) => {
                    const curr = curricula.find((c) => c.id === state.curriculum_preset_id);
                    const chosenPlan = plans.find((p) => p.slug === (state.plan_slug || initialPlanSlug)) || { name: state.plan_slug || 'Starter' };
                    return `
                        ${!navigator.onLine ? `
                            <div class="lobey-banner lobey-banner--warning mb-3">
                                <i class="fa-solid fa-wifi me-2"></i>
                                <span>You are currently offline. An active internet connection is required to complete cloud workspace provisioning.</span>
                            </div>
                        ` : ''}
                        ${api.renderReviewSummary([
                            {
                                title: 'Workspace Identity & Plan',
                                editStepIndex: 0,
                                rows: [
                                    { label: 'Institution', value: state.school_name },
                                    { label: 'Portal Address', value: `${state.subdomain}.${baseDomain}`, mono: true },
                                    { label: 'Operating Tier', value: `${chosenPlan.name || 'Starter'} Tier` }
                                ]
                            },
                            {
                                title: 'Academic Framework',
                                editStepIndex: 1,
                                rows: [
                                    { label: 'Curriculum', value: curr ? curr.name : state.curriculum_preset_id },
                                    { label: 'Calendar', value: curr?.calendar?.labels?.join(' \u00b7 ') || 'Standard Terms' },
                                    { label: 'Assessment Split', value: curr?.assessments?.columns?.map((c) => `${c.label} (${c.max}%)`).join(' \u00b7 ') || '100%' }
                                ]
                            },
                            {
                                title: 'Primary Administrator',
                                editStepIndex: 2,
                                rows: [
                                    { label: 'Full Name', value: state.owner_name },
                                    { label: 'Email', value: state.owner_email },
                                    ...(state.owner_phone ? [{ label: 'Phone', value: state.owner_phone }] : []),
                                    { label: 'Offline Terminal PIN', value: `${'\u2022'.repeat(state.owner_pin.length)} (${state.owner_pin.length} digits configured)` },
                                    { label: 'Activation Mode', value: state.verify_immediately ? 'Immediate Activation (Verified)' : 'Standard Superadmin Review' }
                                ]
                            }
                        ])}
                    `;
                }
            }
        ],
        onComplete: async (state, api) => {
            if (!navigator.onLine) {
                throw new Error('An internet connection is required to register a new school workspace.');
            }

            const res = await fetch('/api/v1/superadmin/provision', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(state)
            });

            const result = await res.json();
            if (!res.ok) {
                throw new Error(result.error || 'Could not complete registration. Please check your details.');
            }

            // Clear sensitive draft from IndexedDB
            await api.clearPersisted();

            const isVerified = result.status === 'verified';
            toast.success(
                isVerified ? 'Workspace verified & ready' : 'Registration submitted',
                isVerified
                    ? `${state.school_name} is now live at ${state.subdomain}.${baseDomain}.`
                    : `${state.school_name} is queued for Superadmin verification.`
            );

            // Render clean, professional completion card
            api.renderCustomView(`
                <div class="surface-card p-4 p-md-5 text-center" style="max-width: 540px; margin-inline: auto;">
                    <div class="d-inline-flex align-items-center gap-2 px-3 py-1 rounded-pill mb-3 small border ${isVerified ? 'border-success border-opacity-50 text-success' : 'border-warning border-opacity-50 text-warning'}">
                        <span class="status-dot ${isVerified ? 'online' : 'offline'}"></span>
                        <span>${isVerified ? 'Workspace Active' : 'Pending Verification'}</span>
                    </div>

                    <h1 class="h3 fw-semibold text-white mb-2">
                        ${isVerified ? 'Workspace provisioned successfully' : 'Registration submitted'}
                    </h1>

                    <p class="text-muted-ink small mb-4">
                        <strong class="text-white">${escapeHtml(state.school_name)}</strong> is registered at
                        <span class="font-mono-subtle text-white">${escapeHtml(state.subdomain)}.${escapeHtml(baseDomain)}</span>.
                    </p>

                    <div class="surface-inset p-3 text-start small mb-4">
                        <div class="d-flex justify-content-between py-1 border-bottom border-secondary border-opacity-10">
                            <span class="text-subtle-ink">Workspace URL</span>
                            <span class="font-mono-subtle text-white">https://${escapeHtml(state.subdomain)}.${escapeHtml(baseDomain)}</span>
                        </div>
                        <div class="d-flex justify-content-between py-1 border-bottom border-secondary border-opacity-10">
                            <span class="text-subtle-ink">Administrator</span>
                            <span class="text-white">${escapeHtml(state.owner_email)}</span>
                        </div>
                        <div class="d-flex justify-content-between py-1 border-bottom border-secondary border-opacity-10">
                            <span class="text-subtle-ink">Reference ID</span>
                            <span class="font-mono-subtle text-white">${escapeHtml(result.reference || 'REG-NEW')}</span>
                        </div>
                        <div class="d-flex justify-content-between py-1">
                            <span class="text-subtle-ink">Plan</span>
                            <span class="text-capitalize text-white">${escapeHtml(state.plan_slug || 'starter')}</span>
                        </div>
                    </div>

                    <div class="d-flex flex-column flex-sm-row justify-content-center gap-2 mb-3">
                        ${isVerified ? `
                            <a href="${escapeHtml(result.login_url || `http://${state.subdomain}.${baseDomain}/login`)}" class="btn btn-primary-minimal py-2 px-4 flex-grow-1" id="launch-workspace-cta">
                                <span>Sign In to Workspace &rarr;</span>
                            </a>
                        ` : `
                            <a href="/verify?subdomain=${encodeURIComponent(state.subdomain)}" data-spa-link class="btn btn-primary-minimal py-2 px-4 flex-grow-1">
                                <span>Track Verification Status &rarr;</span>
                            </a>
                        `}
                        <button type="button" class="btn btn-ghost-minimal py-2 px-3" id="copy-workspace-link-btn" title="Copy portal link">
                            <i class="fa-regular fa-copy me-1" aria-hidden="true"></i>
                            <span>Copy URL</span>
                        </button>
                    </div>

                    <div>
                        <a href="/" data-spa-link class="small text-subtle-ink text-decoration-none">&larr; Return to Home</a>
                    </div>
                </div>
            `, (container) => {
                // Copy Link Handler
                container.querySelector('#copy-workspace-link-btn')?.addEventListener('click', (e) => {
                    const url = `https://${state.subdomain}.${baseDomain}`;
                    navigator.clipboard?.writeText(url).then(() => {
                        toast.success('Link Copied', `${url} copied to clipboard.`);
                        e.currentTarget.innerHTML = `<i class="fa-solid fa-check me-1 text-success"></i><span>Copied!</span>`;
                    }).catch(() => {
                        toast.info('Workspace URL', url);
                    });
                });

                container.querySelectorAll('[data-spa-link]').forEach((a) => {
                    a.addEventListener('click', (e) => {
                        e.preventDefault();
                        const href = a.getAttribute('href');
                        if (href && typeof navigateTo === 'function') {
                            navigateTo(href);
                        } else if (href) {
                            window.history.pushState({}, '', href);
                            window.dispatchEvent(new PopStateEvent('popstate'));
                        }
                    });
                });
            });
        }
    });

    await wizard.init();
}

/**
 * ============================================================================
 * 2. Dedicated Verification Status & Handoff Page (/verify)
 * ============================================================================
 */
export async function mountVerifyStatusPage({ mountEl, baseDomain, navigateTo }) {
    const params = new URLSearchParams(window.location.search);
    const initialSlug = slugifySubdomain(params.get('subdomain') || '');

    mountEl.innerHTML = `
        <div class="lobey-form-narrow">
            <div class="surface-card p-4 p-md-5">
                <h1 class="font-editorial h2 text-white mb-2">Workspace verification status</h1>
                <p class="text-muted-ink small mb-4">Check whether your institution's workspace has been approved and is ready to launch.</p>

                <form id="verify-lookup-form" class="mb-4" novalidate>
                    <label for="verify-sub-input" class="lobey-label">Workspace Address</label>
                    <div class="input-group">
                        <input id="verify-sub-input" name="subdomain" value="${escapeHtml(initialSlug)}" placeholder="westwood"
                            class="form-control lobey-input font-mono-subtle" autocomplete="off" />
                        <span class="input-group-text lobey-input-addon font-mono-subtle">.${escapeHtml(baseDomain)}</span>
                    </div>
                    <button type="submit" id="verify-check-btn" class="btn btn-primary-minimal w-100 py-2 mt-3">
                        Check Status
                    </button>
                </form>

                <div id="verify-status-result"></div>
            </div>
        </div>
    `;

    const inputEl = mountEl.querySelector('#verify-sub-input');
    const formEl = mountEl.querySelector('#verify-lookup-form');
    const btnEl = mountEl.querySelector('#verify-check-btn');
    const resultEl = mountEl.querySelector('#verify-status-result');

    bindImeSafeSlugInput(inputEl, () => clearFieldError(inputEl));

    async function lookupStatus(slug) {
        if (!slug) {
            setFieldError(inputEl, 'Enter your workspace subdomain.');
            return;
        }
        setButtonLoading(btnEl, true, 'Checking status...');
        resultEl.innerHTML = renderVerifyResultSkeleton();

        try {
            const res = await fetch('/api/v1/auth/lookup-tenant', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subdomain: slug })
            });
            const data = await res.json();

            if (!res.ok) {
                resultEl.innerHTML = `
                    <div class="lobey-banner lobey-banner--danger mb-0">
                        <div>
                            <div class="fw-semibold text-white mb-1">Workspace not found</div>
                            <div class="small text-muted-ink">${escapeHtml(data.error || 'No school matches that workspace address.')}</div>
                        </div>
                    </div>
                `;
                return;
            }

            const isVerified = data.verification_status === 'verified';
            const isSuspended = data.verification_status === 'suspended';
            const pillClass = isVerified
                ? 'border-success border-opacity-50 text-success'
                : (isSuspended ? 'border-danger border-opacity-50 text-danger' : 'border-warning border-opacity-50 text-warning');
            const statusText = isVerified ? 'Verified & Active' : (isSuspended ? 'Suspended' : 'Pending Review');

            // Update URL cleanly without reload
            window.history.replaceState({}, '', `/verify?subdomain=${encodeURIComponent(data.subdomain)}`);

            resultEl.innerHTML = `
                <div class="surface-inset p-4">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                        <div>
                            <div class="fw-semibold text-white">${escapeHtml(data.school_name)}</div>
                            <div class="font-mono-subtle text-muted-ink">${escapeHtml(data.subdomain)}.${escapeHtml(baseDomain)}</div>
                        </div>
                        <span class="badge rounded-pill border ${pillClass} bg-transparent fw-normal px-2 py-1">${statusText}</span>
                    </div>

                    <div class="small text-muted-ink mb-3">
                        Curriculum: <span class="text-white">${escapeHtml(data.curriculum_name || data.curriculum_code)}</span>
                    </div>

                    ${isVerified ? `
                        <a href="${escapeHtml(data.workspace_url)}" class="btn btn-primary-minimal w-100 py-2">
                            Launch Workspace Sign In <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                        </a>
                    ` : `
                        <p class="small text-subtle-ink mb-3">
                            ${isSuspended
                                ? 'This workspace has been suspended. Please contact platform support.'
                                : 'Your registration is in the Superadmin review queue. Check back shortly or refresh once approved.'}
                        </p>
                        <div class="d-flex gap-2">
                            <button type="button" id="verify-refresh-btn" class="btn btn-ghost-minimal btn-sm flex-grow-1 py-2">
                                <i class="fa-solid fa-rotate me-1" aria-hidden="true"></i>Refresh Status
                            </button>
                            <a href="/admin" data-spa-link class="btn btn-ghost-minimal btn-sm px-3 py-2">Queue</a>
                        </div>
                    `}
                </div>
            `;

            resultEl.querySelector('#verify-refresh-btn')?.addEventListener('click', () => lookupStatus(slug));
            resultEl.querySelectorAll('[data-spa-link]').forEach((a) => {
                a.addEventListener('click', (e) => {
                    e.preventDefault();
                    navigateTo(a.getAttribute('href'));
                });
            });
        } catch {
            resultEl.innerHTML = `
                <div class="lobey-banner lobey-banner--warning mb-0">
                    <div class="small text-muted-ink">Unable to reach server. Check your internet connection and try again.</div>
                </div>
            `;
        } finally {
            setButtonLoading(btnEl, false);
        }
    }

    formEl?.addEventListener('submit', (e) => {
        e.preventDefault();
        lookupStatus(slugifySubdomain(inputEl.value));
    });

    if (initialSlug) {
        lookupStatus(initialSlug);
    }
}

/**
 * ============================================================================
 * 3. Dedicated Smart Main-Domain Login / Workspace Finder (/login)
 * Detects active Office Superadmin sessions, tracks heartbeat status,
 * and remembers recently accessed school workspaces for 1-click resume.
 * ============================================================================
 */
export async function mountPlatformLoginPage({ mountEl, baseDomain, navigateTo }) {
    let hbTicker = null;
    let unsubCrossTab = null;

    async function renderSmartPlatformLogin() {
        if (hbTicker) {
            clearInterval(hbTicker);
            hbTicker = null;
        }

        const probe = await probePlatformSession();
        const activeAdmin = probe.authenticated && probe.scope === 'platform_superadmin' ? probe.admin : null;
        const adminSession = probe.session || null;
        const recentWorkspaces = probe.recentWorkspaces || [];

        mountEl.innerHTML = `
            <div class="lobey-form-narrow">
                ${activeAdmin ? `
                    <div class="surface-card p-4 mb-3">
                        <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                            ${renderPresenceBadge(adminSession?.active_status || 'online')}
                            <span class="small text-subtle-ink font-mono-subtle">
                                Heartbeat <span id="plat-hb-ago">${escapeHtml(formatHeartbeatAgo(adminSession?.last_heartbeat_at || Date.now()))}</span>
                            </span>
                        </div>
                        <div class="d-flex align-items-center gap-3 mb-3 min-w-0">
                            <div class="lobey-brand-monogram flex-shrink-0" style="width:40px;height:40px;font-size:0.95rem;">
                                ${escapeHtml((activeAdmin.full_name || 'SA').split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join(''))}
                            </div>
                            <div class="min-w-0 flex-grow-1">
                                <div class="small fw-semibold text-white text-truncate">${escapeHtml(activeAdmin.full_name || 'Office Superadmin')}</div>
                                <div class="text-subtle-ink text-truncate" style="font-size:0.74rem;">${escapeHtml(activeAdmin.email || '')} \u00b7 Active Office Session</div>
                            </div>
                        </div>
                        <div class="d-flex flex-wrap gap-2">
                            <a href="/admin" data-spa-link class="btn btn-primary-minimal btn-sm flex-grow-1 py-2">
                                Open Command Center <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                            </a>
                            <button type="button" id="plat-office-signout-btn" class="btn btn-danger-minimal btn-sm px-3 py-2">
                                Sign Out
                            </button>
                        </div>
                    </div>
                ` : ''}

                <div class="surface-card p-4 p-md-5">
                    <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                        <span class="lobey-presence-pill ${activeAdmin ? 'is-online' : 'is-offline'}">
                            <span class="lobey-presence-dot ${activeAdmin ? 'is-online' : 'is-offline'}" aria-hidden="true"></span>
                            <span>${activeAdmin ? 'Office session active' : 'Find your school workspace'}</span>
                        </span>
                    </div>

                    <h1 class="font-editorial h2 text-white mb-2">Sign in to Lobey</h1>
                    <p class="text-muted-ink small mb-4">Enter your school's workspace address to continue to your institution's sign-in portal.</p>

                    ${recentWorkspaces.length > 0 ? `
                        <div class="mb-4">
                            <div class="lobey-label mb-2">Recent School Workspaces</div>
                            <div class="d-flex flex-wrap gap-2">
                                ${recentWorkspaces.map((w) => {
                                    const targetUrl = w.workspace_url || `${window.location.protocol}//${encodeURIComponent(w.subdomain)}.${baseDomain}/login`;
                                    return `
                                        <a href="${escapeHtml(targetUrl)}" class="btn btn-ghost-minimal btn-sm d-inline-flex align-items-center gap-2" style="max-width:100%;">
                                            <span class="lobey-presence-dot is-online" aria-hidden="true"></span>
                                            <span class="text-truncate" style="max-width:180px;">${escapeHtml(w.school_name || w.subdomain)}</span>
                                            <span class="font-mono-subtle text-subtle-ink" style="font-size:0.7rem;">${escapeHtml(w.subdomain)}</span>
                                        </a>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}

                    <form id="workspace-finder-form" novalidate>
                        <div class="mb-3">
                            <label for="login-subdomain-input" class="lobey-label">School Workspace Address</label>
                            <div class="input-group">
                                <input id="login-subdomain-input" name="subdomain" required autocomplete="off" placeholder="westwood"
                                    class="form-control lobey-input font-mono-subtle" />
                                <span class="input-group-text lobey-input-addon font-mono-subtle">.${escapeHtml(baseDomain)}</span>
                            </div>
                        </div>

                        <div id="lookup-feedback" class="d-none mb-3"></div>

                        <button type="submit" id="workspace-finder-btn" class="btn btn-primary-minimal w-100 py-2">
                            Continue to School Portal <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                        </button>
                    </form>

                    <div class="section-divider mt-4 pt-4 d-flex justify-content-between align-items-center small flex-wrap gap-2">
                        <a href="/verify" data-spa-link class="text-muted-ink text-decoration-none">Check verification status</a>
                        <a href="/admin" data-spa-link class="text-white text-decoration-none">${activeAdmin ? 'Return to Command Center' : 'Verification Console'}</a>
                    </div>
                </div>
            </div>
        `;

        if (activeAdmin && adminSession?.last_heartbeat_at) {
            hbTicker = setInterval(() => {
                const el = mountEl.querySelector('#plat-hb-ago');
                if (!el) {
                    clearInterval(hbTicker);
                    hbTicker = null;
                    return;
                }
                el.textContent = formatHeartbeatAgo(adminSession.last_heartbeat_at);
            }, 5000);
        }

        mountEl.querySelector('#plat-office-signout-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Signing out...');
            await logoutRemoteSession({ mode: 'superadmin', operatorId: activeAdmin.id, sessionId: adminSession?.session_id });
            toast.info('Signed out', 'Office Superadmin session ended.');
            await renderSmartPlatformLogin();
        });

        const inputEl = mountEl.querySelector('#login-subdomain-input');
        const feedback = mountEl.querySelector('#lookup-feedback');
        const submitBtn = mountEl.querySelector('#workspace-finder-btn');

        bindImeSafeSlugInput(inputEl, () => clearFieldError(inputEl));

        mountEl.querySelectorAll('[data-spa-link]').forEach((a) => {
            a.addEventListener('click', (e) => {
                e.preventDefault();
                if (hbTicker) clearInterval(hbTicker);
                unsubCrossTab?.();
                navigateTo(a.getAttribute('href'));
            });
        });

        mountEl.querySelector('#workspace-finder-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sub = slugifySubdomain(inputEl.value);
            feedback.classList.add('d-none');

            if (!sub) {
                setFieldError(inputEl, 'Enter your school workspace address.');
                return;
            }

            setButtonLoading(submitBtn, true, 'Locating workspace...');
            try {
                const res = await fetch('/api/v1/auth/lookup-tenant', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subdomain: sub })
                });
                const result = await res.json();

                if (!res.ok) {
                    setFieldError(inputEl, result.error || 'No school workspace found with that address.');
                    return;
                }

                if (result.verification_status !== 'verified') {
                    feedback.className = 'lobey-banner lobey-banner--warning mb-3';
                    feedback.innerHTML = `
                        <div class="small">
                            <div class="fw-semibold text-white mb-1">${escapeHtml(result.school_name)} is awaiting verification</div>
                            <div class="text-muted-ink mb-2">This workspace will unlock once approved by a Superadmin.</div>
                            <a href="/verify?subdomain=${encodeURIComponent(result.subdomain)}" data-spa-link class="text-white text-decoration-underline">Track verification status</a>
                        </div>
                    `;
                    feedback.querySelectorAll('[data-spa-link]').forEach((a) => {
                        a.addEventListener('click', (ev) => {
                            ev.preventDefault();
                            navigateTo(a.getAttribute('href'));
                        });
                    });
                    return;
                }

                rememberRecentWorkspace({
                    subdomain: result.subdomain,
                    schoolName: result.school_name,
                    workspaceUrl: result.workspace_url
                });
                window.location.href = result.workspace_url;
            } catch {
                feedback.className = 'lobey-banner lobey-banner--danger mb-3';
                feedback.textContent = 'Could not reach Lobey servers. Check your internet connection and retry.';
            } finally {
                setButtonLoading(submitBtn, false);
            }
        });
    }

    unsubCrossTab = subscribeCrossTabSession((ev) => {
        if (ev?.payload?.mode === 'superadmin' && document.body.contains(mountEl)) {
            renderSmartPlatformLogin();
        }
    });

    await renderSmartPlatformLogin();
}
