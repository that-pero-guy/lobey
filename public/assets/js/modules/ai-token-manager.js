/**
 * Lobey OS - AI Token Manager & Purchase Modal (Vanilla ES Module)
 *
 * Responsibilities:
 * 1. Fetch & cache per-tenant AI token usage and remaining quota (/api/v1/tokens/balance).
 * 2. Client-side quota guard (ensureTokens) prompting purchase modal before LLM calls.
 * 3. Interactive purchase modal powered by Central Company Paystack (100% platform settlement).
 * 4. Reactive topbar badge updating instantly on consumption or purchase.
 * 5. Callback listener for Paystack redirect returns (?tokens_reference=...).
 */
import { escapeHtml, setButtonLoading } from '../ui/components.js';
import { ModalManager } from '../ui/disclosure.js';
import { toast } from '../ui/notifications.js';

let cachedTokenData = null;
let paystackScriptPromise = null;

function buildAuthHeaders(tenantId = '') {
    const token = tenantId ? (localStorage.getItem(`lobey_jwt_${tenantId}`) || '') : '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };
}

/**
 * Dynamically load Paystack Inline JS script when online.
 */
export function loadPaystackInlineScript() {
    if (typeof window.PaystackPop !== 'undefined') {
        return Promise.resolve(window.PaystackPop);
    }
    if (paystackScriptPromise) {
        return paystackScriptPromise;
    }
    paystackScriptPromise = new Promise((resolve) => {
        if (!navigator.onLine) {
            resolve(null);
            return;
        }
        const existing = document.querySelector('script[src*="js.paystack.co"]');
        if (existing) {
            existing.addEventListener('load', () => resolve(window.PaystackPop || null));
            existing.addEventListener('error', () => resolve(null));
            return;
        }
        const script = document.createElement('script');
        script.src = 'https://js.paystack.co/v1/inline.js';
        script.async = true;
        script.onload = () => resolve(window.PaystackPop || null);
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
    });
    return paystackScriptPromise;
}

/**
 * Fetch latest token balance from `/api/v1/tokens/balance` and update all DOM subscribers.
 */
export async function loadTokenBalance(tenantId = '') {
    try {
        const res = await fetch('/api/v1/tokens/balance', {
            headers: buildAuthHeaders(tenantId)
        });
        if (!res.ok) {
            return null;
        }
        const data = await res.json();
        cachedTokenData = data;
        updateDomTokenBadges(data.remaining ?? 0);

        window.dispatchEvent(new CustomEvent('lobey:ai-tokens-updated', {
            detail: data
        }));

        return data;
    } catch {
        return null;
    }
}

/**
 * Return cached token data synchronously or fetch if not yet loaded.
 */
export async function getTokenBalance(tenantId = '') {
    if (cachedTokenData) {
        return cachedTokenData;
    }
    return await loadTokenBalance(tenantId);
}

/**
 * Update all DOM elements with selector `[data-ai-token-balance]` and `#ai-token-count`.
 */
export function updateDomTokenBadges(remainingCount) {
    const countStr = Number(remainingCount).toLocaleString();
    const badges = document.querySelectorAll('[data-ai-token-balance], #ai-token-count, #ai-balance, [data-token-balance-slot]');
    badges.forEach((el) => {
        el.textContent = countStr;
        if (remainingCount <= 0) {
            el.classList.add('text-danger');
            el.classList.remove('text-warning', 'text-success');
        } else if (remainingCount < 200) {
            el.classList.add('text-warning');
            el.classList.remove('text-danger', 'text-success');
        } else {
            el.classList.add('text-success');
            el.classList.remove('text-danger', 'text-warning');
        }
    });
}

/**
 * Complete token verification against Company Paystack service.
 */
