/**
 * ============================================================================
 * LOBEY OS — REUSABLE PAGINATION COMPONENT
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
            out.push('…');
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
    if (totalItems === 0) return '';

    const start = (page - 1) * pageSize + 1;
    const end = Math.min(totalItems, page * pageSize);
    const pageNums = buildPageWindow(page, totalPages);

    return `
        <div class="lobey-pagination" data-pg-root="${escapeHtml(idPrefix)}" role="navigation" aria-label="Pagination">
            <div class="d-flex align-items-center gap-3 flex-wrap">
                <span class="small text-subtle-ink tabular-nums">
                    Showing <strong class="text-white">${start.toLocaleString()}–${end.toLocaleString()}</strong> of <strong class="text-white">${totalItems.toLocaleString()}</strong> ${escapeHtml(itemLabel)}
                </span>
                <label class="d-inline-flex align-items-center gap-2 small text-subtle-ink mb-0">
                    <span class="d-none d-sm-inline">Rows</span>
                    <select class="form-select form-select-sm lobey-input font-mono-subtle" data-pg-size="${escapeHtml(idPrefix)}" style="width:auto; min-width:68px;" aria-label="Rows per page">
                        ${pageSizeOptions.map((opt) => `<option value="${opt}" ${Number(pageSize) === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                    </select>
                </label>
            </div>

            ${totalPages > 1 ? `
                <div class="lobey-pg-controls">
                    <button type="button" class="lobey-pg-btn" data-pg-go="${escapeHtml(idPrefix)}" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">
                        ${renderIcon('chevron-left', { size: 14 })}
                    </button>
                    ${pageNums.map((p) => {
                        if (p === '…') {
                            return `<span class="lobey-pg-ellipsis" aria-hidden="true">…</span>`;
                        }
                        const isCur = p === page;
                        return `
                            <button type="button" class="lobey-pg-btn tabular-nums ${isCur ? 'active' : ''}" data-pg-go="${escapeHtml(idPrefix)}" data-page="${p}" ${isCur ? 'aria-current="page"' : ''}>
                                ${p}
                            </button>
                        `;
                    }).join('')}
                    <button type="button" class="lobey-pg-btn" data-pg-go="${escapeHtml(idPrefix)}" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} aria-label="Next page">
                        ${renderIcon('chevron-right', { size: 14 })}
                    </button>
                </div>
            ` : ''}
        </div>
    `;
}

export function bindPaginationBar(container, { idPrefix = 'pg', onPageChange, onPageSizeChange } = {}) {
    if (!container) return;
    container.querySelectorAll(`[data-pg-go="${idPrefix}"]`).forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = Number(btn.dataset.page);
            if (!Number.isNaN(next) && next >= 1) {
                onPageChange?.(next);
            }
        });
    });
    container.querySelector(`[data-pg-size="${idPrefix}"]`)?.addEventListener('change', (e) => {
        const nextSize = Math.max(1, Number(e.target.value) || 20);
        onPageSizeChange?.(nextSize);
    });
}
