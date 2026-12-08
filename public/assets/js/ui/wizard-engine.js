import { getMeta, setMeta, deleteMeta } from '../db.js';
import { escapeHtml, clearFormErrors, setButtonLoading, bindPasswordToggles } from './components.js';
import { renderIcon } from './icons.js';

/**
 * Reusable Multi-Step Wizard State Machine (WizardEngine)
 *
 * Each step object supports:
 *   - id: string
 *   - label: string (short pill title)
 *   - title?: string
 *   - subtitle?: string
 *   - nextLabel?: string
 *   - backLabel?: string
 *   - hideActions?: boolean (for custom terminal states)
 *   - render(state, api): string (HTML)
 *   - afterMount?(stepEl, state, api): void
 *   - collect?(stepEl, state): Partial<state> | void
 *   - validate?(state, stepEl, api): boolean | string | Promise<boolean | string>
 */
export class WizardEngine {
    constructor({
        container,
        steps = [],
        initialState = {},
        persistKey = null,
        maxWidth = '760px',
        submitLabel = 'Confirm & Submit',
        loadingLabel = 'Submitting...',
        onStepChange = null,
        onComplete = null
    }) {
        this.container = container;
        this.steps = steps;
        this.state = structuredClone(initialState);
        this.persistKey = persistKey;
        this.maxWidth = maxWidth;
        this.submitLabel = submitLabel;
        this.loadingLabel = loadingLabel;
        this.onStepChange = onStepChange;
        this.onComplete = onComplete;

        this.currentIndex = 0;
        this.highestVisited = 0;
        this.isBusy = false;
        this.customViewActive = false;
    }

    async init() {
        if (this.persistKey) {
            try {
                const saved = await getMeta(this.persistKey, null);
                if (saved && typeof saved === 'object') {
                    if (saved.state && typeof saved.state === 'object') {
                        this.state = { ...this.state, ...saved.state };
                    }
                    if (typeof saved.currentIndex === 'number' && saved.currentIndex >= 0 && saved.currentIndex < this.steps.length) {
                        this.currentIndex = saved.currentIndex;
                        this.highestVisited = Math.max(saved.highestVisited ?? saved.currentIndex, saved.currentIndex);
                    }
                }
            } catch (err) {
                console.warn('[WizardEngine] Could not restore persisted wizard state:', err);
            }
        }
        this.render();
    }

    async persist() {
        if (!this.persistKey) return;
        try {
            await setMeta(this.persistKey, {
                state: this.state,
                currentIndex: this.currentIndex,
                highestVisited: this.highestVisited
            });
        } catch (err) {
            console.warn('[WizardEngine] Could not persist wizard state:', err);
        }
    }

    async clearPersisted() {
        if (!this.persistKey) return;
        try {
            await deleteMeta(this.persistKey);
        } catch {
            // noop
        }
    }

    setState(patch, { rerender = false } = {}) {
        Object.assign(this.state, patch);
        this.persist();
        if (rerender && !this.customViewActive) {
            this.render();
        }
    }

    _collectActiveStep() {
        const step = this.steps[this.currentIndex];
        const bodyEl = this.container?.querySelector('[data-wizard-body]');
        if (!step || !bodyEl || typeof step.collect !== 'function') return;
        const patch = step.collect(bodyEl, this.state);
        if (patch && typeof patch === 'object') {
            Object.assign(this.state, patch);
        }
    }

    async goTo(targetIndex) {
        if (this.isBusy) return;
        if (targetIndex < 0 || targetIndex >= this.steps.length) return;
        // Allow free backward navigation or jumping up to already-visited steps
        if (targetIndex > this.highestVisited) return;

        this._collectActiveStep();
        this.customViewActive = false;
        this.currentIndex = targetIndex;
        await this.persist();
        this.onStepChange?.(this.currentIndex, this.state);
        this.render();
    }

    async prev() {
        if (this.isBusy || this.currentIndex === 0) return;
        await this.goTo(this.currentIndex - 1);
    }

