import { getMeta, setMeta } from '../db.js';
import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';
import { toast } from './notifications.js';

const TOUR_META_KEY = (tenantId) => `lobey_tour_completed_${tenantId}`;
const PAGE_TOUR_META_KEY = (tenantId, route) => `lobey_page_tour_${tenantId}_${String(route || '/').replace(/\//g, '_')}`;

export async function isTourCompleted(tenantId) {
    if (!tenantId) return true;
    return Boolean(await getMeta(TOUR_META_KEY(tenantId), false));
}

export async function markTourCompleted(tenantId) {
    if (!tenantId) return;
    await setMeta(TOUR_META_KEY(tenantId), { completed: true, at: Date.now() });
}

export async function isPageTourCompleted(tenantId, route) {
    if (!tenantId) return true;
    return Boolean(await getMeta(PAGE_TOUR_META_KEY(tenantId, route), false));
}

export async function markPageTourCompleted(tenantId, route) {
    if (!tenantId) return;
    await setMeta(PAGE_TOUR_META_KEY(tenantId, route), { completed: true, at: Date.now() });
}

let activeTourInstance = null;
let pendingTourLaunchTimer = null;

function stopAnyActiveTour() {
    if (pendingTourLaunchTimer) {
        clearTimeout(pendingTourLaunchTimer);
        pendingTourLaunchTimer = null;
    }
    if (activeTourInstance) {
        activeTourInstance.stop(false, { silent: true });
        activeTourInstance = null;
    }
    document.querySelectorAll('#lobey-tour-root').forEach((n) => n.remove());
}

/**
 * Lobey OS - Adaptive Spotlight Tour Engine
 * Supports two distinct modes:
 *  1. 'app'  - Full institutional OS tour with chapter table-of-contents, route jump triggers, and comprehensive features.
 *  2. 'page' - Contextual micro-tour highlighting icon-only controls, page actions, and active school configurations.
 */