export async function completeTokenVerification(reference, tenantId = '') {
    try {
        const res = await fetch('/api/v1/tokens/company-paystack/verify', {
            method: 'POST',
            headers: buildAuthHeaders(tenantId),
            body: JSON.stringify({ reference })
        });
        const result = await res.json();
        if (!res.ok || result.error) {
            throw new Error(result.error || 'Payment verification failed.');
        }

        cachedTokenData = {
            ...(cachedTokenData || {}),
            remaining: result.new_balance,
            tokens_used: result.tokens_used,
            tokens_purchased: result.tokens_purchased,
            year_month: result.year_month
        };
        updateDomTokenBadges(result.new_balance);

        window.dispatchEvent(new CustomEvent('lobey:ai-tokens-updated', {
            detail: cachedTokenData
        }));

        toast.success(
            `Successfully credited ${Number(result.tokens_added).toLocaleString()} AI tokens! Current balance: ${Number(result.new_balance).toLocaleString()} tokens.`,
            { title: 'Company Paystack Top-Up Confirmed', duration: 7000 }
        );

        return result;
    } catch (err) {
        toast.error(err.message || 'Verification could not be completed.');
        throw err;
    }
}

/**
 * Check URL query parameters for Paystack redirect returns (?tokens_reference=...).
 */
export async function initTokenCallbackHandler({ tenant = null, operator = null, onPurchased = null } = {}) {
    const params = new URLSearchParams(window.location.search);
    const tokenRef = params.get('tokens_reference') || params.get('token_ref');
    if (!tokenRef) return;

    // Clean up URL parameter cleanly
    params.delete('tokens_reference');
    params.delete('token_ref');
    params.delete('sandbox');
    const newQuery = params.toString() ? `?${params.toString()}` : '';
    window.history.replaceState({}, '', `${window.location.pathname}${newQuery}${window.location.hash}`);

    toast.info('Verifying Token Top-Up', 'Verifying Company Paystack transaction...');
    try {
        const result = await completeTokenVerification(tokenRef, tenant?.id || '');
        if (typeof onPurchased === 'function') {
            onPurchased(result);
        }
    } catch {
        // Handled in completeTokenVerification toast
    }
}

/**
 * Guard that verifies the tenant has at least `minTokens` available before invoking AI.
 */
export async function ensureTokens(minTokens = 1, tenant = null, operator = null) {
    const data = await loadTokenBalance(tenant?.id || '');
    const remaining = data ? (data.remaining ?? 0) : 0;

    if (remaining < minTokens) {
        toast.warning(
            `AI Token Quota Exhausted (${remaining} remaining). Top up via Company Paystack to proceed with natural-language planning and automated migration.`,
            {
                title: 'AI Quota Low',
                duration: 6000,
                actionLabel: 'Buy Tokens',
                onAction: () => showPurchaseModal({ tenant, operator })
            }
        );
        showPurchaseModal({ tenant, operator });
        throw new Error('Insufficient AI tokens');
    }

    return remaining;
}

/**
 * Open interactive AI Token Purchase Modal with pre-configured packages & direct company Paystack fulfillment.
 * Includes bespoke calm dark theme styling, animated SVG checkmark & counter on success,
 * and animated shake & SVG cross on decline with inline retry.
 */