    async next() {
        if (this.isBusy) return;
        const step = this.steps[this.currentIndex];
        const bodyEl = this.container?.querySelector('[data-wizard-body]');
        const nextBtn = this.container?.querySelector('[data-wizard-next]');
        const errorBox = this.container?.querySelector('[data-wizard-error]');

        if (errorBox) {
            errorBox.classList.add('d-none');
            errorBox.textContent = '';
        }
        clearFormErrors(bodyEl);
        this._collectActiveStep();
        await this.persist();

        // Run per-step validation guard
        if (typeof step.validate === 'function') {
            this.isBusy = true;
            setButtonLoading(nextBtn, true, 'Checking...');
            try {
                const verdict = await step.validate(this.state, bodyEl, this._api());
                if (verdict !== true) {
                    if (typeof verdict === 'string' && verdict && errorBox) {
                        errorBox.textContent = verdict;
                        errorBox.classList.remove('d-none');
                    }
                    this.isBusy = false;
                    setButtonLoading(nextBtn, false);
                    return;
                }
            } catch (err) {
                if (errorBox) {
                    errorBox.textContent = err?.message || 'Validation failed. Please review your entries.';
                    errorBox.classList.remove('d-none');
                }
                this.isBusy = false;
                setButtonLoading(nextBtn, false);
                return;
            }
            this.isBusy = false;
            setButtonLoading(nextBtn, false);
        }

        // Last step -> execute atomic onComplete commit
        if (this.currentIndex === this.steps.length - 1) {
            if (typeof this.onComplete === 'function') {
                this.isBusy = true;
                setButtonLoading(nextBtn, true, this.loadingLabel);
                try {
                    await this.onComplete(this.state, this._api());
                } catch (err) {
                    if (errorBox) {
                        errorBox.textContent = err?.message || 'Something went wrong. Please try again.';
                        errorBox.classList.remove('d-none');
                    }
                } finally {
                    this.isBusy = false;
                    setButtonLoading(nextBtn, false);
                }
            }
            return;
        }

        this.currentIndex += 1;
        this.highestVisited = Math.max(this.highestVisited, this.currentIndex);
        await this.persist();
        this.onStepChange?.(this.currentIndex, this.state);
        this.render();
    }

    /**
     * Render a terminal / transition screen (e.g., Verification Gate, Receipt, Processing)
     */
    renderCustomView(html, afterMount = null) {
        if (!this.container) return;
        this.customViewActive = true;
        this.container.innerHTML = `
            <div style="max-width: ${escapeHtml(this.maxWidth)}; margin-inline: auto;">
                ${html}
            </div>
        `;
        bindPasswordToggles(this.container);
        afterMount?.(this.container, this._api());
    }

    showError(message) {
        const errorBox = this.container?.querySelector('[data-wizard-error]');
        if (!errorBox) return;
        if (!message) {
            errorBox.classList.add('d-none');
            errorBox.textContent = '';
            return;
        }
        errorBox.textContent = message;
        errorBox.classList.remove('d-none');
    }

    _api() {
        return {
            state: this.state,
            currentIndex: this.currentIndex,
            setState: (patch, opts) => this.setState(patch, opts),
            goTo: (idx) => this.goTo(idx),
            next: () => this.next(),
            prev: () => this.prev(),
            render: () => this.render(),
            renderCustomView: (html, afterMount) => this.renderCustomView(html, afterMount),
            clearPersisted: () => this.clearPersisted(),
            showError: (msg) => this.showError(msg),
            renderReviewSummary: (sections) => WizardEngine.renderReviewSummary(sections)
        };
    }

    /**
     * Static helper for a calm monochrome Review & Commit Summary with per-section Edit links
     */
    static renderReviewSummary(sections = []) {
        return `
            <div class="d-flex flex-column gap-3">
                ${sections.map((sec) => `
                    <div class="surface-inset p-3">
                        <div class="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom border-secondary border-opacity-10">
                            <span class="small fw-semibold text-white">${escapeHtml(sec.title)}</span>
                            ${typeof sec.editStepIndex === 'number' ? `
                                <button type="button" class="btn btn-link p-0 small text-muted-ink text-decoration-none" data-wizard-jump="${sec.editStepIndex}">
                                    Edit
                                </button>
                            ` : ''}
                        </div>
                        <dl class="row mb-0 g-2 small">
                            ${sec.rows.map((r) => `
                                <dt class="col-sm-4 text-subtle-ink fw-normal">${escapeHtml(r.label)}</dt>
                                <dd class="col-sm-8 text-white mb-0 ${r.mono ? 'font-mono-subtle' : ''}">${r.html ?? escapeHtml(r.value ?? '\u2014')}</dd>
                            `).join('')}
                        </dl>
                    </div>
                `).join('')}
            </div>
        `;
    }

