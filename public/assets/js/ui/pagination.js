/**
 * ============================================================================
 * LOBEY OS - REUSABLE PAGINATION COMPONENT
 * Zero-dependency, calm editorial pagination bar with smart page ellipsis,
 * page-size selector, range readout, and keyboard-accessible controls.
 * ============================================================================
 */
import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';

export function paginateArray(items = [], page = 1, pageSize = 20) {
    const safeList = Array.isArray(items) ? items : [];
    const safeSize = Math.max(1, Number(pageSize) || 20);
    const totalItems = safeList.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
    const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
    const startIndex = (safePage - 1) * safeSize;
    const endIndex = Math.min(totalItems, startIndex + safeSize);

    return {
        items: safeList.slice(startIndex, endIndex),
        page: safePage,
        pageSize: safeSize,
        totalItems,
        totalPages,
        startIndex,
        endIndex
    };
}

function buildPageWindow(current, total) {
    if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages = new Set([1, total, current, current - 1, current + 1]);
    if (current <= 3) { pages.add(2); pages.add(3); pages.add(4); }
    if (current >= total - 2) { pages.add(total - 1); pages.add(total - 2); pages.add(total - 3); }

    const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
            out.push('...');
        }
        out.push(sorted[i]);
    }
    return out;
}

export function renderPaginationBar({
    page = 1,
    totalPages = 1,
    totalItems = 0,
    pageSize = 20,
    pageSizeOptions = [10, 20, 50, 100],
    idPrefix = 'pg',
    itemLabel = 'records'
} = {}) {
    const safeTotal = Number(totalItems);
    if (!Number.isFinite(safeTotal) || safeTotal <= 0) return '';

    const safeSize = Math.max(1, Number(pageSize) || 20);
    const safeTotalPages = Math.max(1, Number(totalPages) || Math.ceil(safeTotal / safeSize));
    const safePage = Math.max(1, Math.min(safeTotalPages, Number(page) || 1));

    const start = (safePage - 1) * safeSize + 1;
    const end = Math.min(safeTotal, safePage * safeSize);
    const pageNums = buildPageWindow(safePage, safeTotalPages);

    const optsSet = new Set((Array.isArray(pageSizeOptions) ? pageSizeOptions : [10, 20, 50, 100]).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0));
    optsSet.add(safeSize);
    const sortedOptions = Array.from(optsSet).sort((a, b) => a - b);

    return `
        <div class="lobey-pagination" data-pg-root="${escapeHtml(idPrefix)}" role="navigation" aria-label="Pagination">
            <div class="d-flex align-items-center gap-3 flex-wrap">
                <span class="small text-subtle-ink tabular-nums">
                    Showing <strong class="text-white">${start.toLocaleString()}-${end.toLocaleString()}</strong> of <strong class="text-white">${safeTotal.toLocaleString()}</strong> ${escapeHtml(itemLabel)}
                </span>
                <label class="d-inline-flex align-items-center gap-2 small text-subtle-ink mb-0">
                    <span class="d-none d-sm-inline">Rows</span>
                    <select class="form-select form-select-sm lobey-input font-mono-subtle" data-pg-size="${escapeHtml(idPrefix)}" style="width:auto; min-width:68px;" aria-label="Rows per page">
                        ${sortedOptions.map((opt) => `<option value="${opt}" ${safeSize === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                    </select>
                </label>
            </div>

            ${safeTotalPages > 1 ? `
                <div class="lobey-pg-controls">
                    <button type="button" class="lobey-pg-btn" data-pg-go="${escapeHtml(idPrefix)}" data-page="${safePage - 1}" ${safePage <= 1 ? 'disabled' : ''} aria-label="Previous page">
                        ${renderIcon('chevron-left', { size: 14 })}
                    </button>
                    ${pageNums.map((p) => {
                        if (p === '...') {
                            return `<span class="lobey-pg-ellipsis" aria-hidden="true">...</span>`;
                        }
                        const isCur = p === safePage;
                        return `
                            <button type="button" class="lobey-pg-btn tabular-nums ${isCur ? 'active' : ''}" data-pg-go="${escapeHtml(idPrefix)}" data-page="${p}" ${isCur ? 'aria-current="page"' : ''}>
                                ${p}
                            </button>
                        `;
                    }).join('')}
                    <button type="button" class="lobey-pg-btn" data-pg-go="${escapeHtml(idPrefix)}" data-page="${safePage + 1}" ${safePage >= safeTotalPages ? 'disabled' : ''} aria-label="Next page">
                        ${renderIcon('chevron-right', { size: 14 })}
                    </button>
                </div>
            ` : ''}
        </div>
    `;
}

export function bindPaginationBar(container, { idPrefix = 'pg', onPageChange, onPageSizeChange } = {}) {
    if (!container) return;
    const esc = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(String(idPrefix)) : String(idPrefix).replace(/"/g, '\\"');
    container.querySelectorAll(`[data-pg-go="${esc}"]`).forEach((btn) => {
        if (btn.dataset.pgBound) return;
        btn.dataset.pgBound = '1';
        btn.addEventListener('click', () => {
            const next = Number(btn.dataset.page);
            if (!Number.isNaN(next) && next >= 1) {
                onPageChange?.(next);
            }
        });
    });
    const sizeSelect = container.querySelector(`[data-pg-size="${esc}"]`);
    if (sizeSelect && !sizeSelect.dataset.pgBound) {
        sizeSelect.dataset.pgBound = '1';
        sizeSelect.addEventListener('change', (e) => {
            const nextSize = Math.max(1, Number(e.target.value) || 20);
            onPageSizeChange?.(nextSize);
        });
    }
}