export class TourGuide {
    constructor({ steps = [], navigateTo = null, onFinish = null, onSkip = null, mode = 'app', pageTitle = '' } = {}) {
        this.steps = steps;
        this.navigateTo = navigateTo;
        this.onFinish = onFinish;
        this.onSkip = onSkip;
        this.mode = mode; // 'app' | 'page'
        this.pageTitle = pageTitle;

        this.currentIndex = 0;
        this.visitedSteps = new Set();
        this.tocOpen = false;
        this.isActive = false;
        this._stepToken = 0;
        this.layerEl = null;
        this.spotlightEl = null;
        this.cardEl = null;
        this._touchStartX = null;
        this._touchStartY = null;

        this._onReposition = () => {
            if (this.isActive) this._positionActiveStep();
        };
        this._onKeyDown = (e) => {
            if (!this.isActive) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                if (this.tocOpen) {
                    this.tocOpen = false;
                    this._renderCard();
                } else {
                    this.stop(false);
                }
            } else if (e.key === 'Tab' && this.cardEl) {
                const focusables = Array.from(this.cardEl.querySelectorAll('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null);
                if (focusables.length > 0) {
                    const first = focusables[0];
                    const last = focusables[focusables.length - 1];
                    if (e.shiftKey && (!this.cardEl.contains(document.activeElement) || document.activeElement === first)) {
                        e.preventDefault();
                        last.focus();
                    } else if (!e.shiftKey && (!this.cardEl.contains(document.activeElement) || document.activeElement === last)) {
                        e.preventDefault();
                        first.focus();
                    }
                }
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.next();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.prev();
            } else if (this.mode === 'app' && e.key.toLowerCase() === 't' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                const tag = document.activeElement?.tagName?.toLowerCase();
                if (tag !== 'input' && tag !== 'textarea') {
                    e.preventDefault();
                    this.tocOpen = !this.tocOpen;
                    this._renderCard();
                }
            }
        };
    }

    async start(startIndex = 0) {
        if (this.steps.length === 0) return;
        stopAnyActiveTour();
        this.stop(false, { silent: true });

        activeTourInstance = this;
        this.isActive = true;
        this._stepToken += 1;
        this.tocOpen = false;
        this.visitedSteps.clear();
        this.currentIndex = Math.max(0, Math.min(this.steps.length - 1, startIndex));

        // Close any open mobile sidebar drawer so spotlight targets on screen are unobstructed
        document.getElementById('os-sidebar')?.classList.remove('mobile-open');
        document.getElementById('os-sidebar-backdrop')?.classList.remove('open');

        this.layerEl = document.createElement('div');
        this.layerEl.id = 'lobey-tour-root';
        this.layerEl.className = 'lobey-tour-layer';
        this.layerEl.innerHTML = `
            <div class="lobey-tour-backdrop" id="lobey-tour-backdrop"></div>
            <div class="lobey-tour-spotlight" id="lobey-tour-spotlight" aria-hidden="true"></div>
            <div class="lobey-tour-card ${this.mode === 'page' ? 'lobey-tour-card-compact is-page-tour' : ''}" id="lobey-tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-step-title"></div>
        `;
        document.body.appendChild(this.layerEl);

        this.spotlightEl = this.layerEl.querySelector('#lobey-tour-spotlight');
        this.cardEl = this.layerEl.querySelector('#lobey-tour-card');

        this.layerEl.querySelector('#lobey-tour-backdrop')?.addEventListener('click', () => this.stop(false));

        // Allow smooth manual wheel scrolling of the sidebar while the tour spotlight is open
        this.layerEl.querySelector('#lobey-tour-backdrop')?.addEventListener('wheel', (e) => {
            const sbNav = document.getElementById('os-sb-nav');
            if (!sbNav) return;
            const rect = sbNav.getBoundingClientRect();
            if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
                sbNav.scrollTop += e.deltaY;
                this._positionActiveStep();
            }
        }, { passive: true });

        // Touch swipe left/right on tour card for mobile navigation
        this.cardEl.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            this._touchStartX = e.touches[0].clientX;
            this._touchStartY = e.touches[0].clientY;
        }, { passive: true });
        this.cardEl.addEventListener('touchend', (e) => {
            if (this._touchStartX === null || this.tocOpen) {
                this._touchStartX = null;
                this._touchStartY = null;
                return;
            }
            const t = e.changedTouches?.[0];
            if (!t) return;
            const dx = t.clientX - this._touchStartX;
            const dy = t.clientY - this._touchStartY;
            this._touchStartX = null;
            this._touchStartY = null;
            if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                if (dx < 0) this.next();
                else this.prev();
            }
        }, { passive: true });

        window.addEventListener('resize', this._onReposition);
        window.addEventListener('scroll', this._onReposition, true);
        window.visualViewport?.addEventListener('resize', this._onReposition);
        window.visualViewport?.addEventListener('scroll', this._onReposition);
        document.addEventListener('keydown', this._onKeyDown);

        await this._showStep(this.currentIndex);
    }

    async goTo(index) {
        if (!this.isActive) return;
        const clamped = Math.max(0, Math.min(this.steps.length - 1, index));
        this.currentIndex = clamped;
        this.tocOpen = false;
        await this._showStep(this.currentIndex);
    }

    async next() {
        if (!this.isActive) return;
        if (this.currentIndex >= this.steps.length - 1) {
            this.stop(true);
            return;
        }
        this.currentIndex += 1;
        this.tocOpen = false;
        await this._showStep(this.currentIndex);
    }

    async prev() {
        if (!this.isActive || this.currentIndex <= 0) return;
        this.currentIndex -= 1;
        this.tocOpen = false;
        await this._showStep(this.currentIndex);
    }

    stop(completed = false, { silent = false } = {}) {
        if (!this.isActive) return;
        this.isActive = false;
        this._stepToken += 1;
        if (activeTourInstance === this) activeTourInstance = null;
        window.removeEventListener('resize', this._onReposition);
        window.removeEventListener('scroll', this._onReposition, true);
        window.visualViewport?.removeEventListener('resize', this._onReposition);
        window.visualViewport?.removeEventListener('scroll', this._onReposition);
        document.removeEventListener('keydown', this._onKeyDown);
        this.layerEl?.remove();
        this.layerEl = null;
        this.spotlightEl = null;
        this.cardEl = null;

        if (!silent) {
            if (completed) this.onFinish?.();
            else this.onSkip?.();
        }
    }

    _isElementActuallyVisible(el) {
        if (!el || !el.isConnected) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) {
            return false;
        }
        const sidebar = el.closest('.os-sidebar');
        if (sidebar) {
            const sbStyle = window.getComputedStyle(sidebar);
            if (sbStyle.display === 'none' || sbStyle.visibility === 'hidden') return false;
            if (window.innerWidth < 992 && !sidebar.classList.contains('mobile-open')) {
                return false;
            }
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const vw = window.visualViewport?.width || window.innerWidth;
        if (rect.right <= 2 || rect.left >= vw - 2) return false;
        return true;
    }

    _scrollContainerForTarget(targetEl) {
        const sbNav = targetEl.closest('.os-sb-nav');
        if (sbNav && sbNav.scrollHeight > sbNav.clientHeight + 2) {
            const navRect = sbNav.getBoundingClientRect();
            const elRect = targetEl.getBoundingClientRect();
            const isFullyInNav = elRect.top >= navRect.top + 10 && elRect.bottom <= navRect.bottom - 10;
            if (!isFullyInNav) {
                const desiredTop = sbNav.scrollTop + (elRect.top - navRect.top) - (navRect.height / 2) + (elRect.height / 2);
                const clampedTop = Math.max(0, Math.min(sbNav.scrollHeight - sbNav.clientHeight, desiredTop));
                sbNav.scrollTo({ top: clampedTop, behavior: 'smooth' });
                return true;
            }
            return false;
        }

        if (targetEl.id === 'os-sidebar') {
            const innerNav = targetEl.querySelector('.os-sb-nav');
            if (innerNav && innerNav.scrollTop > 0) {
                innerNav.scrollTo({ top: 0, behavior: 'smooth' });
                return true;
            }
        }

        return false;
    }

    _isFixedPosition(el) {
        let cur = el;
        while (cur && cur !== document.body && cur !== document.documentElement) {
            const pos = window.getComputedStyle(cur).position;
            if (pos === 'fixed' || pos === 'sticky') return true;
            cur = cur.parentElement;
        }
        return false;
    }

    _resolveTarget(step) {
        if (!step?.target) return null;
        const selectors = Array.isArray(step.target) ? step.target : [step.target];
        for (const sel of selectors) {
            try {
                const matches = document.querySelectorAll(sel);
                for (const el of matches) {
                    if (this._isElementActuallyVisible(el)) {
                        return el;
                    }
                }
            } catch {
                // Ignore invalid CSS selector syntax safely
            }
        }
        return null;
    }

    async _showStep(idx) {
        const step = this.steps[idx];
        if (!step || !this.cardEl || !this.isActive) return;
        const token = ++this._stepToken;

        this.visitedSteps.add(idx);

        if (typeof step.onBeforeEnter === 'function') {
            await step.onBeforeEnter();
            if (!this.isActive || this._stepToken !== token) return;
        }

        const targetEl = this._resolveTarget(step);
        if (targetEl) {
            const scrolledSidebar = this._scrollContainerForTarget(targetEl);
            if (scrolledSidebar) {
                const startTs = performance.now();
                await new Promise((resolve) => {
                    const tick = (now) => {
                        if (!this.isActive || this._stepToken !== token) return resolve();
                        this._positionActiveStep();
                        if (now - startTs < 280) requestAnimationFrame(tick);
                        else resolve();
                    };
                    requestAnimationFrame(tick);
                });
            } else if (!this._isFixedPosition(targetEl)) {
                const vw = window.visualViewport?.width || window.innerWidth;
                const vh = window.visualViewport?.height || window.innerHeight;
                const rect = targetEl.getBoundingClientRect();
                const topbarH = document.querySelector('.os-topbar')?.getBoundingClientRect().height || 56;

                if (vw < 768) {
                    const desiredTop = topbarH + 18;
                    const deltaY = rect.top - desiredTop;
                    if (Math.abs(deltaY) > 12) {
                        window.scrollBy({ top: deltaY, behavior: 'smooth' });
                        await new Promise((r) => setTimeout(r, 280));
                    }
                } else {
                    const inSafeView = rect.top >= topbarH + 12 && rect.bottom <= vh - 80;
                    if (!inSafeView) {
                        try {
                            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
                        } catch {
                            targetEl.scrollIntoView();
                        }
                        await new Promise((r) => setTimeout(r, 220));
                    }
                }
            }
        }

        if (!this.isActive || this._stepToken !== token || !this.cardEl) return;
        this._renderCard();
        this.cardEl?.querySelector('#tour-next-btn')?.focus({ preventScroll: true });
    }

    _renderCard() {
        const idx = this.currentIndex;
        const step = this.steps[idx];
        if (!step || !this.cardEl) return;

        const isFirst = idx === 0;
        const isLast = idx === this.steps.length - 1;
        const pct = Math.round(((idx + 1) / this.steps.length) * 100);
        const highlights = Array.isArray(step.highlights) ? step.highlights : [];

        // --------------------------------------------------------------------
        // COMPACT PAGE TOUR VARIANT
        // --------------------------------------------------------------------
        if (this.mode === 'page') {
            this.cardEl.innerHTML = `
                <div class="lobey-tour-progress" aria-hidden="true">
                    <div class="lobey-tour-progress-fill" style="width:${pct}%;"></div>
                </div>

                <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                    <div class="d-flex align-items-center gap-2 min-w-0 flex-wrap">
                        <span class="lobey-pill text-white text-truncate" style="font-size:0.68rem;">${escapeHtml(this.pageTitle || step.chapter || 'Page Guide')}</span>
                        <span class="text-subtle-ink font-mono-subtle flex-shrink-0" style="font-size:0.7rem;">${idx + 1} / ${this.steps.length}</span>
                        ${step.iconOnly ? `
                            <span class="lobey-tour-badge-icononly">
                                ${renderIcon('mouse-pointer', { size: 10 })}
                                <span>Icon Control</span>
                            </span>
                        ` : ''}
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                        <button type="button" id="tour-skip-btn" class="lobey-tour-mini-btn" aria-label="Close page guide" title="Exit guide (Esc)">
                            ${renderIcon('x', { size: 13 })}
                        </button>
                    </div>
                </div>

                <div class="d-flex align-items-start gap-2 mb-2 mt-1">
                    ${step.icon ? `
                        <div class="lobey-tour-icon flex-shrink-0" style="width:34px;height:34px;">
                            ${renderIcon(step.icon, { size: 16 })}
                        </div>
                    ` : ''}
                    <div class="min-w-0 flex-grow-1">
                        <h4 class="font-editorial text-white mb-1" id="tour-step-title" style="font-size:1.02rem;line-height:1.24;">${escapeHtml(step.title)}</h4>
                        <p class="small text-muted-ink mb-0" style="line-height:1.52;font-size:0.8rem;">${escapeHtml(step.description)}</p>
                    </div>
                </div>

                ${step.configNotice ? `
                    <div class="lobey-tour-config-box">
                        <span class="lobey-tour-config-tag">Config</span>
                        <span>${escapeHtml(step.configNotice)}</span>
                    </div>
                ` : ''}

                ${highlights.length > 0 ? `
                    <ul class="lobey-tour-highlights mt-2">
                        ${highlights.map((h) => `
                            <li style="font-size:0.77rem;line-height:1.45;">
                                <span class="lobey-tour-bullet" aria-hidden="true">${renderIcon('check-circle', { size: 12 })}</span>
                                <span>${escapeHtml(h)}</span>
                            </li>
                        `).join('')}
                    </ul>
                ` : ''}

                ${step.tip ? `
                    <div class="lobey-tour-tip mt-2" style="font-size:0.74rem;padding:0.48rem 0.65rem;">
                        <span class="text-white flex-shrink-0">${renderIcon('sparkles', { size: 12 })}</span>
                        <span><strong class="text-white">Pro tip:</strong> ${escapeHtml(step.tip)}</span>
                    </div>
                ` : ''}

                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 mt-2 border-top border-secondary border-opacity-25">
                    <div class="d-flex align-items-center gap-2">
                        ${step.route && typeof this.navigateTo === 'function' ? `
                            <button type="button" id="tour-open-route-btn" class="btn btn-ghost-minimal btn-sm px-2 d-inline-flex align-items-center gap-1" style="font-size:0.72rem;">
                                <span>${escapeHtml(step.routeLabel || 'Open')}</span>
                                ${renderIcon('arrow-up-right', { size: 12 })}
                            </button>
                        ` : `
                            <span class="text-subtle-ink d-none d-sm-inline" style="font-size:0.68rem;">
                                \u2190 / \u2192 keys to navigate
                            </span>
                        `}
                    </div>
                    <div class="d-flex align-items-center gap-2 ms-auto">
                        ${!isFirst ? `
                            <button type="button" id="tour-prev-btn" class="btn btn-ghost-minimal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1" style="font-size:0.75rem;">
                                ${renderIcon('arrow-left', { size: 12 })}
                                <span>Back</span>
                            </button>
                        ` : ''}
                        <button type="button" id="tour-next-btn" class="btn btn-primary-minimal btn-sm px-3 py-1 d-inline-flex align-items-center gap-1" style="font-size:0.75rem;">
                            <span>${isLast ? 'Finish Guide' : 'Next'}</span>
                            ${!isLast ? renderIcon('arrow-right', { size: 13 }) : renderIcon('check-circle', { size: 13 })}
                        </button>
                    </div>
                </div>
            `;

            this.cardEl.querySelector('#tour-skip-btn')?.addEventListener('click', () => this.stop(false));
            this.cardEl.querySelector('#tour-open-route-btn')?.addEventListener('click', () => {
                const targetRoute = step.route;
                this.stop(false, { silent: true });
                this.navigateTo?.(targetRoute);
            });
            this.cardEl.querySelector('#tour-prev-btn')?.addEventListener('click', () => this.prev());
            this.cardEl.querySelector('#tour-next-btn')?.addEventListener('click', () => this.next());

            this._positionActiveStep();
            requestAnimationFrame(() => {
                if (this.isActive) this._positionActiveStep();
            });
            return;
        }

        // --------------------------------------------------------------------
        // FULL APP TOUR VARIANT WITH CHAPTER TOC
        // --------------------------------------------------------------------
        const chapters = [];
        const chapMap = new Map();
        this.steps.forEach((s, i) => {
            const ch = s.chapter || 'Workspace Guide';
            if (!chapMap.has(ch)) {
                const entry = { name: ch, items: [] };
                chapMap.set(ch, entry);
                chapters.push(entry);
            }
            chapMap.get(ch).items.push({ step: s, index: i });
        });

        this.cardEl.innerHTML = `
            <div class="lobey-tour-progress" aria-hidden="true">
                <div class="lobey-tour-progress-fill" style="width:${pct}%;"></div>
            </div>

            <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                <div class="d-flex align-items-center gap-2 min-w-0">
                    ${step.chapter ? `<span class="lobey-pill text-white text-truncate" style="font-size:0.68rem;">${escapeHtml(step.chapter)}</span>` : ''}
                    <span class="text-subtle-ink font-mono-subtle flex-shrink-0" style="font-size:0.7rem;">${idx + 1} / ${this.steps.length}</span>
                </div>
                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                    <button type="button" id="tour-toc-btn" class="lobey-tour-mini-btn ${this.tocOpen ? 'active' : ''}" aria-expanded="${this.tocOpen ? 'true' : 'false'}" title="Browse all chapters (T)">
                        ${renderIcon('list-checks', { size: 13 })}
                        <span>Chapters</span>
                    </button>
                    <button type="button" id="tour-skip-btn" class="lobey-tour-mini-btn" aria-label="Close tour" title="Exit tour (Esc)">
                        ${renderIcon('x', { size: 13 })}
                    </button>
                </div>
            </div>

            ${this.tocOpen ? `
                <h3 class="visually-hidden" id="tour-step-title">Tour Chapters</h3>
                <div class="lobey-tour-toc" role="navigation" aria-label="Tour chapters">
                    ${chapters.map((ch) => `
                        <div class="lobey-tour-toc-group">
                            <div class="lobey-tour-toc-label">${escapeHtml(ch.name)}</div>
                            ${ch.items.map(({ step: s, index: i }) => {
                                const isCur = i === idx;
                                const isVisited = this.visitedSteps.has(i) && !isCur;
                                return `
                                    <button type="button" class="lobey-tour-toc-item ${isCur ? 'is-current' : ''}" data-tour-jump="${i}">
                                        <span class="lobey-tour-toc-num">${i + 1}</span>
                                        <span class="flex-grow-1 text-truncate text-start">${escapeHtml(s.title)}</span>
                                        ${isCur
                                            ? `<span class="lobey-pill text-white" style="font-size:0.62rem;padding:0.08rem 0.4rem;">Now</span>`
                                            : (isVisited ? `<span class="text-success">${renderIcon('check-circle', { size: 13 })}</span>` : '')}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    `).join('')}
                </div>
            ` : `
                <div class="d-flex align-items-start gap-3 mb-2 mt-1">
                    ${step.icon ? `
                        <div class="lobey-tour-icon flex-shrink-0">
                            ${renderIcon(step.icon, { size: 18 })}
                        </div>
                    ` : ''}
                    <div class="min-w-0 flex-grow-1">
                        <h3 class="font-editorial h4 text-white mb-1" id="tour-step-title" style="line-height:1.2;">${escapeHtml(step.title)}</h3>
                        <p class="small text-muted-ink mb-0" style="line-height:1.56;">${escapeHtml(step.description)}</p>
                    </div>
                </div>

                ${highlights.length > 0 ? `
                    <ul class="lobey-tour-highlights">
                        ${highlights.map((h) => `
                            <li>
                                <span class="lobey-tour-bullet" aria-hidden="true">${renderIcon('check-circle', { size: 13 })}</span>
                                <span>${escapeHtml(h)}</span>
                            </li>
                        `).join('')}
                    </ul>
                ` : ''}

                ${step.tip ? `
                    <div class="lobey-tour-tip">
                        <span class="text-white flex-shrink-0">${renderIcon('sparkles', { size: 13 })}</span>
                        <span><strong class="text-white">Pro tip:</strong> ${escapeHtml(step.tip)}</span>
                    </div>
                ` : ''}
            `}

            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-3 mt-3 border-top border-secondary border-opacity-25">
                <div class="d-flex align-items-center gap-2">
                    ${step.route && typeof this.navigateTo === 'function' ? `
                        <button type="button" id="tour-open-route-btn" class="btn btn-ghost-minimal btn-sm px-2 d-inline-flex align-items-center gap-1" style="font-size:0.75rem;">
                            <span>${escapeHtml(step.routeLabel || 'Open App')}</span>
                            ${renderIcon('arrow-up-right', { size: 13 })}
                        </button>
                    ` : `
                        <span class="text-subtle-ink d-none d-sm-inline" style="font-size:0.7rem;">
                            \u2190 / \u2192 keys \u00b7 T for chapters
                        </span>
                    `}
                </div>
                <div class="d-flex align-items-center gap-2 ms-auto">
                    ${!isFirst ? `
                        <button type="button" id="tour-prev-btn" class="btn btn-ghost-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                            ${renderIcon('arrow-left', { size: 13 })}
                            <span>Back</span>
                        </button>
                    ` : ''}
                    <button type="button" id="tour-next-btn" class="btn btn-primary-minimal btn-sm px-3 d-inline-flex align-items-center gap-1">
                        <span>${isLast ? 'Finish Tour' : 'Next'}</span>
                        ${!isLast ? renderIcon('arrow-right', { size: 14 }) : renderIcon('check-circle', { size: 14 })}
                    </button>
                </div>
            </div>
        `;

        this.cardEl.querySelector('#tour-skip-btn')?.addEventListener('click', () => this.stop(false));
        this.cardEl.querySelector('#tour-toc-btn')?.addEventListener('click', () => {
            this.tocOpen = !this.tocOpen;
            this._renderCard();
        });
        this.cardEl.querySelectorAll('[data-tour-jump]').forEach((btn) => {
            btn.addEventListener('click', () => this.goTo(Number(btn.dataset.tourJump)));
        });
        this.cardEl.querySelector('#tour-open-route-btn')?.addEventListener('click', () => {
            const targetRoute = step.route;
            this.stop(false, { silent: true });
            this.navigateTo?.(targetRoute);
            toast.info('Opened workspace', `Jumped directly to ${step.title}. Replay anytime via Take a Tour.`);
        });
        this.cardEl.querySelector('#tour-prev-btn')?.addEventListener('click', () => this.prev());
        this.cardEl.querySelector('#tour-next-btn')?.addEventListener('click', () => this.next());

        this._positionActiveStep();
        requestAnimationFrame(() => {
            if (this.isActive) this._positionActiveStep();
        });
    }

    _positionActiveStep() {
        if (!this.isActive || !this.cardEl || !this.spotlightEl) return;
        const step = this.steps[this.currentIndex];
        const targetEl = this._resolveTarget(step);
        const backdrop = this.layerEl?.querySelector('#lobey-tour-backdrop');
        const vw = Math.round(window.visualViewport?.width || window.innerWidth);
        const vh = Math.round(window.visualViewport?.height || window.innerHeight);
        const isMobile = vw < 768;
        const margin = isMobile ? 12 : 16;
        const isCompact = this.mode === 'page';

        this.cardEl.style.transform = 'none';
        this.cardEl.style.right = 'auto';
        this.cardEl.style.bottom = 'auto';

        if (targetEl) {
            const rect = targetEl.getBoundingClientRect();
            const pad = isMobile ? 5 : 6;
            const sbNav = targetEl.closest('.os-sb-nav');
            let minTop = 2;
            let maxBottom = vh - 2;
            if (sbNav) {
                const navRect = sbNav.getBoundingClientRect();
                minTop = Math.max(2, navRect.top + 2);
                maxBottom = Math.min(vh - 2, navRect.bottom - 2);
            }
            const spotTop = Math.max(minTop, rect.top - pad);
            const spotLeft = Math.max(2, rect.left - pad);
            const spotW = Math.min(vw - spotLeft - 2, rect.width + pad * 2);
            const spotBottom = Math.min(maxBottom, rect.bottom + pad);
            const spotH = Math.max(0, spotBottom - spotTop);

            this.spotlightEl.style.display = 'block';
            this.spotlightEl.style.top = `${Math.round(spotTop)}px`;
            this.spotlightEl.style.left = `${Math.round(spotLeft)}px`;
            this.spotlightEl.style.width = `${Math.max(0, Math.round(spotW))}px`;
            this.spotlightEl.style.height = `${Math.max(0, Math.round(spotH))}px`;
            if (backdrop) backdrop.style.backgroundColor = 'transparent';

            if (isMobile) {
                const gap = 10;
                const tabbarEl = document.querySelector('.os-mobile-tabbar');
                const tabbarH = (tabbarEl && this._isElementActuallyVisible(tabbarEl))
                    ? Math.round(tabbarEl.getBoundingClientRect().height)
                    : 0;
                const isTargetTabbar = Boolean(targetEl.closest('.os-mobile-tabbar') || targetEl.classList.contains('os-mobile-tabbar'));
                const bottomClear = isTargetTabbar ? margin : (tabbarH + margin);

                this.cardEl.style.left = `${margin}px`;
                this.cardEl.style.right = `${margin}px`;
                this.cardEl.style.width = 'auto';

                const spaceBelow = vh - spotBottom - gap - bottomClear;
                const spaceAbove = spotTop - gap - margin;

                this.cardEl.style.maxHeight = `${Math.max(170, vh - margin * 2)}px`;
                const naturalH = Math.round(this.cardEl.getBoundingClientRect().height || (isCompact ? 220 : 260));

                let top;
                let maxH;
                if (isTargetTabbar || (spaceBelow < Math.min(naturalH, 200) && spaceAbove > spaceBelow)) {
                    maxH = Math.max(160, Math.floor(spaceAbove));
                    const actualH = Math.min(naturalH, maxH);
                    top = Math.max(margin, Math.round(spotTop - gap - actualH));
                } else {
                    maxH = Math.max(160, Math.floor(spaceBelow));
                    top = Math.round(spotBottom + gap);
                    if (top + Math.min(naturalH, maxH) > vh - bottomClear) {
                        top = Math.max(margin, vh - bottomClear - Math.min(naturalH, maxH));
                    }
                }

                this.cardEl.style.maxHeight = `${maxH}px`;
                this.cardEl.style.top = `${Math.max(margin, top)}px`;
                this.cardEl.style.bottom = 'auto';
                return;
            }

            this.cardEl.style.width = '';
            this.cardEl.style.maxHeight = `calc(100dvh - ${margin * 2}px)`;

            const cardRect = this.cardEl.getBoundingClientRect();
            const defaultCardW = isCompact ? 380 : 440;
            const defaultCardH = isCompact ? 240 : 320;
            const cardW = Math.min(cardRect.width || defaultCardW, vw - margin * 2);
            const cardH = Math.min(cardRect.height || defaultCardH, vh - margin * 2);
            const gap = 16;

            let top = null;
            let left = null;

            if (rect.left < 320 && rect.right + gap + cardW <= vw - margin) {
                left = rect.right + gap;
                top = rect.top + (rect.height - cardH) / 2;
            } else if (rect.bottom + gap + cardH <= vh - margin) {
                top = rect.bottom + gap;
                left = rect.left + (rect.width - cardW) / 2;
            } else if (rect.top - gap - cardH >= margin) {
                top = rect.top - gap - cardH;
                left = rect.left + (rect.width - cardW) / 2;
            } else if (rect.right + gap + cardW <= vw - margin) {
                left = rect.right + gap;
                top = rect.top;
            } else if (rect.left - gap - cardW >= margin) {
                left = rect.left - gap - cardW;
                top = rect.top;
            } else {
                top = (vh - cardH) / 2;
                left = (vw - cardW) / 2;
            }

            top = Math.max(margin, Math.min(vh - cardH - margin, top));
            left = Math.max(margin, Math.min(vw - cardW - margin, left));

            this.cardEl.style.top = `${Math.round(top)}px`;
            this.cardEl.style.left = `${Math.round(left)}px`;
        } else {
            this.spotlightEl.style.display = 'none';
            if (backdrop) backdrop.style.backgroundColor = 'rgba(0, 0, 0, 0.74)';

            if (isMobile) {
                const availH = Math.max(200, vh - margin * 2);
                this.cardEl.style.left = `${margin}px`;
                this.cardEl.style.right = `${margin}px`;
                this.cardEl.style.width = 'auto';
                this.cardEl.style.maxHeight = `${availH}px`;
                const cardH = Math.min(this.cardEl.getBoundingClientRect().height || availH, availH);
                const top = Math.max(margin, Math.round((vh - cardH) / 2));
                this.cardEl.style.top = `${top}px`;
                this.cardEl.style.bottom = 'auto';
            } else {
                this.cardEl.style.width = '';
                this.cardEl.style.maxHeight = `calc(100dvh - ${margin * 2}px)`;
                const cardRect = this.cardEl.getBoundingClientRect();
                const cardW = Math.min(cardRect.width || (isCompact ? 380 : 440), vw - margin * 2);
                const cardH = Math.min(cardRect.height || (isCompact ? 240 : 360), vh - margin * 2);
                const top = Math.max(margin, Math.round((vh - cardH) / 2));
                const left = Math.max(margin, Math.round((vw - cardW) / 2));
                this.cardEl.style.top = `${top}px`;
                this.cardEl.style.left = `${left}px`;
            }
        }
    }
}

/**
 * Optimized, Simple, Role-Aware Lobey OS Workspace Tour
 * Covers the OS foundation, active curriculum, installed apps, and administrative controls.
 */
export function startLobeyOsTour({ tenant, operator, apps = [], navigateTo }) {
    const role = String(operator?.role || 'teacher');
    const isAdmin = ['school_owner', 'principal', 'platform_superadmin'].includes(role);
    const hasRoute = (route) => {
        if (!Array.isArray(apps) || apps.length === 0) return true;
        return apps.some((a) => String(a.href || '').split('?')[0] === route);
    };

    const currName = tenant?.curriculum?.name || 'Configured Curriculum';
    const currency = tenant?.plan?.currency || 'NGN';
    const planName = tenant?.plan?.name || 'Active';
    const isCompactViewport = window.innerWidth < 992;

    const steps = [
        // --------------------------------------------------------------------
        // CHAPTER 1: OS WORKSPACE & OFFLINE ARCHITECTURE
        // --------------------------------------------------------------------
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'school',
            target: null,
            title: `Welcome to ${tenant?.school_name || 'Lobey OS'}`,
            description: `A fast, calm operating system running locally on your device (${tenant?.subdomain || 'workspace'}.lobey.app) with zero internet dependency.`,
            highlights: [
                `Active curriculum: ${currName} with automated grading scales and termly broadsheets.`,
                '0ms local storage in IndexedDB \u2014 admit students, enter grades, and issue receipts offline.'
            ],
            tip: isCompactViewport
                ? 'Swipe left or tap Next to navigate steps. Replay anytime via the help button.'
                : 'Use Arrow keys (\u2190 / \u2192) to navigate, or press T to open the chapter index.'
        },
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'compass',
            target: isCompactViewport
                ? ['#os-home-search-bar', '#os-mobile-nav-btn', '#os-sysnav-trigger']
                : ['#os-home-search-bar', '#os-sysnav-trigger', '#os-mobile-nav-btn'],
            title: 'System Navigator & Universal Command (Ctrl+K)',
            description: 'Your central command center for jumping across apps and finding cached students in milliseconds.',
            highlights: [
                'Instant search across all installed school modules, settings, and utilities.',
                'Search students by name or admission number offline with instant results.'
            ],
            tip: isCompactViewport ? 'Tap Search above anytime to find apps and students.' : 'Press Ctrl+K (Cmd+K on Mac) from any screen to open the command palette.'
        },
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'plus',
            target: ['#os-menu-workspace-btn'],
            title: 'Quick Create & Actions Menu (+)',
            description: 'An icon-only action button in the topbar for your most frequent daily operations.',
            highlights: [
                'Enroll students, record tuition receipts, or enter grades in 1 click without navigating away.',
                'Filters available tasks automatically based on your active role permissions.'
            ],
            tip: 'Tap + from anywhere to start a new task in one tap.'
        },
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'wifi',
            target: ['#tenant-sync-slot'],
            title: 'Live Connectivity, Thinking Orbs & Sync',
            description: 'Always know your connection status with animated status indicators and offline safeguards.',
            highlights: [
                'Reflects live network state, background sync batches, and queued changes.',
                'One-tap "Sync Now" flushes local writes to MySQL safely whenever connectivity returns.'
            ],
            tip: 'Open the sync drawer anytime to inspect pending offline mutations and last sync time.'
        },
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'menu',
            target: isCompactViewport ? ['#os-sidebar-toggle'] : ['#os-sidebar', '#os-sidebar-toggle'],
            title: isCompactViewport ? 'Slide-Out Navigation Drawer' : 'Collapsible Navigation Sidebar',
            description: isCompactViewport
                ? 'Tap this top-left menu icon to slide out all School Apps, System Studio, and Tour options.'
                : 'All your apps and studio tools are grouped cleanly into Launcher, School Apps, and System & Studio.',
            highlights: [
                'Collapses on desktop to a slim icon rail to maximize room for broadsheets and rosters.',
                'Full touch-friendly drawer on mobile with safe-area spacing.'
            ],
            tip: 'Click the top-left menu icon anytime to expand or collapse the sidebar.'
        },
        {
            chapter: '1 \u00b7 OS Workspace',
            icon: 'dock',
            target: isCompactViewport ? ['.os-mobile-tabbar', '.os-dock'] : ['.os-dock', '.os-mobile-tabbar'],
            title: isCompactViewport ? 'Bottom Mobile Tab Bar' : 'Quick-Switch App Dock & Mobile Tabs',
            description: isCompactViewport
                ? 'Your thumb-friendly bottom bar pinned for one-tap switching between core workspaces.'
                : 'Instant one-tap app switching tailored automatically to your display size.',
            highlights: [
                'Jump straight between All Apps, Academics, Bursary/Directory, and the System Navigator.',
                'Respects mobile notch and gesture insets so controls never collide.'
            ],
            tip: 'Customize your layout between Both, Dock Only, or Sidebar Only in Account \u2192 Preferences.'
        },

        // --------------------------------------------------------------------
        // CHAPTER 2: CORE SCHOOL OPERATIONS & ACADEMICS
        // --------------------------------------------------------------------
        {
            chapter: '2 \u00b7 School Operations',
            icon: 'app-launcher',
            target: ['.os-app-grid', '#os-dock-apps-btn'],
            title: 'Role-Filtered App Launcher & Telemetry',
            description: 'Your calm OS home showing local telemetry alongside the school apps permitted for your role.',
            highlights: [
                'Telemetry cards display active students, class arms, and sync health directly from IndexedDB.',
                'Clean separation between everyday School Apps and administrative System & Studio tools.'
            ],
            tip: 'You can set any app as your default landing screen in Profile Setup \u2192 Preferences.'
        },
        ...(hasRoute('/overview') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'analytics',
            target: ['a[data-nav-route="/overview"]', '.os-app-tile[href="/overview"]', 'a[href="/overview"]'],
            route: '/overview',
            routeLabel: 'Open Analytics',
            title: 'Executive Analytics Dashboard',
            description: 'Real-time school performance metrics computed from local records with instant offline loading.',
            highlights: [
                '4 KPI cards tracking student enrollment, attendance rates, fee collection, and mastery.',
                'Interactive attendance and fee collection trends with zero server latency.'
            ],
            tip: 'Principals and school owners can set Executive Analytics as their starting screen.'
        }] : []),
        ...(hasRoute('/directory') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'directory',
            target: ['a[data-nav-route="/directory"]', '.os-app-tile[href="/directory"]', 'a[href="/directory"]'],
            route: '/directory',
            routeLabel: 'Open Directory',
            title: 'Students & Class Directory',
            description: 'Your authoritative student registry with instant search, guardian records, and quick billing.',
            highlights: [
                'Admit new students offline with auto-generated admission numbers, arm placement, and guardians.',
                '0ms search and filter across hundreds of students by name or class arm.'
            ],
            tip: 'Use Data & Sync Inspector to bulk-import an entire CSV student roster in one step.'
        }] : []),
        ...(hasRoute('/sections') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'sections',
            target: ['a[data-nav-route="/sections"]', '.os-app-tile[href="/sections"]', 'a[href="/sections"]'],
            route: '/sections',
            routeLabel: 'Open Sections',
            title: 'Sections, Class Arms & Batch Promotions',
            description: 'Design school levels (Nursery, Primary, Secondary) and advance cohorts at year-end.',
            highlights: [
                'Configure class arms with seat capacity tracking and compulsory subject rules.',
                'Run safe batch promotions at session-end, advancing entire cohorts with historical archives intact.'
            ],
            tip: 'Configure your class arms here first so Academics and Report Cards map cleanly.'
        }] : []),
        ...(hasRoute('/academics') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'academics',
            target: ['a[data-nav-route="/academics"]', '.os-app-tile[href="/academics"]', 'a[href="/academics"]'],
            route: '/academics',
            routeLabel: 'Open Academics',
            title: 'Academics, Attendance & Gradebook',
            description: 'Offline continuous assessment (CA), exam scoring, and daily attendance roll call.',
            highlights: [
                'Weighted CA and Exam score columns auto-configured to your active curriculum.',
                'Daily roll call with Present, Late, and Absent statuses feeding report cards.'
            ],
            tip: 'Teachers with assigned subjects see focused grading rosters automatically enforced by RBAC.'
        }] : []),
        ...(hasRoute('/report-cards') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'report-cards',
            target: ['a[data-nav-route="/report-cards"]', '.os-app-tile[href="/report-cards"]', 'a[href="/report-cards"]'],
            route: '/report-cards',
            routeLabel: 'Open Report Cards',
            title: 'Report Cards & Class Broadsheets',
            description: 'Generate branded A4 termly report cards and ranked class broadsheets completely offline.',
            highlights: [
                'Computes subject totals, class positions, and overall averages from IndexedDB.',
                'Stamps your school crest, attendance summary, and signatory signature automatically.'
            ],
            tip: 'Customize your crest and signature dropzones in System & Studio \u2192 Document Branding.'
        }] : []),
        ...(hasRoute('/cbt') ? [{
            chapter: '2 \u00b7 School Operations',
            icon: 'cbt',
            target: ['a[data-nav-route="/cbt"]', '.os-app-tile[href="/cbt"]', 'a[href="/cbt"]'],
            route: '/cbt',
            routeLabel: 'Open CBT Exams',
            title: 'CBT & Offline Computer Lab Exams',
            description: 'Built specifically for school computer labs with spotty internet or power interruptions.',
            highlights: [
                'Author question banks with randomized question delivery and countdown timers.',
                'Seals exam papers locally into Dexie.js so students never lose answers during power cuts.'
            ],
            tip: 'Students can launch published class CBT exams directly from their mobile or lab browser.'
        }] : []),

        // --------------------------------------------------------------------
        // CHAPTER 3: BURSARY, PAYMENTS & PARENT PORTAL
        // --------------------------------------------------------------------
        ...(hasRoute('/bursary') ? [{
            chapter: '3 \u00b7 Bursary & Finance',
            icon: 'bursary',
            target: ['a[data-nav-route="/bursary"]', '.os-app-tile[href="/bursary"]', 'a[href="/bursary"]'],
            route: '/bursary',
            routeLabel: 'Open Bursary',
            title: 'Bursary & Append-Only Fee Ledger',
            description: `Tamper-evident financial tracking in ${currency} with instant offline receipt generation.`,
            highlights: [
                'Append-only ledger: fee invoices and receipts cannot be silently altered or deleted.',
                'Mint branded thermal or A4 receipts at 0ms offline with unique serials.'
            ],
            tip: 'Bursary permissions (post invoices, issue receipts) are controllable per staff member.'
        }] : []),
        ...(hasRoute('/checkout') ? [{
            chapter: '3 \u00b7 Bursary & Finance',
            icon: 'checkout',
            target: ['a[data-nav-route="/checkout"]', '.os-app-tile[href="/checkout"]', 'a[href="/checkout"]'],
            route: '/checkout',
            routeLabel: 'Open Checkout',
            title: 'Online Payments & Parent Portal',
            description: 'Collect tuition online with automated split payouts and a mobile student/parent portal.',
            highlights: [
                'Paystack split checkout and direct debits credit student ledgers automatically.',
                'Parents signing into your school subdomain get a mobile-first portal for grades and payments.'
            ],
            tip: 'Configure your Paystack or Mono credentials in the Secret Vault inside the App Store.'
        }] : []),

        // --------------------------------------------------------------------
        // CHAPTER 4: ADMINISTRATION, DATA & STUDIO
        // --------------------------------------------------------------------
        ...(hasRoute('/staff') ? [{
            chapter: '4 \u00b7 Admin & Studio',
            icon: 'staff-rbac',
            target: ['a[data-nav-route="/staff"]', '.os-app-tile[href="/staff"]', 'a[href="/staff"]'],
            route: '/staff',
            routeLabel: 'Open Staff & RBAC',
            title: 'Staff Directory, RBAC & Offline PINs',
            description: 'Fine-grained access control enforced across both frontend UI and API mutations.',
            highlights: [
                'Provision Principals, Bursars, Teachers, and Students with unique ID codes.',
                'Issue 4-6 digit Offline Terminal PINs so teachers can share staffroom tablets securely.'
            ],
            tip: 'Use Offline PINs so staff can switch profiles on shared devices in 1 second.'
        }] : []),
        ...(hasRoute('/data-tools') ? [{
            chapter: '4 \u00b7 Admin & Studio',
            icon: 'data-tools',
            target: ['a[data-nav-route="/data-tools"]', '.os-app-tile[href="/data-tools"]', 'a[href="/data-tools"]'],
            route: '/data-tools',
            routeLabel: 'Open Data Tools',
            title: 'Bulk CSV Onboarding & Sync Inspector',
            description: 'Migrate your entire school in minutes and inspect offline sync health.',
            highlights: [
                'Drag-and-drop CSV importer with auto column mapping and duplicate detection.',
                'Sync Health & Outbox Inspector lets admins view queued offline records and retry syncs.'
            ],
            tip: 'Download the built-in Sample CSV template inside Bulk CSV Import to format rosters.'
        }] : []),
        ...(hasRoute('/settings') ? [{
            chapter: '4 \u00b7 Admin & Studio',
            icon: 'website',
            target: ['a[data-nav-route="/settings"]', '.os-app-tile[href^="/settings"]', 'a[href^="/settings"]'],
            route: '/settings',
            routeLabel: 'Open Settings Studio',
            title: 'Controls Suite, Website & Branding',
            description: `Manage school rules, public website (${tenant?.subdomain || 'workspace'}.lobey.app), and ${planName} subscription.`,
            highlights: [
                'Public Website Builder: choose from visual presets and preview live in Desktop/Mobile.',
                'Document Branding: upload your school crest and signatory signature for report cards.'
            ],
            tip: 'Click Fullscreen Preview in Website Builder to inspect your public site before publishing.'
        }] : []),
        ...(hasRoute('/marketplace') ? [{
            chapter: '4 \u00b7 Admin & Studio',
            icon: 'appstore',
            target: ['a[data-nav-route="/marketplace"]', '.os-app-tile[href="/marketplace"]', 'a[href="/marketplace"]'],
            route: '/marketplace',
            routeLabel: 'Open App Store',
            title: 'Lobey App Store & Secret Vault',
            description: 'Modularly expand your school OS with optional apps and vaulted third-party integrations.',
            highlights: [
                'Install or uninstall Bursary Ledger, CBT Exams, and Payment Gateways on demand.',
                'Sensitive API keys and secrets are encrypted at rest with AES-256-GCM.'
            ],
            tip: 'Core modules stay active automatically while add-ons follow your school plan.'
        }] : []),

        // --------------------------------------------------------------------
        // CHAPTER 5: PERSONAL PROFILE, THEMES & TERMINAL SWITCHING
        // --------------------------------------------------------------------
        {
            chapter: '5 \u00b7 Your Account',
            icon: 'user',
            target: ['#os-account-menu-btn', '#switch-user-btn'],
            route: '/profile',
            routeLabel: 'Open Profile Setup',
            title: 'Profile Setup, Themes & Offline PINs',
            description: 'Personalize your workspace, select dark monochrome themes, and switch operators offline.',
            highlights: [
                'Profile Setup: upload your profile photo and manage your Offline PIN in collapsible sections.',
                'Choose from 7 workspace themes (Obsidian, Midnight, Ocean, Forest, Sunset, Rose, and Daylight).'
            ],
            tip: 'Replay this complete guide anytime from the sidebar or the help icon in the topbar.'
        }
    ];

    if (!isAdmin && !hasRoute('/settings')) {
        steps[steps.length - 1].highlights.push(
            'Your role view keeps your workspace focused on everyday school tasks.'
        );
    }

    stopAnyActiveTour();
    const tour = new TourGuide({
        steps,
        navigateTo,
        mode: 'app',
        pageTitle: 'Lobey OS Guide',
        onFinish: async () => {
            await markTourCompleted(tenant?.id);
            toast.success('Complete tour finished', 'You have explored all Lobey OS workspaces. Replay anytime via Guide Me or Ctrl+K.');
        },
        onSkip: async () => {
            await markTourCompleted(tenant?.id);
        }
    });

    const launchTour = () => {
        pendingTourLaunchTimer = null;
        const allCatBtn = document.querySelector('[data-launcher-cat="all"]');
        if (allCatBtn && !allCatBtn.classList.contains('active')) {
            allCatBtn.click();
        }
        tour.start(0);
    };

    if (window.location.pathname !== '/' && typeof navigateTo === 'function') {
        navigateTo('/');
        pendingTourLaunchTimer = setTimeout(launchTour, 260);
    } else {
        launchTour();
    }
    return tour;
}

// ============================================================================
// CONTEXTUAL PAGE TOUR REGISTRY & ENGINE
// Points to icon-only controls and guides users on how to accomplish tasks
// based on their configured curriculum, active sections, role, and currency.
// ============================================================================

export const PAGE_TOUR_REGISTRY = {
    // ------------------------------------------------------------------------
    // 1. HOME LAUNCHER (/)
    // ------------------------------------------------------------------------
    '/': ({ tenant, operator }) => {
        const currName = tenant?.curriculum?.name || 'Standard Curriculum';
        const roleLabel = (operator?.role || 'Staff').replace(/_/g, ' ');
        return [
            {
                target: ['#os-menu-workspace-btn'],
                icon: 'plus',
                iconOnly: true,
                title: 'Quick Create Action Menu (+)',
                description: 'An icon-only action button in the topbar. Tap it from any screen to enroll a student, record a tuition payment, or grade assessments.',
                configNotice: `Permitted actions are filtered automatically for your active role (${roleLabel}).`
            },
            {
                target: ['#os-sysnav-trigger', '#os-home-search-bar'],
                icon: 'search',
                title: 'Universal Search & Navigator',
                description: 'Search across all installed school apps, settings, and student directory records instantly with 0ms offline response.',
                tip: 'Press Ctrl+K (or Cmd+K) anywhere in the app to open the System Navigator instantly.'
            },
            {
                target: ['#os-launcher-more-btn'],
                icon: 'more-horizontal',
                iconOnly: true,
                title: 'Launcher Density & Display Menu (...)',
                description: 'An icon-only button to switch launcher grid density, refresh local cached counters, or access display preferences.'
            },
            {
                target: ['.lobey-subtabs [data-launcher-cat]', '.lobey-subtabs'],
                icon: 'app-launcher',
                title: 'Category Filter Tabs',
                description: 'Filter your home grid between All Apps, everyday School Apps, and administrative System & Studio tools.',
                configNotice: `Curriculum active: ${currName}. Core school apps adapt to your configured school academic terms.`
            },
            {
                target: ['.os-quick-tasks', '.os-quick-task-card'],
                icon: 'clipboard-check',
                title: 'One-Tap Quick Tasks Strip',
                description: 'Pre-mapped shortcut cards for your most common workflows, such as quick student enrollment and attendance roll call.'
            },
            {
                target: ['.lobey-collapse-header'],
                icon: 'chevron-down',
                iconOnly: true,
                title: 'Collapsible Section Chevrons',
                description: 'Click any header chevron or bar to collapse or expand secondary administrative tools and keep your workspace tidy.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 2. ACADEMICS & GRADEBOOK (/academics)
    // ------------------------------------------------------------------------
    '/academics': ({ tenant, operator }) => {
        const curr = tenant?.curriculum || {};
        const currName = curr.name || 'Universal K-12';
        const isTeacher = operator?.role === 'teacher';
        return [
            {
                target: ['.lobey-subtabs [data-acad-tab]', '.lobey-subtabs'],
                icon: 'academics',
                title: 'Academics Subtab Navigation',
                description: 'Switch between Students roster, Class Arms & Subjects management, Continuous Assessment (CA) Gradebook, and Daily Attendance roll call.',
                configNotice: isTeacher
                    ? 'Teachers automatically see their assigned subjects and class arms enforced by RBAC.'
                    : 'Administrators have full visibility across all institutional class arms and subject rosters.'
            },
            {
                target: ['#acad-stu-reset-filter-btn'],
                icon: 'filter',
                iconOnly: true,
                title: 'Clear Filters Icon Button',
                description: 'An icon-only button in the Students tab that clears active search queries, arm filters, and status toggles in one tap.'
            },
            {
                target: ['.acad-stu-menu-btn'],
                icon: 'more-vertical',
                iconOnly: true,
                title: 'Student Row Actions Menu (...)',
                description: 'Click the three-dot icon on any student row to inspect their academic dossier, enter individual subject scores, or print a performance summary.'
            },
            {
                target: ['#assess-actions-menu-btn', '#assess-class-select'],
                icon: 'clipboard-check',
                title: 'Continuous Assessment & Grading Scale',
                description: `Grades calculate in real-time as teachers type, with automated weighted totals feeding directly into report cards.`,
                configNotice: `Active curriculum: ${currName}. Score columns are automatically weighted according to your school grading configuration.`
            },
            {
                target: ['#att-bulk-menu-btn'],
                icon: 'check-circle',
                iconOnly: true,
                title: 'Attendance Bulk Roll Call Menu',
                description: 'An icon-only button in the Daily Attendance tab. Mark the entire class Present, Late, or Absent in 1 click.',
                tip: 'Attendance summaries feed directly into student report cards and the parent portal.'
            },
            {
                target: ['#grid-save-status'],
                icon: 'sync',
                title: '0ms Offline Auto-Save Indicator',
                description: 'Live pill confirming every grade keystroke and attendance tick is sealed into local IndexedDB with zero risk of data loss.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 3. STUDENTS & DIRECTORY (/directory)
    // ------------------------------------------------------------------------
    '/directory': ({ tenant }) => {
        return [
            {
                target: ['#dir-open-enroll-btn', '#dir-add-arm-btn'],
                icon: 'user-plus',
                title: 'Enroll Student & Add Class Arm',
                description: 'Admit students offline with client-generated admission numbers, arm assignment, gender, and emergency guardian contacts.',
                configNotice: 'Admission numbers follow your school convention and map cleanly into Academics, Bursary, and Report Cards.'
            },
            {
                target: ['#dir-clear-filter-btn'],
                icon: 'x',
                iconOnly: true,
                title: 'Reset Directory Filters Icon',
                description: 'An icon-only button to clear class arm dropdowns and search keywords in one tap, returning to the full school roster.'
            },
            {
                target: ['.dir-stu-row-click'],
                icon: 'students',
                title: 'Interactive Student Dossier',
                description: 'Click any student row to slide out their profile with contact info, emergency contacts, medical notes, and direct links to their Fee Ledger.'
            },
            {
                target: ['[data-dir-tab="arms"]'],
                icon: 'layers',
                title: 'Class Arms & Capacity Management',
                description: 'Manage class sections (e.g., JSS 1A, Grade 4 Gold) and monitor enrolled students against classroom seat capacity limits.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 4. REPORT CARDS & BROADSHEETS (/report-cards)
    // ------------------------------------------------------------------------
    '/report-cards': ({ tenant }) => {
        const currName = tenant?.curriculum?.name || 'Standard Curriculum';
        return [
            {
                target: ['#rc-arm', '#rc-year', '#rc-term'],
                icon: 'calendar',
                title: 'Class Arm & Term Selectors',
                description: 'Select the class arm and academic term to generate termly report cards and class broadsheets.',
                configNotice: `Ranked positions, subject averages, and grade letters follow your ${currName} rules.`
            },
            {
                target: ['#rc-view-menu-btn'],
                icon: 'layers',
                title: 'Display Mode: Cards vs Broadsheet',
                description: 'Toggle between Branded A4 Report Cards, Landscape Class Broadsheets, and Subject Grade Analytics.'
            },
            {
                target: ['#rc-print-broadsheet', '#rc-export-broadsheet-csv'],
                icon: 'printer',
                iconOnly: true,
                title: 'Print Broadsheet & Export CSV',
                description: 'Action buttons to print landscape class broadsheets with official crest stamping, or export complete score summaries to CSV.'
            },
            {
                target: ['#rc-save-remarks-btn'],
                icon: 'edit',
                title: 'Teacher & Principal Remarks',
                description: 'Rich-text remark editor allowing Class Teachers and Principals to record qualitative remarks stamped onto final cards.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 5. SECTIONS & PROMOTIONS (/sections)
    // ------------------------------------------------------------------------
    '/sections': ({ tenant }) => {
        const sections = Array.isArray(tenant?.sections) ? tenant.sections : [];
        const secList = sections.map((s) => s.name || s).join(', ') || 'Early Years, Primary, Secondary';
        return [
            {
                target: ['[data-sp-tab="sections"]', '.lobey-subtabs'],
                icon: 'sections',
                title: 'School Sections Architecture',
                description: 'Organize your school hierarchy into formal sections, progression levels, and class arms.',
                configNotice: `Configured sections: ${secList}. Determines student subject rosters and promotion progression rules.`
            },
            {
                target: ['.sp-remove-sec-btn'],
                icon: 'trash',
                iconOnly: true,
                title: 'Remove / Edit Section Arms',
                description: 'Icon-only action buttons to remove, rename, or adjust student capacities on individual section levels.'
            },
            {
                target: ['[data-sp-tab="promotions"]'],
                icon: 'arrow-up-right',
                title: 'Batch Class Promotions',
                description: 'Safely advance entire cohorts to the next class level at academic year-end while preserving complete historical records.'
            },
            {
                target: ['#sp-dryrun-btn'],
                icon: 'sparkles',
                title: 'Promotion Simulation (Dry-Run)',
                description: 'Run a risk-free promotion simulation to review passing vs retained students before applying changes to the database.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 6. BURSARY & FEE LEDGER (/bursary)
    // ------------------------------------------------------------------------
    '/bursary': ({ tenant }) => {
        const currency = tenant?.plan?.currency || 'NGN';
        return [
            {
                target: ['[data-burs-tab]', '.lobey-subtabs'],
                icon: 'bursary',
                title: 'Append-Only Fee Ledgers',
                description: `Tamper-evident accounting in ${currency} where fee invoices (debits) and receipts (credits) cannot be silently deleted or altered.`,
                configNotice: `Currency: ${currency}. Every payment generates an immutable serial number with full audit trails.`
            },
            {
                target: ['#burs-open-mint-btn'],
                icon: 'receipt',
                title: 'Mint Official Offline Receipt',
                description: 'Record student fee payments and issue official branded thermal or A4 receipts at 0ms offline.'
            },
            {
                target: ['#burs-filters-menu-btn'],
                icon: 'filter',
                iconOnly: true,
                title: 'Ledger Filter Menu Icon',
                description: 'An icon-only menu button to filter fee records by payment channel (Cash, Bank Transfer, Paystack) and date range.'
            },
            {
                target: ['#burs-clear-filters-btn'],
                icon: 'x',
                iconOnly: true,
                title: 'Reset Ledger Filters Icon',
                description: 'An icon-only button to clear active ledger search keywords and channel filters in 1 tap.'
            },
            {
                target: ['#bs-export-csv-btn'],
                icon: 'download',
                iconOnly: true,
                title: 'Financial CSV Export Icon',
                description: 'An icon-only button to export student balances, fee invoices, and receipt audit trails to CSV.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 7. FEE CHECKOUT & PAYMENTS (/checkout)
    // ------------------------------------------------------------------------
    '/checkout': ({ tenant }) => {
        const currency = tenant?.plan?.currency || 'NGN';
        return [
            {
                target: ['#paystack-init-btn', '.checkout-container', '.surface-card'],
                icon: 'checkout',
                title: 'Online Settlements & Direct Debits',
                description: `Collect tuition online with automated split settlements in ${currency} flowing directly into your school bank account.`,
                configNotice: 'Connect Paystack or Mono credentials in App Store \u2192 Secret Vault to activate instant online checkout.'
            },
            {
                target: ['.btn-receipt-print', '.official-receipt-wrap'],
                icon: 'receipt',
                title: 'Branded Printable Receipts',
                description: 'Printable receipts stamped with your school crest, student admission number, and verified transaction hash.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 8. CBT & LAB EXAMS (/cbt)
    // ------------------------------------------------------------------------
    '/cbt': () => {
        return [
            {
                target: ['#cbt-create-exam-btn', '.cbt-action-btn'],
                icon: 'cbt',
                title: 'Author Lab Exams & Question Banks',
                description: 'Create Multiple Choice, True/False, and Short Answer exams with randomized questions and countdown timers.',
                configNotice: 'Exams seal into local Dexie.js so students can complete tests offline without fear of internet or power loss.'
            },
            {
                target: ['.cbt-exam-card', '.cbt-paper-card'],
                icon: 'clipboard-check',
                title: 'Instant Scoring & Gradebook Sync',
                description: 'Objective exams are graded automatically on submission and can push scaled scores straight into Academics Continuous Assessment.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 9. STAFF, USERS & RBAC (/staff or /users)
    // ------------------------------------------------------------------------
    '/staff': ({ operator }) => {
        const isAdmin = ['school_owner', 'principal'].includes(operator?.role);
        return [
            {
                target: ['#staff-create-user-btn', '#users-add-btn'],
                icon: 'staff-rbac',
                title: 'Provision Staff & Parent Accounts',
                description: 'Create accounts for Principals, Bursars, Teachers, and Parents with unique user ID codes and role policies.',
                configNotice: isAdmin ? 'You have administrative rights to issue Offline Terminal PINs and assign class arms.' : 'Your permissions are managed by your school administrator.'
            },
            {
                target: ['.staff-row-menu-btn', '.users-row-menu'],
                icon: 'more-vertical',
                iconOnly: true,
                title: 'Staff Member Actions Menu (...)',
                description: 'Click this three-dot icon to issue or reset Offline Terminal PINs, assign teaching subjects, or adjust granular permissions.'
            },
            {
                target: ['[data-staff-tab="pins"]', '[data-staff-tab="roles"]'],
                icon: 'unlock',
                title: 'Offline Terminal PIN Switching',
                description: 'Configure 4-6 digit PINs so multiple teachers can share one staffroom laptop or tablet securely without needing passwords.'
            }
        ];
    },
    '/users': (ctx) => PAGE_TOUR_REGISTRY['/staff'](ctx),

    // ------------------------------------------------------------------------
    // 10. DATA TOOLS & BULK ONBOARDING (/data-tools)
    // ------------------------------------------------------------------------
    '/data-tools': () => {
        return [
            {
                target: ['#dt-file-input', '.dt-dropzone', '.surface-card'],
                icon: 'data-tools',
                title: 'Drag-and-Drop CSV Importer',
                description: 'Onboard hundreds of students in seconds with auto column mapping, duplicate detection, and auto-class arm creation.'
            },
            {
                target: ['#dt-sample-csv-btn'],
                icon: 'download',
                iconOnly: true,
                title: 'Download Sample CSV Template',
                description: 'An icon-only button to download a ready-to-fill spreadsheet formatted with required student columns.'
            },
            {
                target: ['#dt-tab-sync', '.dt-outbox-row'],
                icon: 'sync',
                title: 'Sync Health & Outbox Inspector',
                description: 'Inspect queued offline records, retry failed mutations, and review conflict resolution timestamps.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 11. SYSTEM & STUDIO SETTINGS (/settings)
    // ------------------------------------------------------------------------
    '/settings': ({ tenant }) => {
        const planName = tenant?.plan?.name || 'Active';
        return [
            {
                target: ['.lobey-subtabs [data-tab]', '.lobey-subtabs'],
                icon: 'settings',
                title: 'Studio & Settings Workspaces',
                description: 'Configure Controls Suite, Curricula & Grading, Website Builder, Document Branding, and Plan Subscriptions.',
                configNotice: `Active plan: ${planName}. Configure compulsory subjects and grading boundaries for your school.`
            },
            {
                target: ['#preview-mobile-btn', '#preview-desktop-btn'],
                icon: 'eye',
                iconOnly: true,
                title: 'Website Builder Live Preview Icons',
                description: 'Icon-only buttons to toggle between Desktop and Mobile preview viewports before publishing your public website.'
            },
            {
                target: ['.branding-dropzone', '#crest-upload-zone'],
                icon: 'award',
                title: 'Document Crest & Stationery Stamp',
                description: 'Drag-and-drop your official school crest and signatory signature to brand report cards and receipts automatically.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 12. PROFILE & PERSONAL SETUP (/profile)
    // ------------------------------------------------------------------------
    '/profile': () => {
        return [
            {
                target: ['#profile-avatar-input', '.lobey-operator-avatar'],
                icon: 'user',
                title: 'Profile Photo Dropzone',
                description: 'Upload your profile photo or avatar, stored securely on your device and synced across workspace headers.'
            },
            {
                target: ['.sys-nav-swatch'],
                icon: 'sparkles',
                iconOnly: true,
                title: 'Workspace Theme Swatches',
                description: 'Select from 7 workspace themes (Obsidian, Midnight, Ocean, Forest, Sunset, Rose, and Daylight) with instant preview.'
            },
            {
                target: ['.lobey-subtab[data-menu-layout]', '.lobey-subtabs'],
                icon: 'dock',
                title: 'Workspace Navigation Layout',
                description: 'Customize your layout between Both (Dock + Sidebar), Dock Only, or Sidebar Only navigation.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 13. APP STORE (/marketplace)
    // ------------------------------------------------------------------------
    '/marketplace': ({ tenant }) => {
        const planName = tenant?.plan?.name || 'Active';
        return [
            {
                target: ['.mkt-app-card', '.surface-card'],
                icon: 'appstore',
                title: 'Lobey Modular App Store',
                description: 'Install or remove optional modules like Bursary Ledger, CBT Exams, and Payment Gateways without losing records.',
                configNotice: `Active plan: ${planName}. Add-ons install locally at 0ms and sync with your school instance.`
            },
            {
                target: ['#mkt-vault-btn', '.secret-vault-card'],
                icon: 'lock',
                title: 'Plugin Secret Vault (AES-256-GCM)',
                description: 'Securely vault third-party API keys and webhook secrets encrypted at rest.'
            }
        ];
    },

    // ------------------------------------------------------------------------
    // 14. EXECUTIVE ANALYTICS (/overview)
    // ------------------------------------------------------------------------
    '/overview': ({ tenant }) => {
        return [
            {
                target: ['.overview-kpi-card', '.surface-card'],
                icon: 'analytics',
                title: 'Executive Real-Time KPIs',
                description: 'High-level institutional pulse tracking student enrollment, daily attendance rate, and termly collections directly from IndexedDB.',
                configNotice: `Institution: ${tenant?.school_name || 'School Workspace'}. Loads instantaneously even offline.`
            }
        ];
    }
};

/**
 * Check if the active route has a registered Page Tour Guide
 */
export function hasPageTour(route = '') {
    const norm = String(route || '').split('?')[0];
    return Boolean(PAGE_TOUR_REGISTRY[norm]);
}

/**
 * Launch contextual micro-tour for the current active page
 */
export function startPageTour({ route = window.location.pathname, tenant, operator, navigateTo }) {
    const normRoute = String(route || '/').split('?')[0];
    const generator = PAGE_TOUR_REGISTRY[normRoute] || PAGE_TOUR_REGISTRY['/'];
    if (typeof generator !== 'function') return null;

    const rawSteps = generator({ tenant, operator });
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) return null;

    stopAnyActiveTour();
    const probe = new TourGuide({ steps: [] });

    // Filter steps to those that have an actually visible matching target element in the DOM or have null target
    const resolvedSteps = [];
    for (const step of rawSteps) {
        if (!step.target) {
            resolvedSteps.push(step);
            continue;
        }
        if (probe._resolveTarget(step)) {
            resolvedSteps.push(step);
        }
    }

    const finalSteps = resolvedSteps.length > 0 ? resolvedSteps : rawSteps;

    const routeTitles = {
        '/': 'All Apps & Launcher',
        '/overview': 'Executive Analytics',
        '/directory': 'Students & Directory',
        '/academics': 'Academics & Gradebook',
        '/report-cards': 'Report Cards & Broadsheets',
        '/sections': 'Sections & Promotions',
        '/bursary': 'Bursary & Fee Ledger',
        '/checkout': 'Fee Checkout & Payments',
        '/cbt': 'CBT & Offline Exams',
        '/staff': 'Staff & User Configuration',
        '/users': 'User Configuration Suite',
        '/data-tools': 'Data Tools & Sync',
        '/settings': 'System & Studio',
        '/profile': 'Profile & Preferences',
        '/marketplace': 'Lobey App Store'
    };
    const pageTitle = routeTitles[normRoute] || 'Page Guide';

    const tour = new TourGuide({
        steps: finalSteps,
        navigateTo,
        mode: 'page',
        pageTitle,
        onFinish: async () => {
            await markPageTourCompleted(tenant?.id, normRoute);
            toast.success('Page guide complete', `You've explored the key controls for ${pageTitle}.`);
        },
        onSkip: async () => {
            await markPageTourCompleted(tenant?.id, normRoute);
        }
    });

    tour.start(0);
    return tour;
}