    render() {
        if (!this.container || this.steps.length === 0) return;
        this.customViewActive = false;
        const step = this.steps[this.currentIndex];
        const isFirst = this.currentIndex === 0;
        const isLast = this.currentIndex === this.steps.length - 1;
        const api = this._api();

        const pillsHtml = this.steps.map((s, idx) => {
            const isCompleted = idx < this.currentIndex;
            const isActive = idx === this.currentIndex;
            const canClick = idx < this.currentIndex || (idx <= this.highestVisited && idx !== this.currentIndex);
            const stateClass = isActive ? 'active' : (isCompleted ? 'completed' : '');
            const sep = idx < this.steps.length - 1 ? '<span class="step-pill-sep" aria-hidden="true">\u2014</span>' : '';
            return `
                <button
                    type="button"
                    class="step-pill ${stateClass}"
                    data-wizard-step-pill="${idx}"
                    ${isActive ? 'aria-current="step"' : ''}
                    ${!canClick && !isActive ? 'disabled' : ''}
                >
                    <span class="step-num" aria-hidden="true">
                        ${isCompleted ? renderIcon('check', { size: 11 }) : (idx + 1)}
                    </span>
                    <span>${escapeHtml(s.label)}</span>
                </button>
                ${sep}
            `;
        }).join('');

        this.container.innerHTML = `
            <div style="max-width: ${escapeHtml(this.maxWidth)}; margin-inline: auto;">
                <nav class="wizard-steps-nav" aria-label="Progress">
                    ${pillsHtml}
                </nav>

                <div class="surface-card p-4 p-md-5">
                    ${step.title ? `<h1 class="font-editorial h2 text-white mb-2">${escapeHtml(step.title)}</h1>` : ''}
                    ${step.subtitle ? `<p class="text-muted-ink small mb-4" style="line-height: 1.6;">${escapeHtml(step.subtitle)}</p>` : ''}

                    <div data-wizard-body>
                        ${step.render(this.state, api)}
                    </div>

                    <div data-wizard-error class="lobey-banner lobey-banner--danger mt-4 mb-0 d-none" role="alert"></div>

                    ${step.hideActions ? '' : `
                        <div class="wizard-actions-bar">
                            <div>
                                ${!isFirst ? `
                                    <button type="button" data-wizard-prev class="btn btn-ghost-minimal px-3 py-2">
                                        <i class="fa-solid fa-arrow-left me-2" aria-hidden="true"></i>${escapeHtml(step.backLabel || 'Back')}
                                    </button>
                                ` : ''}
                            </div>
                            <button type="button" data-wizard-next class="btn btn-primary-minimal px-4 py-2">
                                ${escapeHtml(step.nextLabel || (isLast ? this.submitLabel : 'Continue'))}
                                ${!isLast ? '<i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>' : ''}
                            </button>
                        </div>
                    `}
                </div>
            </div>
        `;

        // Bind step pills for backward/visited navigation
        this.container.querySelectorAll('[data-wizard-step-pill]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.wizardStepPill);
                if (!Number.isNaN(idx)) this.goTo(idx);
            });
        });

        // Bind summary "Edit" jump buttons
        this.container.querySelectorAll('[data-wizard-jump]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.wizardJump);
                if (!Number.isNaN(idx)) this.goTo(idx);
            });
        });

        this.container.querySelector('[data-wizard-prev]')?.addEventListener('click', () => this.prev());
        this.container.querySelector('[data-wizard-next]')?.addEventListener('click', () => this.next());

        // Support pressing Enter inside primary single-line form inputs to advance cleanly when step actions are enabled
        const bodyEl = this.container.querySelector('[data-wizard-body]');
        bodyEl?.addEventListener('keydown', (e) => {
            if (step.hideActions || e.defaultPrevented) return;
            if (
                e.key === 'Enter' &&
                e.target.tagName === 'INPUT' &&
                !['checkbox', 'radio', 'search', 'button', 'submit'].includes(e.target.type) &&
                !e.target.hasAttribute('data-no-wizard-enter')
            ) {
                e.preventDefault();
                this.next();
            }
        });

        bindPasswordToggles(this.container);
        step.afterMount?.(bodyEl, this.state, api);
    }
}