export function showPurchaseModal({ tenant = null, operator = null, onPurchased = null, onSuccess = null } = {}) {
    const handlePurchased = onPurchased || onSuccess;
    const packages = [
        {
            id: 'pack_500',
            tokens: 500,
            price_ngn: 2500,
            label: 'Starter Pack',
            desc: '500 Tokens \u00b7 Initial onboarding & basic CSV auto-mapping'
        },
        {
            id: 'pack_2000',
            tokens: 2000,
            price_ngn: 8000,
            label: 'Growth Pack',
            popular: true,
            desc: '2,000 Tokens \u00b7 Multi-term broadsheets, curriculum & schema migration'
        },
        {
            id: 'pack_10000',
            tokens: 10000,
            price_ngn: 30000,
            label: 'Enterprise Pack',
            desc: '10,000 Tokens \u00b7 Historical school migrations & autonomous workspace copilot'
        }
    ];

    let selectedTokens = 2000;
    let currentPrice = 8000;
    let selectedPackageIdx = 1;

    ModalManager.open({
        title: 'Purchase Platform AI Tokens',
        subtitle: `${tenant?.school_name || 'Lobey OS'} \u00b7 Natural Language Workspace & Copilot Quota`,
        kicker: 'AI COPILOT QUOTA',
        icon: 'sparkles',
        iconTone: 'warning',
        size: 'md',
        bodyHtml: '<div class="p-2 text-center text-muted-ink"><i class="fa-solid fa-spinner fa-spin me-2"></i>Loading token portal...</div>',
        footerHtml: '',
        onShown: (api) => {
            const bodyEl = api.bodyEl;
            const footerEl = api.footerEl;

            // ----------------------------------------------------------------
            // 1. SUCCESS ANIMATION VIEW (Calm, Minimalist App UI)
            // ----------------------------------------------------------------
            const renderSuccessView = (result, tokensAdded) => {
                footerEl.classList.add('d-none');
                footerEl.innerHTML = '';

                const newBalance = result?.new_balance ?? (cachedTokenData?.remaining ?? 0);
                const ref = result?.reference || result?.order_id || result?.ref || '';
                const channel = result?.provider === 'simulated' ? 'Instant Sandbox' : 'Company Paystack';

                bodyEl.innerHTML = `
                    <div class="lobey-token-outcome-card">
                        <div class="lobey-token-result-icon lobey-token-result-icon--success">
                            <svg class="lobey-token-result-svg" viewBox="0 0 48 48">
                                <circle class="lobey-token-svg-circle" cx="24" cy="24" r="21" fill="none" />
                                <path class="lobey-token-svg-check" d="M14 24 l7 7 l13 -14" fill="none" />
                            </svg>
                        </div>

                        <h3 class="h6 fw-semibold text-white mb-1">Payment Confirmed</h3>
                        <p class="text-muted-ink small mb-3">Your workspace has been credited with AI tokens.</p>

                        <div class="surface-card border px-3 py-2 font-mono-subtle text-white d-inline-block mb-3" style="font-size: 0.95rem;">
                            <i class="fa-solid fa-bolt text-warning me-2"></i>+<span id="lobey-anim-counter">0</span> Tokens Added
                        </div>

                        <div class="surface-card mb-3 text-start">
                            <div class="lobey-token-breakdown-row">
                                <span class="text-muted-ink small">New Balance</span>
                                <span class="text-white font-mono-subtle fw-semibold">${Number(newBalance).toLocaleString()} tokens</span>
                            </div>
                            <div class="lobey-token-breakdown-row">
                                <span class="text-muted-ink small">Payment Channel</span>
                                <span class="text-white small">${escapeHtml(channel)}</span>
                            </div>
                            <div class="lobey-token-breakdown-row">
                                <span class="text-muted-ink small">Transaction Reference</span>
                                <span class="text-white font-mono-subtle small">${escapeHtml(ref ? (ref.length > 24 ? ref.substring(0, 22) + '...' : ref) : 'MINT-TEST-AUTO')}</span>
                            </div>
                        </div>

                        <div class="d-grid mt-2">
                            <button type="button" id="lobey-success-done-btn" class="btn btn-primary-minimal w-100 py-2">
                                <span>Continue to Copilot</span>
                                <i class="fa-solid fa-arrow-right ms-1"></i>
                            </button>
                        </div>
                    </div>
                `;

                // Restrained number counter animation
                const counterEl = bodyEl.querySelector('#lobey-anim-counter');
                if (counterEl) {
                    const target = Number(tokensAdded || 0);
                    const duration = 600;
                    const startTime = performance.now();
                    const tick = (now) => {
                        const elapsed = now - startTime;
                        const progress = Math.min(1, elapsed / duration);
                        const ease = 1 - Math.pow(1 - progress, 3);
                        const current = Math.round(target * ease);
                        counterEl.textContent = current.toLocaleString();
                        if (progress < 1) {
                            requestAnimationFrame(tick);
                        } else {
                            counterEl.textContent = target.toLocaleString();
                        }
                    };
                    requestAnimationFrame(tick);
                }

                bodyEl.querySelector('#lobey-success-done-btn')?.addEventListener('click', () => {
                    ModalManager.close();
                    if (typeof handlePurchased === 'function') {
                        handlePurchased(result);
                    }
                });
            };

            // ----------------------------------------------------------------
            // 2. DECLINED ANIMATION VIEW (Calm, Minimalist App UI)
            // ----------------------------------------------------------------
            const renderDeclinedView = ({ message = '', isCancelled = false } = {}) => {
                footerEl.classList.add('d-none');
                footerEl.innerHTML = '';

                const heading = isCancelled ? 'Checkout Cancelled' : 'Payment Declined';
                const subMsg = message || (isCancelled
                    ? 'Payment checkout was closed before completing the transaction.'
                    : 'The transaction could not be authorized by your card issuer.');

                bodyEl.innerHTML = `
                    <div class="lobey-token-outcome-card">
                        <div class="lobey-token-result-icon lobey-token-result-icon--declined">
                            <svg class="lobey-token-result-svg" viewBox="0 0 48 48">
                                <circle class="lobey-token-svg-circle" cx="24" cy="24" r="21" fill="none" />
                                <path class="lobey-token-svg-cross1" d="M16 16 L32 32" fill="none" />
                                <path class="lobey-token-svg-cross2" d="M32 16 L16 32" fill="none" />
                            </svg>
                        </div>

                        <h3 class="h6 fw-semibold text-white mb-1">${escapeHtml(heading)}</h3>
                        <p class="text-muted-ink small mb-3">${escapeHtml(subMsg)}</p>

                        <div class="surface-card p-3 mb-3 text-start">
                            <div class="small fw-semibold text-white mb-2"><i class="fa-solid fa-circle-info text-warning me-2"></i>Suggestions:</div>
                            <ul class="text-muted-ink small mb-0 ps-3">
                                <li>Verify that your payment card has sufficient funds and active online banking.</li>
                                <li>Ensure 3D-Secure / OTP verification was authorized.</li>
                                <li>Try another payment channel (e.g. Bank Transfer / USSD) or Instant Sandbox.</li>
                                <li>No funds were deducted from your account.</li>
                            </ul>
                        </div>

                        <div class="d-flex align-items-center gap-2 mt-3">
                            <button type="button" id="lobey-declined-cancel-btn" class="btn btn-ghost-minimal flex-grow-1 py-2">
                                <span>Dismiss</span>
                            </button>
                            <button type="button" id="lobey-declined-retry-btn" class="btn btn-primary-minimal flex-grow-1 py-2">
                                <i class="fa-solid fa-rotate-right me-1"></i>
                                <span>Try Again</span>
                            </button>
                        </div>
                    </div>
                `;

                bodyEl.querySelector('#lobey-declined-cancel-btn')?.addEventListener('click', () => {
                    ModalManager.close();
                });

                bodyEl.querySelector('#lobey-declined-retry-btn')?.addEventListener('click', () => {
                    renderFormView();
                });
            };

            // ----------------------------------------------------------------
            // 3. MAIN PACKAGE SELECTION FORM VIEW (Calm, Minimalist App UI)
            // ----------------------------------------------------------------
            const renderFormView = () => {
                const currentRemaining = cachedTokenData ? (cachedTokenData.remaining ?? 0) : 0;
                const isOnline = navigator.onLine;

                bodyEl.innerHTML = `
                    <div class="p-1">
                        <!-- Current Balance Inset Box -->
                        <div class="surface-inset p-3 mb-3 d-flex align-items-center justify-content-between">
                            <div class="d-flex align-items-center gap-2">
                                <i class="fa-solid fa-bolt text-warning fs-5"></i>
                                <div>
                                    <div class="small fw-semibold text-white">Current Token Balance</div>
                                    <div class="text-muted-ink" style="font-size:0.75rem;">1 token \u2248 1 KB payload analysis / 1 AI prompt action</div>
                                </div>
                            </div>
                            <div class="text-end">
                                <div class="fs-4 fw-bold text-white font-mono-subtle" data-ai-token-balance>${Number(currentRemaining).toLocaleString()}</div>
                                <div class="text-muted-ink" style="font-size:0.72rem;">tokens remaining</div>
                            </div>
                        </div>

                        <!-- Package Selection Header -->
                        <div class="d-flex align-items-center justify-content-between mb-2">
                            <label class="form-label small fw-semibold text-white mb-0">Select Top-Up Package</label>
                            <span class="badge border text-muted-ink font-mono-subtle" style="font-size:0.7rem; background: var(--lobey-bg-elevated); border-color: var(--lobey-border-subtle);">
                                <i class="fa-solid fa-building-shield me-1 text-warning"></i>Company Paystack
                            </span>
                        </div>

                        <!-- Package Cards -->
                        <div class="d-flex flex-column gap-2 mb-3" id="token-packages-list">
                            ${packages.map((pkg, idx) => `
                                <div class="lobey-token-pkg-card ${idx === selectedPackageIdx ? 'is-selected' : ''}" data-index="${idx}" data-tokens="${pkg.tokens}" data-price="${pkg.price_ngn}">
                                    <div class="d-flex align-items-center gap-2">
                                        <div class="lobey-token-radio-indicator">
                                            <div class="lobey-token-radio-dot"></div>
                                        </div>
                                        <div>
                                            <div class="fw-semibold text-white small d-flex align-items-center gap-2">
                                                <span>${escapeHtml(pkg.label)}</span>
                                                ${pkg.popular ? `<span class="lobey-token-badge-popular">Popular</span>` : ''}
                                            </div>
                                            <div class="text-muted-ink small" style="font-size: 0.78rem;">${escapeHtml(pkg.desc)}</div>
                                        </div>
                                    </div>
                                    <div class="text-end flex-shrink-0">
                                        <div class="fw-semibold text-white font-mono-subtle">\u20a6${pkg.price_ngn.toLocaleString()}</div>
                                        <div class="text-muted-ink small font-mono-subtle" style="font-size: 0.72rem;">\u20a6${(pkg.price_ngn / pkg.tokens).toFixed(1)}/token</div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>

                        <!-- Custom Token Input -->
                        <div class="mb-3">
                            <label for="custom-token-qty" class="form-label small text-muted-ink mb-1">Or Enter Custom Token Amount:</label>
                            <div class="input-group">
                                <span class="input-group-text lobey-input-addon text-muted-ink"><i class="fa-solid fa-calculator"></i></span>
                                <input type="number" id="custom-token-qty" class="form-control lobey-input" placeholder="Custom token amount (min 100)" min="100" step="100" />
                                <span class="input-group-text lobey-input-addon font-mono-subtle text-white" id="custom-calc-price">\u20a60</span>
                            </div>
                        </div>

                        <!-- Payment Channel & Trust Subtext -->
                        <div class="mb-2">
                            <label class="form-label small text-muted-ink mb-1">Payment Channel</label>
                            <select id="token-payment-channel" class="form-select lobey-input w-100">
                                <option value="company_paystack" ${isOnline ? 'selected' : ''}>Company Paystack (Debit Card / USSD / Bank Transfer)</option>
                                <option value="simulated" ${!isOnline ? 'selected' : ''}>Instant Verification (Offline / Test Sandbox)</option>
                            </select>
                            <div class="form-text text-muted-ink small mt-2" style="font-size:0.75rem;">
                                <i class="fa-solid fa-shield-halved text-success me-1"></i>Direct company Paystack settlement into central platform account (zero school split).
                            </div>
                        </div>
                    </div>
                `;

                footerEl.classList.remove('d-none');
                footerEl.innerHTML = `
                    <div class="d-flex align-items-center justify-content-between w-100">
                        <div>
                            <div class="text-muted-ink text-uppercase small" style="font-size: 0.7rem; letter-spacing: 0.05em;">Total Amount</div>
                            <div id="purchase-total-price" class="fw-bold text-white font-mono-subtle fs-5">\u20a6${Number(currentPrice).toLocaleString()}</div>
                        </div>
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" class="btn btn-ghost-minimal px-3 py-2" data-bs-dismiss="modal">Cancel</button>
                            <button type="button" id="confirm-token-purchase-btn" class="btn btn-primary-minimal px-3 py-2 d-inline-flex align-items-center gap-2">
                                <i class="fa-solid fa-lock"></i>
                                <span>Buy with Company Paystack</span>
                            </button>
                        </div>
                    </div>
                `;

                // Wire up UI interactions
                const pkgCards = bodyEl.querySelectorAll('.lobey-token-pkg-card');
                const customInput = bodyEl.querySelector('#custom-token-qty');
                const customPriceDisplay = bodyEl.querySelector('#custom-calc-price');
                const totalPriceDisplay = footerEl.querySelector('#purchase-total-price');
                const submitBtn = footerEl.querySelector('#confirm-token-purchase-btn');
                const channelSelect = bodyEl.querySelector('#token-payment-channel');

                const updatePrice = () => {
                    if (totalPriceDisplay) {
                        totalPriceDisplay.textContent = `\u20a6${Number(currentPrice).toLocaleString()}`;
                    }
                };

                const updateBtnLabel = () => {
                    const isCompany = channelSelect?.value === 'company_paystack';
                    if (submitBtn) {
                        submitBtn.innerHTML = isCompany
                            ? `<i class="fa-solid fa-lock me-1"></i><span>Buy with Company Paystack</span>`
                            : `<i class="fa-solid fa-bolt me-1"></i><span>Instant Top-Up (Sandbox)</span>`;
                    }
                };

                channelSelect?.addEventListener('change', updateBtnLabel);
                updateBtnLabel();

                pkgCards.forEach((card) => {
                    card.addEventListener('click', () => {
                        pkgCards.forEach((c) => c.classList.remove('is-selected'));
                        card.classList.add('is-selected');
                        if (customInput) customInput.value = '';
                        selectedPackageIdx = parseInt(card.dataset.index, 10);
                        selectedTokens = parseInt(card.dataset.tokens, 10);
                        currentPrice = parseInt(card.dataset.price, 10);
                        if (customPriceDisplay) customPriceDisplay.textContent = '\u20a60';
                        updatePrice();
                    });
                });

                customInput?.addEventListener('input', () => {
                    const qty = parseInt(customInput.value, 10);
                    if (!isNaN(qty) && qty > 0) {
                        pkgCards.forEach((c) => c.classList.remove('is-selected'));
                        selectedPackageIdx = -1;
                        selectedTokens = qty;
                        currentPrice = Math.round(qty * 4.5);
                        if (customPriceDisplay) customPriceDisplay.textContent = `\u20a6${currentPrice.toLocaleString()}`;
                        updatePrice();
                    } else {
                        currentPrice = 0;
                        selectedTokens = 0;
                        if (customPriceDisplay) customPriceDisplay.textContent = '\u20a60';
                        updatePrice();
                    }
                });

                submitBtn?.addEventListener('click', async () => {
                    if (selectedTokens <= 0) {
                        toast.error('Please select or enter a valid token quantity.');
                        return;
                    }

                    const channel = channelSelect?.value || 'company_paystack';

                    if (channel === 'company_paystack' && !navigator.onLine) {
                        toast.warning(
                            'You are currently offline. Please connect to the internet to pay with Company Paystack, or choose Instant Verification for offline test mode.',
                            { title: 'Offline Mode' }
                        );
                        return;
                    }

                    setButtonLoading(submitBtn, true);

                    try {
                        // FLOW A: Instant Simulated / Sandbox Mode
                        if (channel === 'simulated') {
                            const res = await fetch('/api/v1/tokens/purchase', {
                                method: 'POST',
                                headers: buildAuthHeaders(tenant?.id || ''),
                                body: JSON.stringify({
                                    tokens: selectedTokens,
                                    provider: 'simulated',
                                    operator_id: operator?.id || ''
                                })
                            });
                            const result = await res.json();
                            if (!res.ok || result.error) {
                                throw new Error(result.error || 'Failed to complete token purchase.');
                            }

                            cachedTokenData = {
                                ...(cachedTokenData || {}),
                                remaining: result.new_balance,
                                tokens_used: result.tokens_used,
                                tokens_purchased: result.tokens_purchased,
                                year_month: result.year_month
                            };
                            updateDomTokenBadges(result.new_balance);

                            toast.success(
                                `Successfully credited ${Number(result.tokens_added || selectedTokens).toLocaleString()} AI tokens!`,
                                { title: 'Top-Up Completed' }
                            );

                            renderSuccessView(result, result.tokens_added || selectedTokens);
                            return;
                        }

                        // FLOW B: Central Company Paystack Checkout
                        const callbackUrl = `${window.location.origin}${window.location.pathname}`;
                        const initRes = await fetch('/api/v1/tokens/company-paystack/initialize', {
                            method: 'POST',
                            headers: buildAuthHeaders(tenant?.id || ''),
                            body: JSON.stringify({
                                tokens: selectedTokens,
                                customer_email: operator?.email || '',
                                callback_url: callbackUrl,
                                operator_id: operator?.id || ''
                            })
                        });

                        const initData = await initRes.json();
                        if (!initRes.ok || initData.error) {
                            throw new Error(initData.error || 'Failed to initialize Company Paystack transaction.');
                        }

                        // Launch Paystack Inline JS popup
                        const paystackPop = await loadPaystackInlineScript();
                        let popupLaunched = false;

                        if (paystackPop && typeof paystackPop.setup === 'function') {
                            try {
                                if (initData.public_key?.includes('demo')) {
                                    toast.info('Demo Test Key Active', 'Opening Paystack checkout with demo test key. Add your real keys from dashboard.paystack.com to .env for live cards.', 5000);
                                }

                                const safeCustomerEmail = (operator?.email && operator.email.includes('@') && operator.email.includes('.'))
                                    ? operator.email
                                    : 'billing@lobey.com';

                                const handler = paystackPop.setup({
                                    key: initData.public_key,
                                    email: safeCustomerEmail,
                                    amount: Math.round(initData.amount_ngn * 100),
                                    ref: initData.reference,
                                    ...(initData.access_code ? { access_code: initData.access_code } : {}),
                                    metadata: {
                                        type: 'token_purchase',
                                        token_purchase: true,
                                        tenant_id: tenant?.id || '',
                                        tokens: selectedTokens
                                    },
                                    callback: function (paystackRes) {
                                        const refToVerify = (paystackRes && paystackRes.reference) ? paystackRes.reference : initData.reference;
                                        setButtonLoading(submitBtn, true);
                                        completeTokenVerification(refToVerify, tenant?.id || '')
                                            .then((verified) => {
                                                renderSuccessView(verified, verified.tokens_added || selectedTokens);
                                            })
                                            .catch((verifyErr) => {
                                                renderDeclinedView({
                                                    message: verifyErr.message || 'Payment verification failed at gateway.',
                                                    isCancelled: false
                                                });
                                            })
                                            .finally(() => {
                                                setButtonLoading(submitBtn, false);
                                            });
                                    },
                                    onClose: function () {
                                        toast.info('Company Paystack checkout was closed.');
                                        setButtonLoading(submitBtn, false);
                                        renderDeclinedView({
                                            message: 'Checkout was closed before completing payment.',
                                            isCancelled: true
                                        });
                                    }
                                });

                                if (handler && typeof handler.openIframe === 'function') {
                                    handler.openIframe();
                                    popupLaunched = true;
                                }
                            } catch (popupErr) {
                                console.warn('[Lobey OS] PaystackPop inline popup failed, falling back to direct authorization redirect:', popupErr);
                                popupLaunched = false;
                            }
                        }

                        if (!popupLaunched) {
                            if (initData.authorization_url && initData.mode !== 'sandbox_simulated') {
                                toast.info('Launching Gateway', 'Redirecting to Paystack checkout...');
                                window.location.href = initData.authorization_url;
                            } else if (initData.mode === 'sandbox_simulated' || initData.public_key?.includes('demo')) {
                                // Direct instant simulation fallback if popup failed in sandbox/demo mode
                                toast.info('Operating in test sandbox mode. Verifying transaction directly...');
                                setButtonLoading(submitBtn, true);
                                const verified = await completeTokenVerification(initData.reference, tenant?.id || '');
                                renderSuccessView(verified, verified.tokens_added || selectedTokens);
                            } else {
                                throw new Error('Paystack checkout could not be initialized. Please check your network connection.');
                            }
                        }

                    } catch (err) {
                        toast.error(err.message || 'Token purchase failed.');
                        renderDeclinedView({
                            message: err.message || 'Payment processing was declined or failed.',
                            isCancelled: false
                        });
                    } finally {
                        setButtonLoading(submitBtn, false);
                    }
                });
            };

            // Initial render
            renderFormView();
        }
    });
}

/**
 * Mount the reactive Topbar AI Token Badge into the provided container.
 */
export function mountTokenBadge(container, { tenant = null, operator = null } = {}) {
    if (!container) return;

    container.innerHTML = `
        <button type="button" id="os-ai-tokens-btn" class="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1 px-2 py-1" style="font-size: 0.78rem; border-color: rgba(255,255,255,0.15);" data-tooltip="Company Paystack Token Balance \u00b7 Click to Top-Up" data-tooltip-pos="bottom" aria-label="AI Token Balance">
            <i class="fa-solid fa-bolt text-warning" style="font-size: 0.75rem;"></i>
            <span class="d-none d-sm-inline small">Tokens:</span>
            <span id="ai-token-count" class="fw-semibold text-white" data-ai-token-balance>--</span>
        </button>
    `;

    const btn = container.querySelector('#os-ai-tokens-btn');
    btn?.addEventListener('click', () => {
        showPurchaseModal({ tenant, operator });
    });

    loadTokenBalance(tenant?.id || '');
}
