/**
 * Lobey OS - Layout-Matched Skeleton Loaders
 * Mirrors the exact DOM geometry, containers, grids, and spacing of every view
 * so loading transitions stay calm and free of layout shift.
 */
import { escapeHtml } from './components.js';

function sk(style = '', extraClass = '') {
    return `<div class="lobey-skeleton ${extraClass}" style="${style}" aria-hidden="true"></div>`;
}

function wrapStatus(label, html) {
    return `
        <div class="lobey-skeleton-stage" role="status" aria-busy="true">
            <span class="visually-hidden">${escapeHtml(label)}</span>
            ${html}
        </div>
    `;
}

function skeletonTableRows(cols, rowCount = 5) {
    return Array.from({ length: rowCount }).map((_, rIdx) => `
        <tr aria-hidden="true">
            ${cols.map((col, cIdx) => {
                const w = Array.isArray(col.widths) ? col.widths[rIdx % col.widths.length] : (col.width || '70%');
                const cls = [col.sticky ? 'sticky-col' : '', col.align === 'end' ? 'text-end' : ''].filter(Boolean).join(' ');
                if (col.type === 'pill') {
                    return `<td class="${cls}"><div class="lobey-skeleton lobey-skeleton--pill ${col.align === 'end' ? 'ms-auto' : ''}" style="height:22px;width:${w};"></div></td>`;
                }
                if (col.type === 'btn') {
                    return `<td class="${cls}"><div class="lobey-skeleton lobey-skeleton--btn ${col.align === 'end' ? 'ms-auto' : ''}" style="height:28px;width:${w};"></div></td>`;
                }
                if (col.type === 'stack') {
                    const subW = col.subWidth || '45%';
                    return `<td class="${cls}">
                        <div class="lobey-skeleton mb-1" style="height:14px;width:${w};"></div>
                        <div class="lobey-skeleton lobey-skeleton--subtle" style="height:11px;width:${subW};"></div>
                    </td>`;
                }
                return `<td class="${cls}"><div class="lobey-skeleton ${col.align === 'end' ? 'ms-auto' : ''}" style="height:14px;width:${w};"></div></td>`;
            }).join('')}
        </tr>
    `).join('');
}

// ============================================================================
// PLATFORM ROOT SKELETONS (lobey.local: /, /register, /login, /verify, /admin)
// ============================================================================

/**
 * Matches renderPlatformHome() (/)
 */
export function renderPlatformHomeSkeleton() {
    return wrapStatus('Loading Lobey platform overview...', `
        <div class="d-flex flex-column min-vh-100 lp-page">
            <div class="lp-scroll-progress" aria-hidden="true"></div>
            <nav class="navbar navbar-expand-lg minimal-nav sticky-top py-3 lp-nav">
                <div class="container">
                    <a class="navbar-brand d-flex align-items-center" href="/" data-spa-link aria-label="Lobey home">
                        <img src="/assets/images/lobey-logo.png" alt="Lobey" width="112" height="52" style="width:112px;height:52px;object-fit:contain;" />
                    </a>
                    <div class="collapse navbar-collapse" aria-hidden="true">
                        <div class="navbar-nav mx-auto align-items-lg-center gap-lg-2 small my-3 my-lg-0 d-none d-lg-flex">
                            ${[72, 62, 80, 68, 58, 46, 64].map((w) => sk(`height:12px;width:${w}px;`, 'lobey-skeleton--subtle')).join('')}
                        </div>
                        <div class="d-none d-lg-flex align-items-center gap-2">
                            ${sk('height:34px;width:68px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            ${sk('height:34px;width:128px;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                    <div class="d-flex align-items-center gap-2 ms-auto d-lg-none">
                        <a href="/login" data-spa-link class="btn btn-ghost-minimal btn-sm px-2">Sign In</a>
                        <a href="/register" data-spa-link class="btn btn-primary-minimal btn-sm px-2">Register</a>
                        <button type="button" class="navbar-toggler border-0 text-white d-lg-none" aria-hidden="true" tabindex="-1">
                            ${sk('height:20px;width:20px;border-radius:0.25rem;')}
                        </button>
                    </div>
                </div>
            </nav>

            <main id="main-content">
                <header id="sandbox" class="platform-hero-section lp-hero py-5">
                    <div class="container py-lg-4 position-relative">
                        <div class="row align-items-center g-5">
                            <div class="col-lg-6">
                                ${sk('height:28px;width:240px;', 'lobey-skeleton--pill mb-4')}
                                ${sk('height:48px;width:96%;', 'mb-2')}
                                ${sk('height:48px;width:88%;', 'mb-2')}
                                ${sk('height:48px;width:74%;', 'mb-3')}
                                ${sk('height:17px;width:96%;max-width:540px;', 'mb-2')}
                                ${sk('height:17px;width:89%;max-width:520px;', 'mb-2')}
                                ${sk('height:17px;width:70%;max-width:420px;', 'mb-4')}
                                <div class="hero-claim-bar lp-liquid-glass mb-2">
                                    <div class="hero-claim-input-wrap">
                                        ${sk('height:14px;width:80%;')}
                                    </div>
                                    ${sk('height:42px;width:168px;', 'lobey-skeleton--btn')}
                                </div>
                                <div class="d-flex flex-wrap align-items-center gap-2 mb-4">
                                    ${sk('height:22px;width:34px;', 'lobey-skeleton--subtle')}
                                    ${[92, 82, 88].map((w) => sk(`height:22px;width:${w}px;`, 'lobey-skeleton--pill lobey-skeleton--subtle')).join('')}
                                    ${sk('height:13px;width:142px;', 'lobey-skeleton--subtle')}
                                </div>
                                <div class="d-flex flex-wrap gap-2 mb-3">
                                    ${[142, 144, 136].map((w) => `
                                        <div class="lp-stat-pill">
                                            ${sk('height:18px;width:32px;', 'mb-1')}
                                            ${sk(`height:10px;width:${w}px;`, 'lobey-skeleton--subtle')}
                                        </div>
                                    `).join('')}
                                </div>
                                <div class="d-flex flex-wrap gap-2 mt-4">
                                    ${sk('height:34px;width:142px;', 'lobey-skeleton--btn')}
                                    ${sk('height:34px;width:146px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:11px;width:260px;', 'mt-2 lobey-skeleton--subtle')}
                            </div>

                            <div class="col-lg-6">
                                <div class="lp-sandbox-stage">
                                    <div class="lobey-hero-preview lp-sandbox-frame lp-liquid-glass">
                                        <div class="d-flex justify-content-between align-items-center p-3 border-bottom border-secondary border-opacity-10">
                                            <div class="d-flex align-items-center gap-2">
                                                ${sk('height:8px;width:8px;', 'lobey-skeleton--circle')}
                                                ${sk('height:8px;width:8px;', 'lobey-skeleton--circle')}
                                                ${sk('height:8px;width:8px;', 'lobey-skeleton--circle')}
                                                ${sk('height:12px;width:130px;', 'ms-2')}
                                            </div>
                                            ${sk('height:22px;width:92px;', 'lobey-skeleton--pill')}
                                        </div>
                                        <div class="d-flex flex-wrap gap-2 p-3 border-bottom border-secondary border-opacity-10">
                                            ${[76, 80, 84, 82, 70, 76].map((w, i) => sk(`height:28px;width:${w}px;`, `lobey-skeleton--pill ${i ? 'lobey-skeleton--subtle' : ''}`)).join('')}
                                        </div>
                                        <div class="p-3">
                                            <div class="d-flex justify-content-between align-items-center mb-3">
                                                ${sk('height:16px;width:190px;')}
                                                ${sk('height:12px;width:82px;', 'lobey-skeleton--subtle')}
                                            </div>
                                            <div class="table-responsive">
                                                <table class="lobey-table">
                                                    <thead><tr><th>Student</th><th>CA 1</th><th>CA 2</th><th>Exam</th></tr></thead>
                                                    <tbody>
                                                        ${skeletonTableRows([
                                                            { type: 'stack', widths: ['96px', '110px', '92px'], subWidth: '48%' },
                                                            { widths: ['36px'] },
                                                            { widths: ['36px'] },
                                                            { widths: ['36px'] }
                                                        ], 3)}
                                                    </tbody>
                                                </table>
                                            </div>
                                            <div class="d-flex justify-content-between align-items-center mt-3">
                                                ${sk('height:12px;width:108px;', 'lobey-skeleton--subtle')}
                                                ${sk('height:24px;width:76px;', 'lobey-skeleton--pill')}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </header>

                <div class="lp-marquee-section section-divider" aria-hidden="true">
                    <div class="lp-marquee-track">
                        ${Array.from({ length: 8 }).map((_, i) => `
                            <span class="lp-marquee-item">
                                ${sk('height:15px;width:15px;', 'lobey-skeleton--circle')}
                                ${sk(`height:12px;width:${126 + (i % 3) * 18}px;`, 'lobey-skeleton--subtle')}
                            </span>
                        `).join('')}
                    </div>
                </div>

                <section id="roi" class="py-5 section-divider lp-section lp-roi-section">
                    <div class="container py-4">
                        <div class="row align-items-end mb-4 g-3">
                            <div class="col-lg-7">
                                ${sk('height:13px;width:190px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:94%;')}
                            </div>
                            <div class="col-lg-5">${sk('height:13px;width:92%;', 'lobey-skeleton--subtle')}</div>
                        </div>
                        <div class="d-flex flex-wrap gap-2 mb-4">
                            ${sk('height:13px;width:110px;', 'my-auto lobey-skeleton--subtle')}
                            ${[190, 218, 210].map((w) => sk(`height:34px;width:${w}px;`, 'lobey-skeleton--pill lobey-skeleton--subtle')).join('')}
                        </div>
                        <div class="surface-card lp-roi-card p-4 p-md-5">
                            <div class="row g-5 align-items-center">
                                <div class="col-lg-6">
                                    ${Array.from({ length: 3 }).map((_, i) => `
                                        <div class="lp-roi-slider-wrap ${i === 2 ? 'mb-0' : ''}">
                                            <div class="d-flex justify-content-between gap-2 mb-2">
                                                ${sk('height:13px;width:54%;')}
                                                ${sk('height:13px;width:32%;', 'lobey-skeleton--subtle')}
                                            </div>
                                            ${sk('height:8px;width:100%;', 'lobey-skeleton--pill')}
                                        </div>
                                    `).join('')}
                                </div>
                                <div class="col-lg-6">
                                    <div class="row g-3">
                                        ${Array.from({ length: 4 }).map(() => `
                                            <div class="col-sm-6">
                                                <div class="lp-roi-stat-box">
                                                    ${sk('height:11px;width:66%;', 'mb-2 lobey-skeleton--subtle')}
                                                    ${sk('height:23px;width:78%;', 'mb-2')}
                                                    ${sk('height:11px;width:92%;', 'lobey-skeleton--subtle')}
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section id="showdown" class="py-5 section-divider lp-section lp-showdown-section lp-pattern-dots">
                    <div class="container py-4">
                        <div class="row align-items-end mb-4 g-3">
                            <div class="col-lg-7">
                                ${sk('height:13px;width:150px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:92%;')}
                            </div>
                            <div class="col-lg-5">${sk('height:13px;width:90%;', 'lobey-skeleton--subtle')}</div>
                        </div>
                        <div class="d-flex flex-wrap gap-2 mb-4">
                            ${[146, 132, 168, 144].map((w, i) => sk(`height:34px;width:${w}px;`, `lobey-skeleton--pill ${i ? 'lobey-skeleton--subtle' : ''}`)).join('')}
                        </div>
                        <div class="row g-3">
                            ${[0, 1].map(() => `
                                <div class="col-lg-6">
                                    <div class="surface-card p-4 h-100">
                                        ${sk('height:16px;width:142px;', 'mb-3')}
                                        ${sk('height:14px;width:92%;', 'mb-2')}
                                        ${sk('height:14px;width:78%;', 'mb-4 lobey-skeleton--subtle')}
                                        ${sk('height:12px;width:110px;', 'lobey-skeleton--pill')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </section>

                <section id="roles" class="py-5 section-divider lp-section lp-pattern-dots">
                    <div class="container py-4">
                        <div class="row align-items-end mb-4 g-3">
                            <div class="col-lg-7">
                                ${sk('height:13px;width:180px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:96%;')}
                            </div>
                            <div class="col-lg-5">${sk('height:13px;width:86%;', 'lobey-skeleton--subtle')}</div>
                        </div>
                        <div class="d-flex flex-wrap gap-2 mb-4">
                            ${[118, 124, 112, 116, 128].map((w, i) => sk(`height:34px;width:${w}px;`, `lobey-skeleton--pill ${i ? 'lobey-skeleton--subtle' : ''}`)).join('')}
                        </div>
                        <div class="surface-card lp-elevated-panel p-4 p-md-5">
                            <div class="row g-4 align-items-start">
                                <div class="col-lg-7">
                                    ${sk('height:20px;width:74%;', 'mb-3')}
                                    ${sk('height:13px;width:96%;', 'mb-2')}
                                    ${sk('height:13px;width:82%;', 'mb-4 lobey-skeleton--subtle')}
                                    <div class="row g-2">
                                        ${Array.from({ length: 4 }).map(() => `<div class="col-sm-6"><div class="surface-inset p-3">${sk('height:13px;width:72%;', 'mb-2')}${sk('height:11px;width:94%;', 'lobey-skeleton--subtle')}</div></div>`).join('')}
                                    </div>
                                </div>
                                <div class="col-lg-5">
                                    <div class="surface-inset p-3">
                                        ${sk('height:14px;width:66%;', 'mb-3')}
                                        ${Array.from({ length: 4 }).map(() => sk('height:12px;width:100%;', 'mb-2 lobey-skeleton--subtle')).join('')}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section id="curricula" class="py-5 section-divider lp-section lp-pattern-hatch">
                    <div class="container py-4">
                        <div class="row g-5 align-items-start">
                            <div class="col-lg-5">
                                ${sk('height:13px;width:180px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:96%;', 'mb-3')}
                                ${sk('height:13px;width:98%;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:13px;width:80%;', 'mb-4 lobey-skeleton--subtle')}
                                <div class="d-flex flex-column gap-2">
                                    ${Array.from({ length: 4 }).map(() => `<div class="surface-inset p-3">${sk('height:14px;width:68%;', 'mb-2')}${sk('height:11px;width:46%;', 'lobey-skeleton--subtle')}</div>`).join('')}
                                </div>
                            </div>
                            <div class="col-lg-7">
                                <div class="surface-card lp-elevated-panel p-4 p-md-5">
                                    ${sk('height:18px;width:74%;', 'mb-3')}
                                    <div class="row g-2 mb-4">
                                        ${Array.from({ length: 4 }).map(() => `<div class="col-6"><div class="surface-inset p-2">${sk('height:11px;width:54%;', 'mb-2 lobey-skeleton--subtle')}${sk('height:14px;width:72%;')}</div></div>`).join('')}
                                    </div>
                                    ${sk('height:9px;width:100%;', 'lobey-skeleton--pill mb-4')}
                                    <div class="d-flex flex-wrap gap-2">
                                        ${Array.from({ length: 6 }).map(() => sk('height:28px;width:70px;', 'lobey-skeleton--pill lobey-skeleton--subtle')).join('')}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section id="pricing" class="py-5 section-divider lp-section lp-pattern-pricing">
                    <div class="container py-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                            <div>
                                ${sk('height:13px;width:180px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:380px;max-width:90vw;', 'mb-2')}
                                ${sk('height:12px;width:330px;max-width:84vw;', 'lobey-skeleton--subtle')}
                            </div>
                            <div class="lobey-subtabs lp-liquid-glass">
                                ${sk('height:30px;width:82px;', 'lobey-skeleton--pill')}
                                ${sk('height:30px;width:102px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                            </div>
                        </div>
                        <div class="lp-mobile-swipe-hint d-md-none mb-2">${sk('height:11px;width:92px;', 'lobey-skeleton--subtle')}</div>
                        <div class="row g-3 lp-hscroll-row">
                            ${Array.from({ length: 3 }).map((_, i) => `
                                <div class="col-md-6 col-lg-4">
                                    <div class="surface-card p-4 h-100">
                                        ${sk('height:13px;width:82px;', 'mb-3 lobey-skeleton--pill')}
                                        ${sk('height:20px;width:56%;', 'mb-2')}
                                        ${sk('height:12px;width:88%;', 'mb-4 lobey-skeleton--subtle')}
                                        ${sk('height:30px;width:58%;', 'mb-3')}
                                        ${Array.from({ length: 4 }).map(() => sk('height:12px;width:92%;', 'mb-2 lobey-skeleton--subtle')).join('')}
                                        ${sk('height:38px;width:100%;', 'lobey-skeleton--btn mt-3')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </section>

                <section id="modules" class="py-5 section-divider lp-section lp-pattern-rings">
                    <div class="container py-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                            <div>
                                ${sk('height:13px;width:172px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:420px;max-width:90vw;', 'mb-2')}
                                ${sk('height:12px;width:350px;max-width:86vw;', 'lobey-skeleton--subtle')}
                            </div>
                            <div class="d-flex flex-wrap gap-2">
                                ${[72, 82, 88, 96].map((w) => sk(`height:30px;width:${w}px;`, 'lobey-skeleton--pill lobey-skeleton--subtle')).join('')}
                            </div>
                        </div>
                        <div class="lp-mobile-swipe-hint d-md-none mb-2">${sk('height:11px;width:76px;', 'lobey-skeleton--subtle')}</div>
                        <div class="row g-3 lp-hscroll-row">
                            ${Array.from({ length: 6 }).map(() => `
                                <div class="col-md-6 col-xl-4">
                                    <article class="appstore-card">
                                        <div class="d-flex align-items-center gap-3 mb-3">
                                            ${sk('height:40px;width:40px;border-radius:10px;')}
                                            ${sk('height:16px;width:56%;')}
                                        </div>
                                        ${sk('height:12px;width:96%;', 'mb-2 lobey-skeleton--subtle')}
                                        ${sk('height:12px;width:76%;', 'lobey-skeleton--subtle')}
                                    </article>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </section>

                <section id="schools" class="py-5 section-divider lp-section lp-pattern-mesh">
                    <div class="container py-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-end mb-4 gap-3">
                            <div>
                                ${sk('height:13px;width:140px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:34px;width:240px;')}
                            </div>
                            <div class="d-flex flex-wrap align-items-center gap-2">
                                ${sk('height:36px;width:230px;', 'lobey-skeleton--input')}
                                <div class="lobey-subtabs lp-liquid-glass">
                                    ${[40, 68, 72].map((w, i) => sk(`height:30px;width:${w}px;`, `lobey-skeleton--pill ${i ? 'lobey-skeleton--subtle' : ''}`)).join('')}
                                </div>
                            </div>
                        </div>
                        <div class="lp-mobile-swipe-hint d-md-none mb-2">${sk('height:11px;width:94px;', 'lobey-skeleton--subtle')}</div>
                        <div class="row g-3 lp-hscroll-row">
                            ${Array.from({ length: 3 }).map((_, i) => `
                                <div class="col-md-6 col-lg-4">
                                    <div class="surface-card p-4 h-100">
                                        <div class="d-flex justify-content-between mb-3">
                                            ${sk('height:14px;width:148px;')}
                                            ${sk('height:22px;width:72px;', 'lobey-skeleton--pill')}
                                        </div>
                                        ${sk('height:12px;width:74%;', 'mb-4 lobey-skeleton--subtle')}
                                        ${sk('height:34px;width:100%;', 'lobey-skeleton--btn')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </section>
            </main>

            <footer class="lobey-footer section-divider pt-5 pb-4 mt-auto">
                <div class="container pt-2">
                    <div class="row g-4 pb-5">
                        <div class="col-lg-4 pe-lg-5">
                            ${sk('height:52px;width:104px;', 'mb-2')}
                            ${sk('height:12px;width:96%;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:12px;width:80%;', 'mb-3 lobey-skeleton--subtle')}
                            ${sk('height:12px;width:68%;', 'lobey-skeleton--subtle')}
                        </div>
                        ${Array.from({ length: 3 }).map(() => `
                            <div class="col-6 col-md-4 col-lg-2">
                                ${sk('height:13px;width:90px;', 'mb-3')}
                                ${Array.from({ length: 4 }).map(() => sk('height:11px;width:82%;', 'mb-2 lobey-skeleton--subtle')).join('')}
                            </div>
                        `).join('')}
                    </div>
                    <div class="section-divider pt-4 d-flex flex-column flex-sm-row justify-content-between align-items-center gap-2">
                        ${sk('height:11px;width:250px;', 'lobey-skeleton--subtle')}
                        <div class="d-flex flex-wrap justify-content-center gap-3">
                            ${Array.from({ length: 4 }).map(() => sk('height:11px;width:44px;', 'lobey-skeleton--subtle')).join('')}
                        </div>
                    </div>
                </div>
            </footer>
        </div>
    `);
}

/**
 * Matches renderRegisterPage() + WizardEngine (/register)
 */
export function renderRegisterWizardSkeleton() {
    return wrapStatus('Loading school registration wizard...', `
        <div class="lobey-wizard-container mb-4">
            ${sk('height:14px;width:96px;')}
        </div>
        <div class="lobey-wizard-container">
            <!-- 4-step progress strip -->
            <div class="d-flex flex-wrap gap-2 mb-4">
                ${Array.from({ length: 4 }).map(() => sk('height:32px;width:146px;', 'lobey-skeleton--pill')).join('')}
            </div>

            <div class="surface-card p-4 p-md-5">
                ${sk('height:30px;width:280px;', 'mb-2')}
                ${sk('height:14px;width:72%;max-width:440px;', 'mb-4')}

                <div class="lobey-form-narrow mx-0" style="max-width:600px;">
                    <div class="mb-3">
                        ${sk('height:13px;width:118px;', 'mb-2')}
                        ${sk('', 'lobey-skeleton--input')}
                    </div>
                    <div class="mb-3">
                        ${sk('height:13px;width:142px;', 'mb-2')}
                        ${sk('', 'lobey-skeleton--input')}
                        ${sk('height:12px;width:62%;', 'mt-2 lobey-skeleton--subtle')}
                    </div>
                    <div class="surface-inset p-3 mt-3">
                        ${sk('height:12px;width:44%;', 'mb-2')}
                        ${sk('height:16px;width:68%;')}
                    </div>
                    <div class="mt-4">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            ${sk('height:13px;width:188px;')}
                            ${sk('height:12px;width:116px;', 'lobey-skeleton--subtle')}
                        </div>
                        <div class="row g-2">
                            ${Array.from({ length: 3 }).map((_, i) => `
                                <div class="col-md-4">
                                    <div class="lobey-plan-choice-card ${i ? 'opacity-75' : ''}" aria-hidden="true">
                                        <div class="d-flex justify-content-between align-items-center mb-2">
                                            ${sk('height:12px;width:60px;')}
                                            ${sk('height:16px;width:64px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                        </div>
                                        ${sk('height:18px;width:78%;', 'mb-3')}
                                        ${Array.from({ length: 4 }).map(() => sk('height:10px;width:92%;', 'mb-2 lobey-skeleton--subtle')).join('')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <div class="d-flex justify-content-between align-items-center pt-4 mt-4 border-top border-secondary border-opacity-10">
                    ${sk('width:90px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    ${sk('width:152px;', 'lobey-skeleton--btn')}
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches renderPlatformLoginPage() (/login on root domain)
 */
export function renderPlatformLoginSkeleton() {
    return wrapStatus('Loading workspace sign-in finder...', `
        <div class="lobey-form-narrow mb-4">
            ${sk('height:14px;width:96px;')}
        </div>
        <div class="lobey-form-narrow">
            <div class="surface-card p-4 p-md-5">
                ${sk('height:24px;width:186px;', 'lobey-skeleton--pill lobey-skeleton--subtle mb-3')}
                ${sk('height:30px;width:190px;', 'mb-2')}
                ${sk('height:14px;width:92%;', 'mb-2')}
                ${sk('height:14px;width:66%;', 'mb-4')}

                <div class="mb-3">
                    ${sk('height:13px;width:162px;', 'mb-2')}
                    <div class="input-group">
                        ${sk('', 'lobey-skeleton--input')}
                        ${sk('height:42px;width:120px;', 'lobey-skeleton--input lobey-skeleton--subtle')}
                    </div>
                </div>

                ${sk('height:40px;width:100%;', 'lobey-skeleton--btn')}

                <div class="section-divider mt-4 pt-4 d-flex justify-content-between align-items-center gap-2">
                    ${sk('height:13px;width:148px;')}
                    ${sk('height:13px;width:124px;')}
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches renderVerifyPage() (/verify)
 */
export function renderVerifyPageSkeleton() {
    return wrapStatus('Loading verification tracker...', `
        <div class="lobey-form-narrow mb-4">
            ${sk('height:14px;width:96px;')}
        </div>
        <div class="lobey-form-narrow">
            <div class="surface-card p-4 p-md-5">
                ${sk('height:30px;width:270px;', 'mb-2')}
                ${sk('height:14px;width:88%;', 'mb-4')}
                <div class="mb-4">
                    ${sk('height:13px;width:130px;', 'mb-2')}
                    <div class="input-group mb-3">
                        ${sk('', 'lobey-skeleton--input')}
                        ${sk('height:42px;width:120px;', 'lobey-skeleton--input lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:40px;width:100%;', 'lobey-skeleton--btn')}
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches #verify-status-result inside mountVerifyStatusPage()
 */
export function renderVerifyResultSkeleton() {
    return wrapStatus('Checking school verification status...', `
        <div class="surface-inset p-4">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                <div class="flex-grow-1">
                    ${sk('height:17px;width:58%;', 'mb-2')}
                    ${sk('height:13px;width:44%;', 'lobey-skeleton--subtle')}
                </div>
                ${sk('height:24px;width:108px;', 'lobey-skeleton--pill')}
            </div>
            ${sk('height:13px;width:62%;', 'mb-3')}
            ${sk('height:38px;width:100%;', 'lobey-skeleton--btn')}
        </div>
    `);
}

/**
 * Matches renderSuperadminQueuePage() (/admin)
 */
export function renderAdminQueueSkeleton() {
    return wrapStatus('Loading school verification queue...', `
        <div class="lobey-wizard-container">
            <div class="mb-4">
                ${sk('height:14px;width:96px;')}
            </div>
            ${sk('height:36px;width:300px;', 'mb-2')}
            ${sk('height:14px;width:420px;max-width:90%;', 'mb-4')}

            <div class="surface-card px-4 py-2">
                ${Array.from({ length: 4 }).map((_, i) => `
                    <div class="list-row-item d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-3">
                        <div class="flex-grow-1">
                            ${sk(`height:16px;width:${42 + (i % 3) * 12}%;`, 'mb-2')}
                            ${sk('height:13px;width:36%;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:31px;width:128px;', 'lobey-skeleton--btn')}
                    </div>
                `).join('')}
            </div>
        </div>
    `);
}

// ============================================================================
// TENANT AUTH & OS SHELL SKELETONS
// ============================================================================

/**
 * Matches tenant /login page
 */
export function renderTenantLoginSkeleton() {
    return wrapStatus('Loading school sign-in portal...', `
        <div class="min-vh-100 d-flex flex-column justify-content-between p-4">
            <div class="container d-flex justify-content-between align-items-center flex-wrap gap-2">
                ${sk('height:18px;width:190px;')}
                ${sk('height:32px;width:142px;', 'lobey-skeleton--pill')}
            </div>

            <div class="lobey-form-narrow my-auto py-4">
                <div class="surface-card p-4 p-md-5">
                    ${sk('height:30px;width:108px;', 'mb-2')}
                    ${sk('height:14px;width:86%;', 'mb-4')}

                    <!-- 2-Tab Pill Switcher -->
                    <div class="d-flex gap-2 p-1 rounded border border-secondary border-opacity-25 mb-4" style="background: var(--lobey-bg-canvas);">
                        ${sk('height:32px;width:50%;')}
                        ${sk('height:32px;width:50%;', 'lobey-skeleton--subtle')}
                    </div>

                    <div class="mb-3">
                        ${sk('height:13px;width:96px;', 'mb-2')}
                        ${sk('', 'lobey-skeleton--input')}
                    </div>
                    <div class="mb-3">
                        ${sk('height:13px;width:124px;', 'mb-2')}
                        ${sk('', 'lobey-skeleton--input')}
                    </div>
                    <!-- 3x4 Tactile Numeric PIN Keypad -->
                    <div class="lobey-pin-keypad mb-4" aria-hidden="true">
                        ${Array.from({ length: 12 }).map(() => sk('height:48px;width:100%;border-radius:0.55rem;', 'lobey-skeleton--subtle')).join('')}
                    </div>
                    ${sk('height:42px;width:100%;', 'lobey-skeleton--btn')}
                </div>
            </div>

            <div class="d-flex justify-content-center">
                ${sk('height:12px;width:126px;', 'lobey-skeleton--subtle')}
            </div>
        </div>
    `);
}

/**
 * Matches authenticated Lobey OS Chrome (56px Topbar + Collapsible Sidebar + 1280px Viewport + Dock + <992px Mobile/Tablet Bar)
 */
export function renderOsShellSkeleton(effectivePath = '/', { sidebarCollapsed = false, urlParams = null } = {}) {
    return wrapStatus('Loading school workspace...', `
        <div class="os-shell">
            <header class="os-topbar no-print" aria-hidden="true">
                <div class="d-flex align-items-center gap-2 gap-md-3 min-w-0">
                    ${sk('height:34px;width:34px;border-radius:0.5rem;flex-shrink:0;', 'os-skeleton-mobile-control')}
                    <a href="/" class="d-flex align-items-center gap-2 text-decoration-none min-w-0" aria-label="Home Dashboard" tabindex="-1">
                        ${sk('height:30px;width:30px;border-radius:0.5rem;flex-shrink:0;')}
                        ${sk('height:15px;width:136px;', 'd-none d-xl-block')}
                    </a>
                    ${sk('height:14px;width:96px;max-width:42vw;', 'd-inline d-lg-none lobey-skeleton--subtle')}
                    ${effectivePath !== '/' ? `${sk('height:13px;width:8px;', 'd-none d-lg-inline-block lobey-skeleton--subtle')}${sk('height:14px;width:124px;', 'd-none d-lg-inline-block')}` : ''}
                </div>
                <div class="d-flex align-items-center gap-1 gap-sm-2 flex-shrink-0">
                    ${sk('height:34px;width:34px;border-radius:0.5rem;', 'os-skeleton-mobile-search d-none d-sm-block d-md-none lobey-skeleton--subtle')}
                    ${sk('height:34px;width:128px;border-radius:0.5rem;', 'os-skeleton-mobile-search d-none d-md-block')}
                    ${sk('height:34px;width:34px;border-radius:0.5rem;', 'os-skeleton-mobile-control lobey-skeleton--subtle')}
                    ${sk('height:34px;width:34px;border-radius:0.5rem;', 'os-skeleton-mobile-control d-inline-flex d-lg-none lobey-skeleton--subtle')}
                    <div class="ps-1 ps-sm-2 border-start border-secondary border-opacity-25">
                        <div class="os-account-pill os-menubar-btn">
                            ${sk('height:26px;width:26px;border-radius:50%;flex-shrink:0;')}
                            ${sk('height:12px;width:42px;', 'd-none d-md-block')}
                            ${sk('height:7px;width:7px;border-radius:2px;', 'lobey-skeleton--subtle')}
                        </div>
                    </div>
                </div>
            </header>

            <div class="os-body-frame">
                <aside class="os-sidebar no-print ${sidebarCollapsed ? 'collapsed' : ''}" aria-hidden="true">
                    <div class="os-sb-nav">
                        ${!sidebarCollapsed ? sk('height:10px;width:62px;', 'ms-2 mb-2 mt-2 lobey-skeleton--subtle') : ''}
                        <div class="d-flex align-items-center gap-2 px-2 py-2 mb-2">
                            ${sk('height:18px;width:18px;border-radius:0.35rem;flex-shrink:0;')}
                            ${!sidebarCollapsed ? sk('height:13px;width:65%;') : ''}
                        </div>

                        ${!sidebarCollapsed ? sk('height:10px;width:82px;', 'ms-2 mb-2 mt-3 lobey-skeleton--subtle') : ''}
                        ${Array.from({ length: 6 }).map((_, i) => `
                            <div class="d-flex align-items-center gap-2 px-2 py-2">
                                ${sk('height:18px;width:18px;border-radius:0.35rem;flex-shrink:0;')}
                                ${!sidebarCollapsed ? sk(`height:13px;width:${58 + (i % 3) * 12}%;`) : ''}
                            </div>
                        `).join('')}

                        ${!sidebarCollapsed ? sk('height:10px;width:96px;', 'ms-2 mb-2 mt-3 lobey-skeleton--subtle') : ''}
                        ${Array.from({ length: 5 }).map((_, i) => `
                            <div class="d-flex align-items-center gap-2 px-2 py-2">
                                ${sk('height:18px;width:18px;border-radius:0.35rem;flex-shrink:0;')}
                                ${!sidebarCollapsed ? sk(`height:13px;width:${54 + (i % 3) * 10}%;`) : ''}
                            </div>
                        `).join('')}
                    </div>
                </aside>

                <main class="os-viewport">
                    ${renderRouteSkeleton(effectivePath, urlParams)}
                </main>
            </div>

            <nav class="os-dock-wrap no-print" aria-hidden="true">
                <div class="os-dock">
                    ${Array.from({ length: 7 }).map(() => sk('width:42px;height:42px;border-radius:11px;flex-shrink:0;')).join('')}
                </div>
            </nav>

            <nav class="os-mobile-tabbar no-print" aria-hidden="true">
                ${[30, 36, 34, 28, 26].map((labelWidth) => `
                    <div class="os-mobile-tab">
                        ${sk('width:20px;height:20px;border-radius:6px;')}
                        ${sk(`width:${labelWidth}px;height:9px;`, 'mt-1 lobey-skeleton--subtle')}
                    </div>
                `).join('')}
            </nav>
        </div>
    `);
}

// ============================================================================
// TENANT OS VIEW SKELETONS (Matched 1:1 to every route inside #workspace-main)
// ============================================================================

/**
 * Matches renderOsHomeLauncher (/)
 */
export function renderOsLauncherSkeleton() {
    const renderTileSk = () => `
        <div class="os-app-tile lobey-skeleton-tile" aria-hidden="true">
            <div class="lobey-skeleton lobey-skeleton--squircle mb-3"></div>
            ${sk('height:14px;width:72%;', 'mb-2')}
            ${sk('height:11px;width:54%;', 'lobey-skeleton--subtle')}
        </div>
    `;

    return wrapStatus('Loading App Launcher...', `
        <div class="os-launcher-wrap">
            <!-- Quiet OS Greeting Header -->
            <header class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:210px;', 'mb-2')}
                    ${sk('height:40px;width:290px;max-width:80vw;')}
                </div>
                <div class="d-flex align-items-center gap-2">
                    ${sk('height:34px;width:108px;', 'lobey-skeleton--btn')}
                    ${sk('height:34px;width:34px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                </div>
            </header>

            <!-- Unified Search Pill + Segmented Category Filter Tabs -->
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
                <div class="surface-card px-3 py-2 d-flex align-items-center justify-content-between gap-2 flex-grow-1" style="min-height:42px;max-width:440px;">
                    <div class="d-flex align-items-center gap-2 flex-grow-1">
                        ${sk('height:14px;width:14px;', 'lobey-skeleton--circle')}
                        ${sk('height:13px;width:210px;max-width:65%;')}
                    </div>
                    ${sk('height:20px;width:44px;border-radius:0.3rem;', 'd-none d-sm-block')}
                </div>
                <div class="lobey-subtabs">
                    ${sk('height:30px;width:58px;border-radius:0.45rem;')}
                    ${sk('height:30px;width:74px;border-radius:0.45rem;', 'lobey-skeleton--subtle')}
                    ${sk('height:30px;width:76px;border-radius:0.45rem;', 'lobey-skeleton--subtle')}
                </div>
            </div>

            <!-- Compact 4-Card Live OS Telemetry Strip -->
            <div class="row g-2 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-md-3">
                        <div class="surface-card p-3">
                            ${sk('height:11px;width:56%;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:24px;width:48%;')}
                        </div>
                    </div>
                `).join('')}
            </div>

            <!-- Installed School Apps Grid -->
            <section class="mb-5">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:12px;width:94px;')}
                    ${sk('height:12px;width:72px;', 'lobey-skeleton--subtle')}
                </div>
                <div class="os-app-grid">
                    ${Array.from({ length: 6 }).map(renderTileSk).join('')}
                </div>
            </section>

            <!-- System & Studio Grid -->
            <section>
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:12px;width:116px;')}
                    ${sk('height:12px;width:88px;', 'lobey-skeleton--subtle')}
                </div>
                <div class="os-app-grid">
                    ${Array.from({ length: 6 }).map(renderTileSk).join('')}
                </div>
            </section>
        </div>
    `);
}

/**
 * Matches mountWorkspaceDashboard (/overview)
 */
export function renderOverviewDashboardSkeleton() {
    const barHeights = [34, 58, 42, 82, 66, 92];
    return wrapStatus('Loading executive analytics...', `
        <!-- Greeting & Context Header -->
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:230px;', 'mb-2')}
                ${sk('height:36px;width:280px;max-width:75vw;')}
            </div>
            <div class="d-flex gap-2">
                ${sk('height:34px;width:142px;', 'lobey-skeleton--btn')}
                ${sk('height:34px;width:112px;', 'lobey-skeleton--btn')}
            </div>
        </div>

        <!-- TOP ROW: 4 Executive KPI Cards -->
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            ${sk('height:13px;width:118px;')}
                            ${sk('height:30px;width:30px;border-radius:0.5rem;')}
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-3">
                            ${sk('height:32px;width:76px;')}
                            ${sk('height:20px;width:72px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:5px;width:100%;', 'lobey-skeleton--pill mb-2')}
                        <div class="d-flex justify-content-between">
                            ${sk('height:11px;width:44%;', 'lobey-skeleton--subtle')}
                            ${sk('height:11px;width:28%;', 'lobey-skeleton--subtle')}
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>

        <!-- ANALYTICS ROW 1: 6-Day Bar Chart + Section Enrollment Donut -->
        <div class="row g-3 mb-4">
            <div class="col-xl-7">
                <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                        <div class="flex-grow-1">
                            ${sk('height:17px;width:220px;', 'mb-2')}
                            ${sk('height:12px;width:300px;max-width:85%;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:28px;width:82px;', 'lobey-skeleton--btn')}
                    </div>

                    <div class="lobey-bar-chart my-2">
                        ${barHeights.map((h) => `
                            <div class="lobey-bar-col">
                                <div class="lobey-bar-track">
                                    <div class="lobey-skeleton w-100" style="height:${h}%;border-radius:0.35rem 0.35rem 0 0;"></div>
                                </div>
                                ${sk('height:11px;width:26px;', 'lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>

                    <div class="section-divider pt-3 mt-2 d-flex flex-wrap gap-3">
                        ${sk('height:13px;width:110px;')}
                        ${sk('height:13px;width:130px;')}
                        ${sk('height:13px;width:96px;')}
                    </div>
                </div>
            </div>

            <div class="col-xl-5">
                <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                        <div>
                            ${sk('height:17px;width:168px;', 'mb-2')}
                            ${sk('height:12px;width:200px;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:28px;width:80px;', 'lobey-skeleton--btn')}
                    </div>

                    <div class="d-flex flex-column flex-sm-row align-items-center gap-4 my-auto py-2">
                        <div class="lobey-skeleton-donut flex-shrink-0" aria-hidden="true">
                            ${sk('height:18px;width:36px;')}
                            ${sk('height:9px;width:54px;', 'lobey-skeleton--subtle')}
                        </div>
                        <div class="flex-grow-1 w-100 d-flex flex-column gap-3">
                            ${[74, 52, 38].map((w) => `
                                <div>
                                    <div class="d-flex justify-content-between mb-1">
                                        ${sk('height:12px;width:48%;')}
                                        ${sk('height:12px;width:22%;', 'lobey-skeleton--subtle')}
                                    </div>
                                    ${sk(`height:6px;width:${w}%;`, 'lobey-skeleton--pill')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- ANALYTICS ROW 2: Grade Bands + Recent Bursary Receipts -->
        <div class="row g-3">
            <div class="col-xl-5">
                <div class="surface-card p-4 h-100">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div>
                            ${sk('height:17px;width:186px;', 'mb-2')}
                            ${sk('height:12px;width:220px;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:13px;width:72px;')}
                    </div>
                    <div class="d-flex flex-column gap-3 mb-4">
                        ${[65, 48, 30, 18].map((w) => `
                            <div>
                                <div class="d-flex justify-content-between mb-1">
                                    ${sk('height:12px;width:52%;')}
                                    ${sk('height:12px;width:20%;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk(`height:6px;width:${w}%;`, 'lobey-skeleton--pill')}
                            </div>
                        `).join('')}
                    </div>
                    <div class="surface-inset p-3">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            ${sk('height:14px;width:168px;')}
                            ${sk('height:22px;width:78px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:12px;width:76%;', 'mb-3 lobey-skeleton--subtle')}
                        ${sk('height:32px;width:100%;', 'lobey-skeleton--btn')}
                    </div>
                </div>
            </div>

            <div class="col-xl-7">
                <div class="surface-card p-4 h-100">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div>
                            ${sk('height:17px;width:176px;', 'mb-2')}
                            ${sk('height:12px;width:236px;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:28px;width:94px;', 'lobey-skeleton--btn')}
                    </div>
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <thead>
                                <tr>
                                    <th>Receipt</th>
                                    <th>Student</th>
                                    <th>Channel</th>
                                    <th class="text-end">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${skeletonTableRows([
                                    { widths: ['92px', '84px', '96px'] },
                                    { type: 'stack', widths: ['72%', '60%', '78%'], subWidth: '46%' },
                                    { type: 'pill', widths: ['74px', '86px', '66px'] },
                                    { align: 'end', widths: ['84px', '76px', '92px'] }
                                ], 5)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches mountDirectoryView (/directory?tab=students|arms)
 */
export function renderDirectorySkeleton(activeTab = 'students') {
    const isArms = activeTab === 'arms';
    return wrapStatus(isArms ? 'Loading class arms directory...' : 'Loading students and class arms...', `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:132px;', 'mb-2')}
                ${sk('height:36px;width:270px;max-width:80vw;')}
            </div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
                <div class="lobey-subtabs">
                    ${sk('height:30px;width:112px;border-radius:0.45rem;', isArms ? 'lobey-skeleton--subtle' : '')}
                    ${sk('height:30px;width:116px;border-radius:0.45rem;', isArms ? '' : 'lobey-skeleton--subtle')}
                </div>
                ${sk('height:36px;width:132px;', 'lobey-skeleton--btn')}
                ${sk('height:36px;width:36px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
            </div>
        </div>

        <div class="surface-card p-3 p-md-4">
            ${isArms ? `
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="d-flex flex-wrap gap-2 align-items-center flex-grow-1">
                        ${sk('height:38px;max-width:300px;width:100%;border-radius:999px;')}
                        ${sk('height:36px;width:160px;', 'lobey-skeleton--input d-none d-md-block')}
                    </div>
                    ${sk('height:36px;width:120px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:180px;">Class Arm</th>
                                <th>Stage / Section</th>
                                <th>Capacity</th>
                                <th>Enrolled Students</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['65%', '55%', '70%'], subWidth: '35%' },
                                { type: 'pill', widths: ['76px', '88px', '68px'] },
                                { widths: ['48px'] },
                                { widths: ['64px', '72px', '58px'] },
                                { type: 'btn', align: 'end', widths: ['34px'] }
                            ], 6)}
                        </tbody>
                    </table>
                </div>
            ` : `
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    ${sk('height:38px;max-width:320px;width:100%;border-radius:999px;')}
                    ${sk('height:36px;width:185px;', 'lobey-skeleton--input d-none d-md-block')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:195px;">Student</th>
                                <th>Admission</th>
                                <th>Class</th>
                                <th>Guardian</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['72%', '60%', '78%'], subWidth: '38%' },
                                { widths: ['96px', '90px', '104px'] },
                                { type: 'pill', widths: ['74px', '68px', '82px'] },
                                { widths: ['66%', '58%', '72%'] },
                                { type: 'btn', align: 'end', widths: ['34px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `);
}

/**
 * Matches renderAcademicsModule (/academics?tab=students|classes|assessments|attendance)
 */
export function renderAcademicsSkeleton(urlParams = null) {
    const rawTab = urlParams?.get?.('tab') || (urlParams?.get?.('arm') ? 'assessments' : 'students');
    const tab = ['students', 'classes', 'assessments', 'attendance'].includes(rawTab) ? rawTab : 'students';

    let bodyHtml = '';

    if (tab === 'assessments') {
        bodyHtml = `
            <div class="surface-card p-3 p-md-4 mb-4">
                <div class="row g-2 align-items-end">
                    <div class="col-md-3">${sk('height:12px;width:72px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-3">${sk('height:12px;width:62px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-2">${sk('height:12px;width:90px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-2">${sk('height:12px;width:82px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-2">${sk('height:38px;width:100%;', 'lobey-skeleton--btn lobey-skeleton--subtle')}</div>
                </div>
                <div class="mt-3 pt-3 border-top border-secondary border-opacity-10">
                    ${sk('height:16px;width:240px;', 'lobey-skeleton--subtle')}
                </div>
            </div>
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:14px;width:320px;max-width:65%;', 'lobey-skeleton--subtle')}
                    ${sk('height:24px;width:128px;', 'lobey-skeleton--pill')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:190px;">Student</th>
                                <th class="text-center">1st CA</th>
                                <th class="text-center">2nd CA</th>
                                <th class="text-center">Exam</th>
                                <th class="text-center">Total</th>
                                <th class="text-center">Grade</th>
                                <th>Remark</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['74%', '64%', '82%'], subWidth: '46%' },
                                { align: 'center', widths: ['68px'] },
                                { align: 'center', widths: ['68px'] },
                                { align: 'center', widths: ['68px'] },
                                { align: 'center', widths: ['42px'] },
                                { type: 'pill', align: 'center', widths: ['38px'] },
                                { widths: ['84px', '96px', '74px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (tab === 'classes') {
        bodyHtml = `
            <div class="row g-4">
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                            <div>
                                ${sk('height:18px;width:130px;', 'mb-2')}
                                ${sk('height:12px;width:190px;', 'lobey-skeleton--subtle')}
                            </div>
                            <div class="d-flex gap-2">
                                ${sk('height:32px;width:96px;', 'lobey-skeleton--btn')}
                                ${sk('height:32px;width:32px;border-radius:6px;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        <div class="d-flex flex-column gap-1">
                            ${Array.from({ length: 6 }).map(() => `
                                <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center mb-1">
                                    <div class="d-flex align-items-center gap-2">
                                        ${sk('height:15px;width:110px;')}
                                        ${sk('height:18px;width:64px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                    </div>
                                    ${sk('height:22px;width:22px;border-radius:4px;', 'lobey-skeleton--subtle')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100">
                        <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                            <div>
                                ${sk('height:18px;width:150px;', 'mb-2')}
                                ${sk('height:12px;width:170px;', 'lobey-skeleton--subtle')}
                            </div>
                            <div class="d-flex gap-2">
                                ${sk('height:32px;width:112px;', 'lobey-skeleton--btn')}
                                ${sk('height:32px;width:32px;border-radius:6px;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        <div class="d-flex flex-column gap-1">
                            ${Array.from({ length: 6 }).map(() => `
                                <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center mb-1">
                                    <div class="d-flex align-items-center gap-2">
                                        ${sk('height:18px;width:52px;', 'lobey-skeleton--pill')}
                                        ${sk('height:14px;width:140px;')}
                                    </div>
                                    ${sk('height:18px;width:58px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (tab === 'attendance') {
        bodyHtml = `
            <div class="surface-card p-3 p-md-4 mb-4">
                <div class="row g-2 align-items-end">
                    <div class="col-md-3">${sk('height:12px;width:96px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-3">${sk('height:12px;width:78px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-3">${sk('height:12px;width:82px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-3">${sk('height:38px;width:100%;', 'lobey-skeleton--btn lobey-skeleton--subtle')}</div>
                </div>
            </div>
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:14px;width:280px;max-width:65%;', 'lobey-skeleton--subtle')}
                    ${sk('height:24px;width:110px;', 'lobey-skeleton--pill')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:190px;">Student</th>
                                <th>Adm. No</th>
                                <th class="text-center" style="min-width:180px;">Status (P / L / A)</th>
                                <th>Remarks</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['74%', '64%', '80%'], subWidth: '44%' },
                                { widths: ['78px', '84px', '72px'] },
                                { type: 'pill', align: 'center', widths: ['140px'] },
                                { widths: ['140px', '110px', '160px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else {
        bodyHtml = `
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                    <div class="d-flex flex-wrap gap-2 align-items-center flex-grow-1">
                        ${sk('height:38px;max-width:300px;width:100%;border-radius:999px;')}
                        ${sk('height:36px;width:190px;', 'lobey-skeleton--input d-none d-md-block')}
                    </div>
                    ${sk('height:36px;width:136px;', 'lobey-skeleton--btn')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:195px;">Student</th>
                                <th>Adm. No</th>
                                <th>Class</th>
                                <th>Guardian</th>
                                <th class="text-end">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['74%', '62%', '80%'], subWidth: '44%' },
                                { widths: ['84px', '80px', '88px'] },
                                { type: 'pill', widths: ['72px', '64px', '78px'] },
                                { type: 'stack', widths: ['70%', '58%', '66%'], subWidth: '52%' },
                                { type: 'btn', align: 'end', widths: ['34px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }

    return wrapStatus('Loading academics and gradebook...', `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
            <div>
                ${sk('height:30px;width:240px;', 'mb-2')}
                ${sk('height:13px;width:280px;max-width:80vw;', 'lobey-skeleton--subtle')}
            </div>
            <div class="lobey-subtabs">
                ${sk('height:30px;width:108px;border-radius:0.45rem;', tab === 'students' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:136px;border-radius:0.45rem;', tab === 'classes' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:132px;border-radius:0.45rem;', tab === 'assessments' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:104px;border-radius:0.45rem;', tab === 'attendance' ? '' : 'lobey-skeleton--subtle')}
            </div>
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches renderReportCardsApp (/report-cards?view=cards|broadsheet)
 */
export function renderReportCardsSkeleton(viewMode = 'cards') {
    const isBroadsheet = viewMode === 'broadsheet';
    return wrapStatus(isBroadsheet ? 'Loading master class broadsheet...' : 'Loading termly report cards...', `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:196px;', 'mb-2')}
                ${sk('height:36px;width:264px;')}
            </div>
            <div class="d-flex gap-2">
                ${sk('height:34px;width:154px;', 'lobey-skeleton--btn')}
                ${sk('height:34px;width:142px;', 'lobey-skeleton--btn')}
            </div>
        </div>

        <!-- 3-Col Filter Bar -->
        <div class="surface-card p-3 p-md-4 mb-4">
            <div class="row g-2 align-items-end">
                <div class="col-md-4">${sk('height:12px;width:72px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                <div class="col-md-4">${sk('height:12px;width:106px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                <div class="col-md-4">${sk('height:12px;width:112px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
            </div>
        </div>

        ${isBroadsheet ? `
            <div class="surface-card p-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div>
                        ${sk('height:18px;width:260px;', 'mb-2')}
                        ${sk('height:12px;width:180px;', 'lobey-skeleton--subtle')}
                    </div>
                    <div class="d-flex gap-2">
                        ${sk('height:32px;width:150px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:32px;width:160px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:48px;">Rank</th>
                                <th class="sticky-col" style="min-width:180px;">Student</th>
                                <th>Adm. No</th>
                                <th class="text-center">Math</th>
                                <th class="text-center">English</th>
                                <th class="text-center">Science</th>
                                <th class="text-center">Social</th>
                                <th class="text-center">Civic</th>
                                <th class="text-center">Total</th>
                                <th class="text-center">Average</th>
                                <th class="text-center">Pos</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { widths: ['24px'], sticky: true },
                                { type: 'stack', widths: ['74%', '62%', '80%'], subWidth: '42%', sticky: true },
                                { widths: ['76px', '82px', '70px'] },
                                { align: 'center', widths: ['42px'] },
                                { align: 'center', widths: ['42px'] },
                                { align: 'center', widths: ['42px'] },
                                { align: 'center', widths: ['42px'] },
                                { align: 'center', widths: ['42px'] },
                                { align: 'center', widths: ['52px'] },
                                { align: 'center', widths: ['48px'] },
                                { type: 'pill', align: 'center', widths: ['36px'] }
                            ], 8)}
                        </tbody>
                    </table>
                </div>
            </div>
        ` : `
            <div class="row g-4">
                <!-- Left Ranked Roster -->
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-2 pb-2 mb-2 border-bottom border-secondary border-opacity-10">
                            ${sk('height:13px;width:96px;')}
                            ${sk('height:12px;width:78px;', 'lobey-skeleton--subtle')}
                        </div>
                        <div class="d-flex flex-column gap-2">
                            ${Array.from({ length: 5 }).map((_, i) => `
                                <div class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2">
                                    <div class="flex-grow-1">
                                        ${sk(`height:14px;width:${58 + (i % 3) * 12}%;`, 'mb-1')}
                                        ${sk('height:11px;width:44%;', 'lobey-skeleton--subtle')}
                                    </div>
                                    <div class="text-end">
                                        ${sk('height:14px;width:44px;', 'mb-1 ms-auto')}
                                        ${sk('height:10px;width:28px;', 'ms-auto lobey-skeleton--subtle')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <!-- Right Branded Report Card Preview Sheet -->
                <div class="col-lg-8">
                    <div class="lobey-receipt-sheet">
                        <div class="d-flex justify-content-between align-items-start flex-wrap gap-3 pb-3 mb-3" style="border-bottom: 1px solid var(--lobey-border-strong);">
                            <div class="d-flex align-items-center gap-3">
                                ${sk('width:52px;height:52px;border-radius:12px;flex-shrink:0;')}
                                <div>
                                    ${sk('height:22px;width:210px;', 'mb-2')}
                                    ${sk('height:12px;width:160px;', 'lobey-skeleton--subtle')}
                                </div>
                            </div>
                            ${sk('height:26px;width:136px;', 'lobey-skeleton--pill')}
                        </div>

                        <div class="row g-2 mb-4">
                            ${Array.from({ length: 8 }).map(() => `
                                <div class="col-6 col-md-3">
                                    <div class="surface-inset p-2">
                                        ${sk('height:10px;width:58%;', 'mb-1 lobey-skeleton--subtle')}
                                        ${sk('height:14px;width:78%;')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>

                        <table class="lobey-table mb-3">
                            <thead>
                                <tr>
                                    <th>Subject</th>
                                    <th>CA 1</th>
                                    <th>CA 2</th>
                                    <th>Exam</th>
                                    <th class="text-end">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${skeletonTableRows([
                                    { widths: ['68%', '56%', '76%', '62%'] },
                                    { widths: ['34px'] },
                                    { widths: ['34px'] },
                                    { widths: ['38px'] },
                                    { align: 'end', widths: ['44px'] }
                                ], 5)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `}
    `);
}

/**
 * Matches mountSectionsPromotionView (/sections?tab=matrix|sections)
 */
export function renderSectionsPromotionSkeleton(activeTab = 'matrix') {
    const isSections = activeTab === 'sections';
    return wrapStatus('Loading sections and promotion matrix...', `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:190px;', 'mb-2')}
                ${sk('height:36px;width:320px;max-width:80vw;')}
            </div>
            <div class="d-flex gap-2">
                ${sk('height:34px;width:162px;', 'lobey-skeleton--btn')}
                ${sk('height:34px;width:154px;', 'lobey-skeleton--btn')}
            </div>
        </div>

        <!-- 4 Executive KPI Cards -->
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            ${sk('height:12px;width:108px;')}
                            ${sk('height:28px;width:28px;border-radius:0.5rem;')}
                        </div>
                        ${sk('height:32px;width:64px;', 'mb-2')}
                        ${sk('height:11px;width:72%;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            `).join('')}
        </div>

        <!-- Sub-Nav Tabs -->
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-4" style="border-bottom: 1px solid var(--lobey-border-subtle);">
            <div class="d-flex gap-2">
                ${sk('height:32px;width:186px;', isSections ? 'lobey-skeleton--btn lobey-skeleton--subtle' : 'lobey-skeleton--btn')}
                ${sk('height:32px;width:158px;', isSections ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
            ${sk('height:32px;width:220px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
        </div>

        ${isSections ? `
            <!-- 4 Section Cards Grid (Nursery, Primary, JSS, SSS) -->
            <div class="row g-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-md-6">
                        <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                            <div>
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <div class="d-flex align-items-center gap-2">
                                        ${sk('height:20px;width:110px;')}
                                        ${sk('height:20px;width:64px;', 'lobey-skeleton--pill')}
                                    </div>
                                    ${sk('height:22px;width:72px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:12px;width:82%;', 'mb-3 lobey-skeleton--subtle')}
                                <div class="surface-inset p-3 mb-3 d-flex flex-column gap-2">
                                    <div class="d-flex justify-content-between align-items-center">
                                        ${sk('height:12px;width:96px;', 'lobey-skeleton--subtle')}
                                        ${sk('height:14px;width:68px;')}
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center">
                                        ${sk('height:12px;width:120px;', 'lobey-skeleton--subtle')}
                                        ${sk('height:14px;width:54px;')}
                                    </div>
                                </div>
                            </div>
                            <div class="d-flex justify-content-between align-items-center pt-2 border-top border-secondary border-opacity-10">
                                ${sk('height:12px;width:84px;', 'lobey-skeleton--subtle')}
                                ${sk('height:30px;width:92px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        ` : `
            <!-- Section Progression Strip -->
            <div class="d-flex flex-wrap gap-3 mb-4">
                ${Array.from({ length: 3 }).map(() => `
                    <div class="surface-card p-3" style="min-width:min(170px,100%);flex:1;">
                        <div class="d-flex justify-content-between mb-2">
                            ${sk('height:20px;width:44px;')}
                            ${sk('height:12px;width:36px;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:15px;width:70%;', 'mb-1')}
                        ${sk('height:11px;width:54%;', 'lobey-skeleton--subtle')}
                    </div>
                `).join('')}
            </div>

            <!-- Promotion Matrix Table Card -->
            <div class="surface-card p-4">
                <div class="table-responsive">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th>Source Class Arm</th>
                                <th>Action</th>
                                <th>Destination Arm</th>
                                <th>Min Avg</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['68%', '60%', '74%'], subWidth: '40%' },
                                { widths: ['118px'] },
                                { widths: ['148px', '132px', '140px'] },
                                { widths: ['64px'] }
                            ], 5)}
                        </tbody>
                    </table>
                </div>
            </div>
        `}
    `);
}

/**
 * Matches renderBursaryModule (/bursary?tab=ledger|structures|statements|paystack)
 */
export function renderBursarySkeleton(activeTab = 'ledger') {
    const valid = ['ledger', 'structures', 'statements', 'paystack'];
    const tab = valid.includes(activeTab) ? activeTab : 'ledger';

    let bodyHtml = '';

    if (tab === 'structures') {
        bodyHtml = `
            <div class="surface-card p-3 p-md-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        ${sk('height:34px;width:160px;border-radius:0.5rem;')}
                        ${sk('height:34px;width:140px;border-radius:0.5rem;')}
                    </div>
                    ${sk('height:34px;width:150px;', 'lobey-skeleton--btn')}
                </div>
            </div>
            <div class="d-flex flex-column gap-3">
                ${Array.from({ length: 3 }).map(() => `
                    <div class="surface-card p-4">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <div class="d-flex align-items-center gap-2">
                                ${sk('height:18px;width:150px;')}
                                ${sk('height:20px;width:82px;', 'lobey-skeleton--pill')}
                            </div>
                            ${sk('height:30px;width:110px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        </div>
                        <div class="table-responsive">
                            <table class="lobey-table">
                                <thead>
                                    <tr>
                                        <th>Fee Item</th>
                                        <th>Category</th>
                                        <th>Frequency</th>
                                        <th class="text-end">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${skeletonTableRows([
                                        { widths: ['140px', '160px', '120px'] },
                                        { type: 'pill', widths: ['76px', '64px', '82px'] },
                                        { widths: ['68px'] },
                                        { align: 'end', widths: ['78px', '84px', '72px'] }
                                    ], 3)}
                                </tbody>
                            </table>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    } else if (tab === 'statements') {
        bodyHtml = `
            <div class="row g-3 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-lg-3">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                ${sk('height:12px;width:110px;', 'lobey-skeleton--subtle')}
                                ${sk('height:28px;width:28px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:28px;width:65%;', 'mb-2')}
                            ${sk('height:11px;width:80%;', 'lobey-skeleton--subtle')}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <div>
                        ${sk('height:18px;width:210px;', 'mb-2')}
                        ${sk('height:12px;width:260px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:32px;width:130px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
                <div class="table-responsive">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th>Class Arm</th>
                                <th class="text-end">Current (0-30d)</th>
                                <th class="text-end">31-60 Days</th>
                                <th class="text-end">61-90 Days</th>
                                <th class="text-end">90+ Days</th>
                                <th class="text-end">Total Outstanding</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { widths: ['110px', '130px', '95px'] },
                                { align: 'end', widths: ['84px', '76px', '90px'] },
                                { align: 'end', widths: ['84px', '76px', '90px'] },
                                { align: 'end', widths: ['84px', '76px', '90px'] },
                                { align: 'end', widths: ['84px', '76px', '90px'] },
                                { align: 'end', widths: ['96px', '88px', '102px'] }
                            ], 5)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (tab === 'paystack') {
        bodyHtml = `
            <div class="surface-card p-4 mx-auto" style="max-width: 680px;">
                <div class="d-flex justify-content-between align-items-start mb-3">
                    <div>
                        ${sk('height:20px;width:180px;', 'mb-2')}
                        ${sk('height:12px;width:260px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:24px;width:90px;', 'lobey-skeleton--pill')}
                </div>
                <div class="surface-inset p-3 mb-3">
                    ${sk('height:12px;width:110px;', 'mb-2')}
                    ${sk('', 'lobey-skeleton--input mb-2')}
                    ${sk('height:11px;width:70%;', 'lobey-skeleton--subtle')}
                </div>
                <div class="surface-inset p-3 mb-4 d-flex flex-column gap-2">
                    <div class="d-flex justify-content-between align-items-center">
                        ${sk('height:13px;width:100px;')}
                        ${sk('height:14px;width:70px;')}
                    </div>
                    <div class="d-flex justify-content-between align-items-center">
                        ${sk('height:13px;width:120px;')}
                        ${sk('height:14px;width:60px;')}
                    </div>
                    <div class="d-flex justify-content-between align-items-center pt-2 border-top border-secondary border-opacity-10">
                        ${sk('height:16px;width:80px;')}
                        ${sk('height:20px;width:95px;')}
                    </div>
                </div>
                ${sk('height:42px;width:100%;', 'lobey-skeleton--btn')}
            </div>
        `;
    } else {
        bodyHtml = `
            <!-- 3-Col Financial Summary KPI Strip -->
            <div class="row g-3 mb-4">
                ${Array.from({ length: 3 }).map(() => `
                    <div class="col-md-4">
                        <div class="lobey-kpi-card">
                            <div class="d-flex justify-content-between align-items-center mb-2">
                                ${sk('height:12px;width:132px;', 'lobey-skeleton--subtle')}
                                ${sk('height:32px;width:32px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:26px;width:58%;')}
                        </div>
                    </div>
                `).join('')}
            </div>

            <!-- Full-Width Student Balances / Ledger Table Card -->
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="lobey-subtabs">
                            ${sk('height:30px;width:148px;border-radius:0.45rem;')}
                            ${sk('height:30px;width:142px;border-radius:0.45rem;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:36px;width:240px;max-width:100%;border-radius:999px;')}
                    </div>
                    ${sk('height:36px;width:146px;', 'lobey-skeleton--btn')}
                </div>
                <div class="lobey-grid-scroll">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:195px;">Student</th>
                                <th class="text-end">Billed</th>
                                <th class="text-end">Paid</th>
                                <th class="text-end">Balance</th>
                                <th class="text-end">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['72%', '62%', '78%'], subWidth: '46%' },
                                { align: 'end', widths: ['92px', '84px', '98px'] },
                                { align: 'end', widths: ['92px', '84px', '98px'] },
                                { align: 'end', widths: ['92px', '84px', '98px'] },
                                { type: 'btn', align: 'end', widths: ['34px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }

    return wrapStatus('Loading bursary and fee ledger...', `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
            <div>
                ${sk('height:30px;width:240px;', 'mb-2')}
                ${sk('height:13px;width:340px;max-width:85vw;', 'lobey-skeleton--subtle')}
            </div>
            <div class="lobey-subtabs">
                ${sk('height:30px;width:138px;border-radius:0.45rem;', tab === 'ledger' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:132px;border-radius:0.45rem;', tab === 'structures' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:142px;border-radius:0.45rem;', tab === 'statements' ? '' : 'lobey-skeleton--subtle')}
                ${sk('height:30px;width:120px;border-radius:0.45rem;', tab === 'paystack' ? '' : 'lobey-skeleton--subtle')}
            </div>
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches mountCheckoutView (/checkout)
 */
export function renderCheckoutSkeleton() {
    return wrapStatus('Loading fee checkout and receipting...', `
        <div class="lobey-wizard-container">
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:136px;', 'mb-2')}
                    ${sk('height:36px;width:290px;max-width:80vw;')}
                </div>
                ${sk('height:32px;width:106px;', 'lobey-skeleton--btn')}
            </div>

            <!-- Wizard Step Pills -->
            <div class="d-flex flex-wrap gap-2 mb-4">
                ${sk('height:30px;width:136px;', 'lobey-skeleton--pill')}
                ${sk('height:30px;width:148px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                ${sk('height:30px;width:130px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
            </div>

            <!-- Checkout Wizard Surface -->
            <div class="surface-card p-4 p-md-5 mb-5">
                ${sk('height:26px;width:236px;', 'mb-2')}
                ${sk('height:13px;width:68%;', 'mb-4 lobey-skeleton--subtle')}

                <div class="row g-3 mb-4">
                    <div class="col-md-6">${sk('height:12px;width:96px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:108px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:82px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:92px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                </div>

                <div class="d-flex justify-content-end pt-3 border-top border-secondary border-opacity-10">
                    ${sk('height:38px;width:168px;', 'lobey-skeleton--btn')}
                </div>
            </div>

            <!-- Recent Ledger Table -->
            <section>
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:17px;width:196px;')}
                    ${sk('height:12px;width:74px;', 'lobey-skeleton--subtle')}
                </div>
                <div class="surface-card overflow-hidden">
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <thead>
                                <tr>
                                    <th>Receipt</th>
                                    <th>Student</th>
                                    <th>Channel</th>
                                    <th>Amount</th>
                                    <th class="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${skeletonTableRows([
                                    { type: 'stack', widths: ['92px', '84px', '96px'], subWidth: '64px' },
                                    { type: 'stack', widths: ['72%', '60%', '78%'], subWidth: '48%' },
                                    { widths: ['112px', '96px', '120px'] },
                                    { widths: ['84px', '76px', '90px'] },
                                    { type: 'btn', align: 'end', widths: ['68px'] }
                                ], 4)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>
        </div>
    `);
}

/**
 * Matches renderOfficialReceiptHtml() while Paystack callback verification is in flight
 */
export function renderPaymentVerificationSkeleton(reference = '') {
    return wrapStatus('Verifying Paystack payment settlement...', `
        <div class="lobey-receipt-sheet">
            <div class="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-3">
                <div class="d-flex align-items-center gap-3">
                    ${sk('width:52px;height:52px;border-radius:12px;flex-shrink:0;')}
                    <div>
                        <div class="small text-subtle-ink text-uppercase" style="letter-spacing:0.08em;">Verifying Payment Settlement</div>
                        <h2 class="font-editorial h3 text-white mb-0">Confirming with Paystack...</h2>
                        <div class="small text-muted-ink">Crediting the append-only ledger and minting your official receipt</div>
                    </div>
                </div>
                <div class="text-sm-end">
                    <div class="small text-subtle-ink">Reference</div>
                    <div class="font-mono-code text-white small fw-semibold">${escapeHtml(reference || 'Checking...')}</div>
                    ${sk('height:22px;width:128px;', 'lobey-skeleton--pill mt-1 ms-sm-auto')}
                </div>
            </div>

            <div class="lobey-receipt-divider"></div>

            <div class="d-flex flex-column gap-3 py-1">
                ${Array.from({ length: 5 }).map((_, i) => `
                    <div class="row g-2 align-items-center">
                        <div class="col-5 col-sm-4">${sk('height:12px;width:72%;', 'lobey-skeleton--subtle')}</div>
                        <div class="col-7 col-sm-8">${sk(`height:14px;width:${48 + (i % 3) * 14}%;`)}</div>
                    </div>
                `).join('')}
            </div>

            <div class="lobey-receipt-divider"></div>

            <div class="d-flex justify-content-between align-items-center">
                ${sk('height:14px;width:112px;', 'lobey-skeleton--subtle')}
                ${sk('height:32px;width:156px;')}
            </div>
        </div>
    `);
}

/**
 * Matches renderMarketplaceModule (/marketplace - Lobey App Store)
 */
export function renderAppStoreSkeleton() {
    return wrapStatus('Loading Lobey App Store...', `
        <!-- App Store Header -->
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:184px;', 'mb-2')}
                ${sk('height:36px;width:300px;max-width:80vw;')}
            </div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
                ${sk('height:34px;width:260px;border-radius:0.5rem;')}
                ${sk('height:34px;width:112px;', 'lobey-skeleton--btn')}
            </div>
        </div>

        <!-- Editorial Featured Spotlight Banner -->
        <section class="appstore-hero mb-4" aria-hidden="true">
            <div class="row align-items-center g-4">
                <div class="col-lg-8">
                    ${sk('height:12px;width:164px;', 'mb-3 lobey-skeleton--subtle')}
                    <div class="d-flex align-items-center gap-3 mb-3">
                        <div class="lobey-skeleton lobey-skeleton--squircle-sm"></div>
                        ${sk('height:28px;width:260px;max-width:65%;')}
                    </div>
                    ${sk('height:14px;width:92%;max-width:540px;', 'mb-2')}
                    ${sk('height:14px;width:68%;max-width:420px;')}
                </div>
                <div class="col-lg-4 d-flex flex-wrap justify-content-lg-end gap-2">
                    ${sk('height:40px;width:104px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    ${sk('height:40px;width:128px;', 'lobey-skeleton--btn')}
                </div>
            </div>
        </section>

        <!-- Category Filter Pills -->
        <div class="d-flex align-items-center gap-2 overflow-hidden pb-2 mb-4" aria-hidden="true">
            ${[52, 84, 78, 128, 92, 86, 124].map((w) => sk(`height:32px;width:${w}px;flex-shrink:0;`, 'lobey-skeleton--pill')).join('')}
        </div>

        <!-- App Store Listing Grid -->
        <div class="row g-3">
            ${Array.from({ length: 6 }).map(() => `
                <div class="col-md-6 col-xl-4">
                    <article class="appstore-card" aria-hidden="true">
                        <div>
                            <div class="d-flex align-items-center gap-3 mb-3">
                                <div class="lobey-skeleton lobey-skeleton--squircle-sm"></div>
                                <div class="flex-grow-1 min-w-0">
                                    ${sk('height:16px;width:68%;', 'mb-2')}
                                    ${sk('height:12px;width:52%;', 'lobey-skeleton--subtle')}
                                </div>
                            </div>
                            ${sk('height:13px;width:96%;', 'mb-2')}
                            ${sk('height:13px;width:78%;', 'mb-3')}
                        </div>
                        <div class="d-flex justify-content-between align-items-center gap-2 pt-3 border-top border-secondary border-opacity-10">
                            ${sk('height:12px;width:86px;', 'lobey-skeleton--subtle')}
                            <div class="d-flex align-items-center gap-2">
                                ${sk('height:13px;width:44px;', 'lobey-skeleton--subtle')}
                                ${sk('height:30px;width:72px;', 'lobey-skeleton--btn')}
                            </div>
                        </div>
                    </article>
                </div>
            `).join('')}
        </div>
    `);
}

/**
 * Matches mountMarketplaceView (Encrypted Module Vault in workspace-views.js)
 */
export function renderMarketplaceVaultSkeleton() {
    return wrapStatus('Loading integrations vault...', `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:146px;', 'mb-2')}
                ${sk('height:36px;width:290px;max-width:80vw;')}
            </div>
            ${sk('height:32px;width:106px;', 'lobey-skeleton--btn')}
        </div>
        <div class="row g-3">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-lg-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                            <div class="flex-grow-1">
                                ${sk('height:12px;width:74px;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:18px;width:56%;')}
                            </div>
                            ${sk('height:22px;width:78px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:13px;width:94%;', 'mb-2')}
                        ${sk('height:13px;width:74%;', 'mb-4')}
                        <div class="mt-auto pt-3 border-top border-secondary border-opacity-10">
                            ${sk('height:12px;width:96px;', 'mb-2')}
                            ${sk('', 'lobey-skeleton--input mb-3')}
                            ${sk('height:36px;width:100%;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>
    `);
}

/**
 * Matches mountTerminalsView (/terminals)
 */
export function renderTerminalsSkeleton() {
    return wrapStatus('Loading authorized shared terminals...', `
        <div class="lobey-wizard-container">
            <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:136px;', 'mb-2')}
                    ${sk('height:36px;width:300px;max-width:80vw;')}
                </div>
                ${sk('height:32px;width:106px;', 'lobey-skeleton--btn')}
            </div>

            <div class="surface-card p-4 mb-4">
                ${sk('height:17px;width:154px;', 'mb-2')}
                ${sk('height:13px;width:82%;', 'mb-3 lobey-skeleton--subtle')}
                <div class="d-flex gap-2 flex-wrap">
                    ${sk('min-width:min(220px,100%);flex:1;', 'lobey-skeleton--input')}
                    ${sk('height:38px;width:156px;', 'lobey-skeleton--btn')}
                </div>
            </div>

            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:17px;width:142px;')}
                    ${sk('height:12px;width:82px;', 'lobey-skeleton--subtle')}
                </div>
                ${Array.from({ length: 3 }).map((_, i) => `
                    <div class="list-row-item d-flex justify-content-between align-items-center gap-3 flex-wrap">
                        <div class="flex-grow-1">
                            ${sk(`height:15px;width:${44 + (i % 2) * 14}%;`, 'mb-2')}
                            ${sk('height:12px;width:144px;', 'lobey-skeleton--subtle')}
                        </div>
                        <div class="d-flex align-items-center gap-2">
                            ${sk('height:22px;width:78px;', 'lobey-skeleton--pill')}
                            ${sk('height:30px;width:108px;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `);
}

/**
 * Matches renderCredentialsVaultConfig (inside /settings?tab=credentials)
 */
export function renderCredentialsVaultSkeleton() {
    return wrapStatus('Loading encrypted integration vault...', `
        <div class="surface-card p-4 mb-4">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                <div class="flex-grow-1">
                    <div class="d-flex align-items-center gap-2 mb-2">
                        ${sk('height:18px;width:236px;')}
                        ${sk('height:22px;width:96px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:13px;width:420px;max-width:92%;', 'lobey-skeleton--subtle')}
                </div>
                ${sk('height:34px;width:148px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
        </div>
        <div class="row g-3">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-md-6">
                    <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                        <div>
                            <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
                                <div class="d-flex align-items-center gap-3 min-w-0">
                                    ${sk('', 'lobey-skeleton--squircle-sm')}
                                    <div class="min-w-0">
                                        ${sk('height:16px;width:148px;', 'mb-2')}
                                        ${sk('height:12px;width:98px;', 'lobey-skeleton--subtle')}
                                    </div>
                                </div>
                                ${sk('height:22px;width:82px;', 'lobey-skeleton--pill')}
                            </div>
                            ${sk('height:13px;width:92%;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:13px;width:72%;', 'mb-4 lobey-skeleton--subtle')}
                        </div>
                        <div class="d-flex justify-content-between align-items-center pt-3 border-top border-secondary border-opacity-10">
                            ${sk('height:12px;width:118px;', 'lobey-skeleton--subtle')}
                            ${sk('height:32px;width:116px;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>
    `);
}

/**
 * Shared layout-matched skeleton for the AI Configuration Cockpit
 * Used in both /settings?tab=ai_config and /data-tools?tab=ai-config
 */
export function renderAiCockpitSkeleton() {
    return wrapStatus(`
        <div class="lobey-ai-cockpit">
            <!-- Header Bar -->
            <div class="lobey-ai-header">
                <div class="d-flex align-items-center gap-2">
                    <div class="lobey-ai-brand-badge">
                        ${sk('width:30px;height:30px;border-radius:8px;')}
                    </div>
                    <div>
                        <div class="d-flex align-items-center gap-2">
                            ${sk('height:16px;width:115px;')}
                            ${sk('height:18px;width:72px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:11px;width:175px;', 'mt-1 lobey-skeleton--subtle')}
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <div class="lobey-ai-tabs-nav d-none d-sm-flex">
                        ${sk('height:28px;width:64px;border-radius:6px;')}
                        ${sk('height:28px;width:82px;border-radius:6px;', 'lobey-skeleton--subtle')}
                        ${sk('height:28px;width:88px;border-radius:6px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:28px;width:104px;', 'lobey-skeleton--pill')}
                    ${sk('height:28px;width:28px;border-radius:6px;', 'lobey-skeleton--subtle')}
                </div>
            </div>

            <!-- Chat Thread -->
            <div class="lobey-ai-chat-thread">
                <!-- Active Session Banner -->
                <div class="lobey-ai-session-banner d-flex justify-content-between align-items-center">
                    <div class="d-flex align-items-center gap-2">
                        ${sk('width:8px;height:8px;border-radius:50%;')}
                        ${sk('height:13px;width:160px;')}
                    </div>
                    <div class="d-flex gap-1">
                        ${sk('width:24px;height:24px;border-radius:4px;', 'lobey-skeleton--subtle')}
                        ${sk('width:24px;height:24px;border-radius:4px;', 'lobey-skeleton--subtle')}
                    </div>
                </div>

                <!-- Assistant Welcome Message -->
                <div class="lobey-ai-msg lobey-ai-msg--assistant">
                    <div class="lobey-ai-msg-avatar">
                        ${sk('width:28px;height:28px;border-radius:8px;')}
                    </div>
                    <div class="lobey-ai-bubble" style="max-width: 92%;">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            ${sk('height:13px;width:130px;')}
                            ${sk('width:20px;height:20px;border-radius:4px;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:14px;width:85%;', 'mb-2')}
                        ${sk('height:14px;width:68%;', 'mb-3')}

                        <!-- Quick Prompts Grid Placeholder -->
                        <div class="mt-3">
                            <div class="d-flex align-items-center gap-2 mb-2">
                                ${sk('width:14px;height:14px;border-radius:50%;')}
                                ${sk('height:12px;width:180px;')}
                            </div>
                            <div class="lobey-ai-prompt-grid mb-3">
                                ${Array.from({ length: 4 }).map(() => `
                                    <div class="surface-card p-2 d-flex flex-column gap-1" style="border:1px solid var(--lobey-border-subtle);border-radius:0.5rem;">
                                        <div class="d-flex align-items-center gap-2">
                                            ${sk('width:14px;height:14px;border-radius:3px;')}
                                            ${sk('height:12px;width:60%;')}
                                        </div>
                                        ${sk('height:10px;width:88%;', 'lobey-skeleton--subtle')}
                                    </div>
                                `).join('')}
                            </div>

                            <div class="d-flex align-items-center gap-2 mb-2">
                                ${sk('width:14px;height:14px;border-radius:50%;')}
                                ${sk('height:12px;width:160px;')}
                            </div>
                            <div class="lobey-ai-prompt-grid">
                                ${Array.from({ length: 4 }).map(() => `
                                    <div class="surface-card p-2 d-flex flex-column gap-1" style="border:1px solid var(--lobey-border-subtle);border-radius:0.5rem;">
                                        <div class="d-flex align-items-center gap-2">
                                            ${sk('width:14px;height:14px;border-radius:3px;')}
                                            ${sk('height:12px;width:55%;')}
                                        </div>
                                        ${sk('height:10px;width:85%;', 'lobey-skeleton--subtle')}
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Live Thinking Orb Card Placeholder -->
                <div class="lobey-ai-msg lobey-ai-msg--assistant">
                    <div class="lobey-ai-msg-avatar">
                        ${sk('width:28px;height:28px;border-radius:8px;')}
                    </div>
                    <div class="lobey-ai-bubble p-0 bg-transparent border-0 shadow-none">
                        <div class="lobey-ai-thinking-card d-flex align-items-center gap-3 p-3">
                            ${sk('width:44px;height:44px;border-radius:50%;flex-shrink:0;')}
                            <div class="flex-grow-1">
                                <div class="d-flex align-items-center gap-2 mb-1">
                                    ${sk('height:14px;width:150px;')}
                                    ${sk('width:6px;height:6px;border-radius:50%;')}
                                </div>
                                ${sk('height:11px;width:230px;max-width:85%;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Composer -->
            <div class="lobey-ai-composer">
                <div class="lobey-ai-input-wrap d-flex align-items-center gap-2 px-3 py-2">
                    ${sk('width:28px;height:28px;border-radius:6px;flex-shrink:0;', 'lobey-skeleton--subtle')}
                    ${sk('height:22px;flex-grow:1;', 'lobey-skeleton--subtle')}
                    ${sk('width:32px;height:32px;border-radius:50%;flex-shrink:0;')}
                </div>
            </div>
        </div>
    `, 'Loading AI configuration assistant...');
}

/**
 * Shared layout-matched skeleton for the Institutional Controls Suite
 * Used in /settings?tab=controls
 */
export function renderControlsSuiteSkeleton() {
    return wrapStatus(`
        <!-- Top Save Bar & Mode Status -->
        <div class="lobey-save-bar mb-4 d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div class="d-flex align-items-center gap-2 flex-wrap">
                ${sk('width:16px;height:16px;border-radius:50%;')}
                ${sk('height:14px;width:180px;')}
                ${sk('height:18px;width:160px;', 'lobey-skeleton--pill')}
                ${sk('height:12px;width:140px;', 'lobey-skeleton--subtle d-none d-md-inline')}
            </div>
            ${sk('height:32px;width:120px;', 'lobey-skeleton--btn')}
        </div>

        <!-- Controls Suite Sub-Tabs -->
        <div class="lobey-subtabs mb-4">
            ${sk('height:30px;width:176px;', 'lobey-skeleton--btn')}
            ${sk('height:30px;width:188px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:30px;width:150px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
        </div>

        <!-- Body -->
        <div class="row g-4">
            <div class="col-lg-7">
                <div class="surface-card p-4 mb-4">
                    ${sk('height:18px;width:240px;', 'mb-2')}
                    ${sk('height:13px;width:90%;', 'mb-4 lobey-skeleton--subtle')}

                    <div class="row g-3 mb-4">
                        <div class="col-md-6">
                            <div class="surface-inset p-3 h-100">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    ${sk('width:24px;height:24px;border-radius:6px;')}
                                    ${sk('height:18px;width:52px;', 'lobey-skeleton--pill')}
                                </div>
                                ${sk('height:15px;width:75%;', 'mb-2')}
                                ${sk('height:12px;width:90%;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        <div class="col-md-6">
                            <div class="surface-inset p-3 h-100">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    ${sk('width:24px;height:24px;border-radius:6px;')}
                                </div>
                                ${sk('height:15px;width:70%;', 'mb-2')}
                                ${sk('height:12px;width:88%;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                    </div>

                    <div class="d-flex flex-column gap-2">
                        ${Array.from({ length: 4 }).map(() => `
                            <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-3">
                                <div class="flex-grow-1">
                                    ${sk('height:14px;width:60%;', 'mb-1')}
                                    ${sk('height:11px;width:80%;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:22px;width:44px;', 'lobey-skeleton--pill')}
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
            <div class="col-lg-5">
                <div class="surface-card p-4">
                    ${sk('height:16px;width:170px;', 'mb-2')}
                    ${sk('height:12px;width:85%;', 'mb-3 lobey-skeleton--subtle')}
                    <div class="d-flex flex-column gap-2 mb-4">
                        ${Array.from({ length: 3 }).map(() => `
                            <div class="surface-inset p-2 d-flex justify-content-between align-items-center">
                                ${sk('height:13px;width:55%;')}
                                ${sk('height:18px;width:68px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>
                    ${sk('height:12px;width:110px;', 'mb-2')}
                    ${sk('', 'lobey-skeleton--input mb-3')}
                    ${sk('height:34px;width:100%;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
            </div>
        </div>
    `, 'Loading institutional controls...');
}

/**
 * Matches renderSettingsWorkspace (/settings?tab=plan|academics|credentials|general|branding|website|ai_config|controls)
 */
export function renderSettingsSkeleton(activeTab = 'academics') {
    const valid = ['plan', 'academics', 'credentials', 'general', 'branding', 'website', 'ai_config', 'controls'];
    const tab = valid.includes(activeTab) ? activeTab : 'academics';

    let bodyHtml = '';
    if (tab === 'ai_config') {
        bodyHtml = renderAiCockpitSkeleton();
    } else if (tab === 'controls') {
        bodyHtml = renderControlsSuiteSkeleton();
    } else if (tab === 'academics') {
        bodyHtml = `
            <div class="surface-card p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                    <div>
                        ${sk('height:18px;width:210px;', 'mb-2')}
                        ${sk('height:13px;width:360px;max-width:90%;', 'lobey-skeleton--subtle')}
                    </div>
                    <div class="d-flex flex-wrap gap-2">
                        ${sk('height:30px;width:96px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:30px;width:112px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:30px;width:104px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    </div>
                </div>
                <div class="row g-3">
                    <div class="col-lg-7">
                        <div class="surface-inset p-3 d-flex flex-column gap-3">
                            ${Array.from({ length: 3 }).map(() => `
                                <div class="d-flex align-items-center gap-2">
                                    ${sk('height:34px;flex:1;border-radius:0.5rem;')}
                                    ${sk('height:34px;width:88px;border-radius:0.5rem;')}
                                    ${sk('height:34px;width:34px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                    <div class="col-lg-5">
                        <div class="surface-inset p-3 h-100">
                            ${sk('height:15px;width:154px;', 'mb-2')}
                            ${sk('height:12px;width:82%;', 'mb-3 lobey-skeleton--subtle')}
                            ${sk('height:46px;width:100%;border-radius:0.5rem;', 'mb-3')}
                            <div class="d-flex justify-content-between align-items-center">
                                ${sk('height:28px;width:84px;')}
                                ${sk('height:24px;width:92px;', 'lobey-skeleton--pill')}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                    ${sk('height:18px;width:196px;')}
                    ${sk('height:34px;width:142px;', 'lobey-skeleton--btn')}
                </div>
                <div class="table-responsive">
                    <table class="lobey-table">
                        <tbody>
                            ${skeletonTableRows([
                                { widths: ['56px', '56px', '56px'] },
                                { widths: ['74px', '74px', '74px'] },
                                { widths: ['74px', '74px', '74px'] },
                                { widths: ['132px', '118px', '140px'] },
                                { type: 'btn', align: 'end', widths: ['36px'] }
                            ], 5)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (tab === 'credentials') {
        bodyHtml = renderCredentialsVaultSkeleton();
    } else if (tab === 'general') {
        bodyHtml = `
            <div class="row g-4">
                <div class="col-lg-7">
                    <div class="surface-card p-4">
                        ${sk('height:18px;width:206px;', 'mb-2')}
                        ${sk('height:13px;width:84%;', 'mb-4 lobey-skeleton--subtle')}
                        <div class="row g-3 mb-3">
                            <div class="col-md-6">
                                ${sk('height:12px;width:108px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:118px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:96px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:124px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                        </div>
                        ${sk('height:38px;width:184px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
                <div class="col-lg-5">
                    <div class="surface-card p-4">
                        ${sk('height:16px;width:176px;', 'mb-2')}
                        ${sk('height:12px;width:78%;', 'mb-3 lobey-skeleton--subtle')}
                        ${sk('height:190px;width:100%;border-radius:0.6rem;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            </div>
        `;
    } else if (tab === 'branding') {
        bodyHtml = `
            <div class="row g-4">
                <div class="col-lg-6">
                    <div class="surface-card p-4">
                        ${sk('height:18px;width:196px;', 'mb-2')}
                        ${sk('height:13px;width:88%;', 'mb-4 lobey-skeleton--subtle')}
                        ${Array.from({ length: 5 }).map(() => `
                            <div class="mb-3">
                                ${sk('height:12px;width:128px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                        `).join('')}
                        ${sk('height:38px;width:100%;', 'lobey-skeleton--btn')}
                    </div>
                </div>
                <div class="col-lg-6">
                    <div class="surface-card p-4">
                        ${sk('height:13px;width:180px;', 'mb-3 lobey-skeleton--subtle')}
                        <div class="surface-inset p-4">
                            <div class="d-flex align-items-center gap-3 pb-3 mb-3 border-bottom border-secondary border-opacity-25">
                                ${sk('width:52px;height:52px;border-radius:10px;flex-shrink:0;')}
                                <div class="flex-grow-1">
                                    ${sk('height:20px;width:62%;', 'mb-2')}
                                    ${sk('height:12px;width:80%;', 'lobey-skeleton--subtle')}
                                </div>
                            </div>
                            ${sk('height:13px;width:54%;', 'mb-4')}
                            <div class="d-flex justify-content-between pt-4 mt-4 border-top border-secondary border-opacity-10">
                                ${sk('height:12px;width:48%;', 'lobey-skeleton--subtle')}
                                ${sk('height:28px;width:110px;')}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (tab === 'website') {
        bodyHtml = `
            <div class="wb-studio">
                <div class="surface-card p-3 p-md-4 mb-4">
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                        <div class="flex-grow-1">
                            ${sk('height:20px;width:220px;', 'mb-2')}
                            ${sk('height:13px;width:360px;max-width:90%;', 'lobey-skeleton--subtle')}
                        </div>
                        <div class="d-flex gap-2">
                            ${sk('height:34px;width:116px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            ${sk('height:34px;width:118px;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                </div>
                <div class="row g-4 align-items-start">
                    <div class="col-xl-5 col-lg-5">
                        <div class="surface-card p-4">
                            <div class="d-flex gap-2 mb-4">
                                ${Array.from({ length: 4 }).map(() => sk('height:30px;flex:1;')).join('')}
                            </div>
                            <div class="row g-2 mb-3">
                                ${Array.from({ length: 4 }).map(() => `
                                    <div class="col-6">
                                        <div class="surface-inset p-2">
                                            ${sk('height:74px;width:100%;', 'mb-2')}
                                            ${sk('height:13px;width:70%;', 'mb-1')}
                                            ${sk('height:10px;width:48%;', 'lobey-skeleton--subtle')}
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="col-xl-7 col-lg-7">
                        <div class="surface-card p-4">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                ${sk('height:14px;width:168px;')}
                                ${sk('height:28px;width:112px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:380px;width:100%;border-radius:0.65rem;')}
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else {
        // 'plan' - Usage Quota Hero Card + Billing Cadence Toggle + 3 Tier Cards
        bodyHtml = `
            <div class="surface-card p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                    <div>
                        <div class="d-flex align-items-center gap-2 mb-2">
                            ${sk('height:22px;width:154px;')}
                            ${sk('height:22px;width:82px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:13px;width:320px;max-width:85%;', 'lobey-skeleton--subtle')}
                    </div>
                    <div class="lobey-subtabs">
                        ${sk('height:30px;width:96px;', 'lobey-skeleton--btn')}
                        ${sk('height:30px;width:128px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    </div>
                </div>
                ${sk('height:8px;width:100%;border-radius:999px;', 'mb-3')}
                <div class="row g-2">
                    ${Array.from({ length: 4 }).map(() => `
                        <div class="col-6 col-md-3">
                            <div class="surface-inset p-2">
                                ${sk('height:11px;width:62%;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:18px;width:48%;')}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
            <div class="row g-4">
                ${Array.from({ length: 3 }).map(() => `
                    <div class="col-md-4">
                        <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                            <div>
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    ${sk('height:20px;width:104px;')}
                                    ${sk('height:22px;width:82px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:28px;width:64%;', 'my-3')}
                                ${sk('height:13px;width:92%;', 'mb-2')}
                                ${sk('height:13px;width:74%;', 'mb-4')}
                                <div class="d-flex flex-column gap-2 mb-4">
                                    ${sk('height:13px;width:84%;')}
                                    ${sk('height:13px;width:78%;')}
                                    ${sk('height:13px;width:88%;')}
                                    ${sk('height:13px;width:66%;')}
                                </div>
                            </div>
                            ${sk('height:36px;width:100%;', 'lobey-skeleton--btn')}
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }

    return wrapStatus('Loading workspace settings...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:196px;', 'mb-2')}
                ${sk('height:36px;width:276px;max-width:85vw;')}
            </div>
            ${sk('height:38px;width:214px;border-radius:0.6rem;')}
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches renderSupportWorkspace (/support) - School <-> Superadmin Relay Desk
 */
export function renderSupportWorkspaceSkeleton() {
    return wrapStatus('Loading Support Workspace...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:218px;', 'mb-2')}
                ${sk('height:36px;width:254px;max-width:82vw;')}
            </div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
                ${sk('height:34px;width:102px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:34px;width:176px;', 'lobey-skeleton--btn')}
            </div>
        </div>
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-6 col-md-3">
                    <div class="lobey-kpi-card">
                        ${sk('height:13px;width:112px;', 'mb-2 lobey-skeleton--subtle')}
                        ${sk('height:28px;width:72px;')}
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="surface-card p-3 p-md-4">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div class="d-flex flex-wrap align-items-center gap-2 flex-grow-1">
                    ${sk('height:38px;width:280px;max-width:100%;border-radius:999px;')}
                    <div class="lobey-subtabs d-none d-md-inline-flex">
                        ${sk('height:30px;width:54px;', 'lobey-skeleton--btn')}
                        ${sk('height:30px;width:66px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:30px;width:74px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:30px;width:78px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    </div>
                </div>
                ${sk('height:14px;width:82px;', 'lobey-skeleton--subtle')}
            </div>
            <div class="lobey-grid-scroll">
                <table class="lobey-table">
                    <thead>
                        <tr>
                            <th class="sticky-col" style="min-width:220px;">Ticket &amp; Subject</th>
                            <th>Category</th>
                            <th>Priority</th>
                            <th>Status</th>
                            <th class="text-end">Last Activity</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${skeletonTableRows([
                            { type: 'stack', widths: ['84%', '70%', '90%', '76%'], subWidth: '64%', sticky: true },
                            { widths: ['112px', '96px', '124px', '104px'] },
                            { type: 'pill', widths: ['68px', '76px', '64px', '72px'] },
                            { type: 'pill', widths: ['138px', '124px', '96px', '132px'] },
                            { align: 'end', widths: ['74px', '68px', '82px', '64px'] }
                        ], 5)}
                    </tbody>
                </table>
            </div>
        </div>
    `);
}

/**
 * Matches Support Ticket Thread Slide-Over Drawer (both School & Office Superadmin)
 */
export function renderSupportThreadSkeleton({ isOffice = false } = {}) {
    return wrapStatus('Loading conversation thread...', `
        ${isOffice ? `
            <div class="surface-inset p-3 mb-3">
                <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                    <div class="flex-grow-1">
                        ${sk('height:15px;width:190px;', 'mb-2')}
                        ${sk('height:12px;width:240px;max-width:90%;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:30px;width:118px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
                <div class="row g-2 pt-2 border-top border-secondary border-opacity-10">
                    <div class="col-sm-4">${sk('height:32px;width:100%;border-radius:0.5rem;')}</div>
                    <div class="col-sm-4">${sk('height:32px;width:100%;border-radius:0.5rem;')}</div>
                    <div class="col-sm-4">${sk('height:32px;width:100%;border-radius:0.5rem;')}</div>
                </div>
            </div>
        ` : `
            <div class="d-flex justify-content-between align-items-center gap-2 pb-3 mb-3 border-bottom border-secondary border-opacity-10">
                <div class="d-flex gap-2">
                    ${sk('height:24px;width:146px;', 'lobey-skeleton--pill')}
                    ${sk('height:24px;width:72px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                </div>
                ${sk('height:30px;width:112px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
        `}
        <div class="surface-inset p-3 mb-3 d-flex justify-content-between align-items-center">
            ${sk('height:14px;width:196px;')}
            ${sk('height:14px;width:18px;', 'lobey-skeleton--subtle')}
        </div>
        <div class="lobey-support-thread">
            ${[
                { cls: 'is-school', lines: ['92%', '74%'] },
                { cls: 'is-superadmin', lines: ['88%', '96%', '58%'] },
                { cls: 'is-school', lines: ['78%', '46%'] }
            ].map((b) => `
                <div class="lobey-thread-msg ${b.cls}">
                    <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
                        <div class="d-flex align-items-center gap-2">
                            ${sk('height:14px;width:128px;')}
                            ${sk('height:18px;width:88px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:12px;width:54px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${b.lines.map((w, idx) => sk(`height:12px;width:${w};`, idx < b.lines.length - 1 ? 'mb-2 lobey-skeleton--subtle' : 'lobey-skeleton--subtle')).join('')}
                </div>
            `).join('')}
        </div>
    `);
}

/**
 * Matches renderTeacherPortalApp (/teacher-portal)
 */
export function renderTeacherPortalSkeleton() {
    return wrapStatus('Loading Teacher Portal...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:186px;', 'mb-2')}
                ${sk('height:36px;width:290px;max-width:84vw;')}
            </div>
            ${sk('height:26px;width:142px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
        </div>
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-6 col-lg-3">
                    <div class="lobey-kpi-card">
                        ${sk('height:13px;width:110px;', 'mb-2 lobey-skeleton--subtle')}
                        ${sk('height:30px;width:68px;', 'mb-2')}
                        ${sk('height:12px;width:78%;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-md-3 col-6">
                    <div class="surface-card p-3">
                        ${sk('width:24px;height:24px;border-radius:6px;', 'mb-2')}
                        ${sk('height:14px;width:78%;', 'mb-2')}
                        ${sk('height:11px;width:62%;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="row g-4">
            <div class="col-lg-4">
                <div class="surface-card p-4 h-100">
                    ${sk('height:17px;width:162px;', 'mb-2')}
                    ${sk('height:12px;width:82%;', 'mb-3 lobey-skeleton--subtle')}
                    <div class="d-flex flex-wrap gap-2">
                        ${[112, 128, 96, 134, 108, 120].map((w) => sk(`height:26px;width:${w}px;`, 'lobey-skeleton--pill')).join('')}
                    </div>
                </div>
            </div>
            <div class="col-lg-8">
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
                        ${sk('height:17px;width:168px;')}
                        ${sk('height:32px;width:190px;border-radius:0.5rem;')}
                    </div>
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <thead>
                                <tr><th>Adm. No</th><th>Student</th><th>Class</th><th>Guardian</th></tr>
                            </thead>
                            <tbody>
                                ${skeletonTableRows([
                                    { widths: ['84px', '88px', '82px'] },
                                    { widths: ['156px', '138px', '168px'] },
                                    { type: 'pill', widths: ['74px', '68px', '80px'] },
                                    { widths: ['148px', '132px', '156px'] }
                                ], 5)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches renderResultCheckerApp (/result-checker)
 */
export function renderResultCheckerSkeleton() {
    return wrapStatus('Loading Result PIN Checker...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:196px;', 'mb-2')}
                ${sk('height:36px;width:248px;max-width:82vw;')}
            </div>
            <div class="lobey-subtabs">
                ${sk('height:32px;width:124px;', 'lobey-skeleton--btn')}
                ${sk('height:32px;width:198px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
        </div>
        <div class="row g-4">
            <div class="col-lg-4">
                <div class="surface-card p-4">
                    ${sk('height:17px;width:154px;', 'mb-2')}
                    ${sk('height:12px;width:88%;', 'mb-3 lobey-skeleton--subtle')}
                    ${Array.from({ length: 3 }).map(() => `
                        <div class="mb-3">
                            ${sk('height:11px;width:112px;', 'mb-2')}
                            ${sk('', 'lobey-skeleton--input')}
                        </div>
                    `).join('')}
                    ${sk('height:38px;width:100%;', 'lobey-skeleton--btn')}
                </div>
            </div>
            <div class="col-lg-8">
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-start gap-2 pb-3 mb-3 border-bottom border-secondary border-opacity-10">
                        <div>
                            ${sk('height:12px;width:190px;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:22px;width:224px;', 'mb-2')}
                            ${sk('height:12px;width:260px;max-width:90%;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:26px;width:128px;', 'lobey-skeleton--pill')}
                    </div>
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <tbody>
                                ${skeletonTableRows([
                                    { widths: ['148px', '132px', '160px'] },
                                    { widths: ['42px'] },
                                    { widths: ['42px'] },
                                    { widths: ['48px'] },
                                    { type: 'pill', widths: ['44px'] }
                                ], 5)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `);
}

/**
 * Matches renderCbtApp (/cbt?tab=bank|runner|results)
 */
export function renderCbtSkeleton(activeTab = 'bank') {
    const valid = ['bank', 'runner', 'results'];
    const tab = valid.includes(activeTab) ? activeTab : 'bank';

    let bodyHtml = '';

    if (tab === 'runner') {
        bodyHtml = `
            <div class="surface-card p-4 mx-auto" style="max-width: 680px;">
                ${sk('height:20px;width:240px;', 'mb-2')}
                ${sk('height:13px;width:95%;', 'mb-4 lobey-skeleton--subtle')}
                <div class="mb-3">
                    ${sk('height:12px;width:150px;', 'mb-2')}
                    ${sk('', 'lobey-skeleton--input')}
                </div>
                <div class="mb-4">
                    ${sk('height:12px;width:180px;', 'mb-2')}
                    ${sk('', 'lobey-skeleton--input')}
                </div>
                ${sk('height:42px;width:260px;', 'lobey-skeleton--btn')}
            </div>
        `;
    } else if (tab === 'results') {
        bodyHtml = `
            <div class="surface-card p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        ${sk('height:34px;width:260px;border-radius:0.5rem;')}
                        ${sk('height:14px;width:190px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:34px;width:210px;', 'lobey-skeleton--btn')}
                </div>
            </div>
            <div class="row g-3 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-md-3">
                        <div class="surface-inset p-3 text-center">
                            ${sk('height:12px;width:80px;', 'mb-2 mx-auto lobey-skeleton--subtle')}
                            ${sk('height:26px;width:60px;', 'mx-auto')}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <div>
                        ${sk('height:18px;width:200px;', 'mb-2')}
                        ${sk('height:12px;width:240px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:24px;width:100px;', 'lobey-skeleton--pill')}
                </div>
                <div class="table-responsive">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th>Candidate</th>
                                <th>Adm. No</th>
                                <th class="text-center">Raw Score</th>
                                <th class="text-center">Scaled Score</th>
                                <th>Status</th>
                                <th class="text-end">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['70%', '58%', '76%'], subWidth: '40%' },
                                { widths: ['80px', '74px', '88px'] },
                                { align: 'center', widths: ['52px'] },
                                { align: 'center', widths: ['52px'] },
                                { type: 'pill', widths: ['90px', '78px', '84px'] },
                                { type: 'btn', align: 'end', widths: ['36px'] }
                            ], 6)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else {
        bodyHtml = `
            <div class="surface-card p-3 p-md-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="d-flex flex-wrap align-items-center gap-2 flex-grow-1">
                        ${sk('height:38px;max-width:320px;width:100%;border-radius:999px;')}
                        ${sk('height:36px;width:180px;', 'lobey-skeleton--input d-none d-md-block')}
                    </div>
                    <div class="d-flex gap-2">
                        ${sk('height:36px;width:160px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                        ${sk('height:36px;width:144px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
            </div>
            <div class="row g-3">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-md-6">
                        <div class="surface-card p-4 h-100 d-flex flex-column justify-content-between">
                            <div>
                                <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
                                    <div class="flex-grow-1">
                                        ${sk('height:18px;width:72%;', 'mb-2')}
                                        ${sk('height:12px;width:54%;', 'lobey-skeleton--subtle')}
                                    </div>
                                    ${sk('height:22px;width:76px;', 'lobey-skeleton--pill')}
                                </div>
                                <div class="d-flex flex-wrap gap-2 mb-3">
                                    ${sk('height:22px;width:82px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                    ${sk('height:22px;width:96px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                    ${sk('height:22px;width:74px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                </div>
                            </div>
                            <div class="d-flex justify-content-between align-items-center pt-3 border-top border-secondary border-opacity-10">
                                ${sk('height:12px;width:118px;', 'lobey-skeleton--subtle')}
                                <div class="d-flex gap-2">
                                    ${sk('height:30px;width:84px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                                    ${sk('height:30px;width:98px;', 'lobey-skeleton--btn')}
                                </div>
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }

    return wrapStatus('Loading CBT & Offline Exam engine...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:206px;', 'mb-2')}
                ${sk('height:36px;width:280px;max-width:85vw;')}
            </div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
                ${sk('height:38px;width:186px;border-radius:0.6rem;', 'lobey-skeleton--subtle')}
            </div>
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches renderStaffRbacModule (/users & /staff?tab=parents|students|staff|roles)
 */
export function renderStaffRbacSkeleton(activeTab = 'roles') {
    const valid = ['parents', 'students', 'staff', 'roles'];
    const tab = valid.includes(activeTab) ? activeTab : 'roles';

    let bodyHtml = '';

    if (tab === 'roles') {
        bodyHtml = `
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-1 pb-2 mb-2 border-bottom border-secondary border-opacity-10">
                            ${sk('height:14px;width:110px;')}
                            ${sk('height:26px;width:82px;', 'lobey-skeleton--btn')}
                        </div>
                        <div class="d-flex flex-column gap-2">
                            ${Array.from({ length: 5 }).map((_, i) => `
                                <div class="surface-inset p-3">
                                    <div class="d-flex justify-content-between align-items-center mb-1">
                                        ${sk(`height:14px;width:${56 + (i % 3) * 10}%;`)}
                                        ${sk('height:18px;width:54px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                                    </div>
                                    ${sk('height:11px;width:68%;', 'lobey-skeleton--subtle')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
                <div class="col-lg-8">
                    <div class="surface-card p-4">
                        <div class="d-flex justify-content-between align-items-center gap-2 pb-3 mb-3 border-bottom border-secondary border-opacity-10">
                            <div>
                                ${sk('height:20px;width:196px;', 'mb-2')}
                                ${sk('height:12px;width:240px;', 'lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:32px;width:118px;', 'lobey-skeleton--btn')}
                        </div>
                        <div class="row g-3 mb-4">
                            ${Array.from({ length: 4 }).map(() => `
                                <div class="col-md-6">
                                    ${sk('height:12px;width:96px;', 'mb-2')}
                                    ${sk('', 'lobey-skeleton--input')}
                                </div>
                            `).join('')}
                        </div>
                        <div class="row g-2">
                            ${Array.from({ length: 6 }).map(() => `
                                <div class="col-sm-6">
                                    <div class="surface-inset p-3 d-flex justify-content-between align-items-center">
                                        ${sk('height:13px;width:64%;')}
                                        ${sk('height:20px;width:38px;', 'lobey-skeleton--pill')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else {
        const titleMap = {
            parents: 'Parents & Guardians',
            students: 'Student Portals',
            staff: 'Teachers & Staff'
        };
        const btnMap = {
            parents: '+ Add Parent',
            students: '+ Add Student',
            staff: '+ Add Staff'
        };

        bodyHtml = `
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3">
                        <div class="d-flex justify-content-between align-items-center px-1 pb-2 mb-2 border-bottom border-secondary border-opacity-10">
                            ${sk('height:14px;width:130px;')}
                            ${sk('height:26px;width:86px;', 'lobey-skeleton--btn')}
                        </div>
                        <div class="mb-2">
                            ${sk('', 'lobey-skeleton--input')}
                        </div>
                        <div class="d-flex flex-column gap-1">
                            ${Array.from({ length: 5 }).map((_, i) => `
                                <div class="surface-inset p-2 px-3">
                                    <div class="d-flex justify-content-between align-items-center gap-2">
                                        <div class="d-flex align-items-center gap-2 min-w-0 flex-grow-1">
                                            ${sk('width:8px;height:8px;border-radius:50%;flex-shrink:0;')}
                                            <div class="min-w-0 flex-grow-1">
                                                ${sk(`height:14px;width:${60 + (i % 3) * 12}%;`, 'mb-1')}
                                                ${sk('height:10px;width:80%;', 'lobey-skeleton--subtle')}
                                            </div>
                                        </div>
                                        ${sk('height:18px;width:56px;', 'lobey-skeleton--pill flex-shrink-0')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
                <div class="col-lg-8">
                    <div class="surface-card p-4 mb-3">
                        <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                            <div class="d-flex align-items-center gap-3">
                                ${sk('width:48px;height:48px;border-radius:50%;flex-shrink:0;')}
                                <div>
                                    <div class="d-flex align-items-center gap-2 mb-1">
                                        ${sk('height:20px;width:180px;')}
                                        ${sk('height:20px;width:70px;', 'lobey-skeleton--pill')}
                                    </div>
                                    ${sk('height:12px;width:190px;', 'lobey-skeleton--subtle')}
                                </div>
                            </div>
                            <div class="d-flex gap-2">
                                ${sk('height:32px;width:110px;', 'lobey-skeleton--btn')}
                            </div>
                        </div>

                        <div class="row g-3 mb-4">
                            <div class="col-md-6">
                                ${sk('height:12px;width:80px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:95px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:90px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                            <div class="col-md-6">
                                ${sk('height:12px;width:110px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                        </div>

                        <div class="surface-inset p-3">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                ${sk('height:15px;width:160px;')}
                                ${sk('height:24px;width:90px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            </div>
                            <div class="d-flex flex-column gap-2">
                                ${Array.from({ length: 2 }).map(() => `
                                    <div class="surface-inset p-2 rounded d-flex justify-content-between align-items-center">
                                        <div class="d-flex align-items-center gap-2">
                                            ${sk('width:32px;height:32px;border-radius:6px;')}
                                            <div>
                                                ${sk('height:13px;width:130px;', 'mb-1')}
                                                ${sk('height:10px;width:90px;', 'lobey-skeleton--subtle')}
                                            </div>
                                        </div>
                                        ${sk('height:22px;width:22px;border-radius:4px;', 'lobey-skeleton--subtle')}
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    return wrapStatus('Loading User Configuration Suite...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:248px;', 'mb-2')}
                ${sk('height:36px;width:300px;max-width:85vw;')}
            </div>
            ${sk('height:34px;width:132px;', 'lobey-skeleton--btn')}
        </div>
        <div class="lobey-subtabs mb-4">
            ${sk('height:32px;width:162px;', tab === 'parents' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:138px;', tab === 'students' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:146px;', tab === 'staff' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:128px;', tab === 'roles' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches renderProfileConfigPage (/profile?tab=details|security|preferences|access)
 */
export function renderProfileConfigSkeleton(activeTab = 'details') {
    const valid = ['details', 'security', 'preferences', 'access'];
    const tab = valid.includes(activeTab) ? activeTab : 'details';

    let bodyHtml = '';

    if (tab === 'security') {
        bodyHtml = `
            <div class="surface-card p-4 mb-4">
                ${sk('height:17px;width:160px;', 'mb-2')}
                ${sk('height:12px;width:240px;', 'mb-3 lobey-skeleton--subtle')}
                <div class="row g-3 mb-3">
                    <div class="col-md-4">${sk('height:12px;width:110px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-4">${sk('height:12px;width:95px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-4">${sk('height:12px;width:120px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                </div>
                ${sk('height:36px;width:150px;', 'lobey-skeleton--btn')}
            </div>
            <div class="surface-card p-4">
                ${sk('height:17px;width:190px;', 'mb-2')}
                ${sk('height:12px;width:280px;', 'mb-3 lobey-skeleton--subtle')}
                <div class="d-flex align-items-center gap-2 mb-3">
                    ${sk('height:38px;width:160px;', 'lobey-skeleton--input')}
                    ${sk('height:36px;width:120px;', 'lobey-skeleton--btn')}
                </div>
            </div>
        `;
    } else if (tab === 'preferences') {
        bodyHtml = `
            <div class="surface-card p-4">
                ${sk('height:17px;width:170px;', 'mb-2')}
                ${sk('height:12px;width:260px;', 'mb-4 lobey-skeleton--subtle')}
                <div class="d-flex flex-column gap-3">
                    ${Array.from({ length: 3 }).map(() => `
                        <div class="surface-inset p-3 d-flex justify-content-between align-items-center">
                            <div>
                                ${sk('height:14px;width:150px;', 'mb-1')}
                                ${sk('height:11px;width:220px;', 'lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:22px;width:44px;', 'lobey-skeleton--pill')}
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    } else if (tab === 'access') {
        bodyHtml = `
            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <div>
                        ${sk('height:17px;width:180px;', 'mb-2')}
                        ${sk('height:12px;width:240px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:32px;width:120px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
                <div class="table-responsive">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th>Device / Browser</th>
                                <th>IP Address</th>
                                <th>Last Active</th>
                                <th class="text-end">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['140px', '160px', '120px'], subWidth: '90px' },
                                { widths: ['110px'] },
                                { widths: ['95px'] },
                                { type: 'btn', align: 'end', widths: ['70px'] }
                            ], 3)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else {
        bodyHtml = `
            <div class="surface-card p-4 mb-3">
                ${sk('height:17px;width:176px;', 'mb-3')}
                <div class="row g-3 mb-3">
                    <div class="col-md-6">${sk('height:12px;width:92px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:104px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:88px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                    <div class="col-md-6">${sk('height:12px;width:112px;', 'mb-2')}${sk('', 'lobey-skeleton--input')}</div>
                </div>
                ${sk('height:36px;width:148px;', 'lobey-skeleton--btn')}
            </div>
        `;
    }

    return wrapStatus('Loading account profile & security...', `
        <div class="prof-shell">
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:136px;', 'mb-2')}
                    ${sk('height:36px;width:210px;')}
                </div>
                ${sk('height:32px;width:118px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
            <div class="prof-identity-card mb-4">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
                    <div class="d-flex align-items-center gap-3">
                        ${sk('width:56px;height:56px;', 'lobey-skeleton--circle')}
                        <div>
                            <div class="d-flex align-items-center gap-2 mb-2">
                                ${sk('height:20px;width:164px;')}
                                ${sk('height:22px;width:82px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:12px;width:214px;', 'lobey-skeleton--subtle')}
                        </div>
                    </div>
                    ${sk('height:34px;width:154px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                </div>
            </div>
            <div class="lobey-subtabs mb-4">
                ${sk('height:32px;width:104px;', tab === 'details' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:118px;', tab === 'security' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:112px;', tab === 'preferences' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:96px;', tab === 'access' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
            ${bodyHtml}
        </div>
    `);
}

/**
 * Matches renderDataToolsModule (/data-tools?tab=import|export|ai-config|sync)
 */
export function renderDataToolsSkeleton(activeTab = 'import') {
    const valid = ['import', 'export', 'ai-config', 'sync'];
    const tab = valid.includes(activeTab) ? activeTab : 'import';
    let bodyHtml = '';

    if (tab === 'ai-config') {
        bodyHtml = renderAiCockpitSkeleton();
    } else if (tab === 'sync') {
        bodyHtml = `
            <div class="row g-3 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-md-3">
                        <div class="lobey-kpi-card">
                            ${sk('height:13px;width:108px;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:28px;width:72px;')}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="surface-card p-4">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    ${sk('height:18px;width:196px;')}
                    ${sk('height:32px;width:136px;', 'lobey-skeleton--btn')}
                </div>
                <div class="d-flex flex-column gap-2">
                    ${Array.from({ length: 4 }).map(() => `
                        <div class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2">
                            <div class="flex-grow-1">
                                ${sk('height:14px;width:54%;', 'mb-2')}
                                ${sk('height:11px;width:36%;', 'lobey-skeleton--subtle')}
                            </div>
                            ${sk('height:24px;width:82px;', 'lobey-skeleton--pill')}
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    } else if (tab === 'export') {
        bodyHtml = `
            <div class="lobey-collapsible-stack mb-4">
                <!-- Section 1: Server Backup (Authoritative MySQL) -->
                <div class="surface-card p-4 mb-3">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div class="d-flex align-items-center gap-2">
                            ${sk('width:18px;height:18px;border-radius:4px;')}
                            <div>
                                ${sk('height:16px;width:280px;', 'mb-1')}
                                ${sk('height:12px;width:360px;max-width:85%;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        ${sk('height:22px;width:110px;', 'lobey-skeleton--pill')}
                    </div>
                    <div class="row g-3">
                        <div class="col-md-4">
                            <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                <div class="mb-3">
                                    <div class="d-flex align-items-center gap-2 mb-1">
                                        ${sk('width:16px;height:16px;border-radius:3px;')}
                                        ${sk('height:15px;width:160px;')}
                                    </div>
                                    ${sk('height:11px;width:95%;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:32px;width:100%;', 'lobey-skeleton--btn')}
                            </div>
                        </div>
                        <div class="col-md-4">
                            <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                <div class="mb-3">
                                    <div class="d-flex align-items-center gap-2 mb-1">
                                        ${sk('width:16px;height:16px;border-radius:3px;')}
                                        ${sk('height:15px;width:150px;')}
                                    </div>
                                    ${sk('height:11px;width:95%;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:32px;width:100%;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            </div>
                        </div>
                        <div class="col-md-4">
                            <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                <div class="mb-3">
                                    <div class="d-flex align-items-center gap-2 mb-1">
                                        ${sk('width:16px;height:16px;border-radius:3px;')}
                                        ${sk('height:15px;width:140px;')}
                                    </div>
                                    ${sk('height:11px;width:95%;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:32px;width:100%;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Section 2: Instant Offline Local Exports -->
                <div class="surface-card p-4 mb-3">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div class="d-flex align-items-center gap-2">
                            ${sk('width:18px;height:18px;border-radius:4px;')}
                            <div>
                                ${sk('height:16px;width:240px;', 'mb-1')}
                                ${sk('height:12px;width:320px;max-width:85%;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        ${sk('height:22px;width:130px;', 'lobey-skeleton--pill')}
                    </div>
                    <div class="row g-3">
                        ${Array.from({ length: 4 }).map(() => `
                            <div class="col-md-6">
                                <div class="surface-inset p-3 h-100 d-flex flex-column justify-content-between">
                                    <div class="mb-3">
                                        ${sk('height:15px;width:180px;', 'mb-2')}
                                        ${sk('height:11px;width:88%;', 'lobey-skeleton--subtle')}
                                    </div>
                                    <div class="d-flex gap-2">
                                        ${sk('height:30px;width:90px;', 'lobey-skeleton--btn')}
                                        ${sk('height:30px;width:90px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <!-- Section 3: Recent Export Audit Log -->
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <div class="d-flex align-items-center gap-2">
                            ${sk('width:18px;height:18px;border-radius:4px;')}
                            <div>
                                ${sk('height:16px;width:200px;', 'mb-1')}
                                ${sk('height:12px;width:260px;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                        ${sk('height:22px;width:80px;', 'lobey-skeleton--pill')}
                    </div>
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <thead>
                                <tr>
                                    <th>Format</th>
                                    <th>Scope</th>
                                    <th>Rows</th>
                                    <th>Size</th>
                                    <th>Downloaded By</th>
                                    <th>Timestamp</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${skeletonTableRows([
                                    { type: 'pill', widths: ['60px', '72px', '54px'] },
                                    { widths: ['110px', '130px', '95px'] },
                                    { widths: ['45px'] },
                                    { widths: ['55px'] },
                                    { widths: ['80px'] },
                                    { widths: ['105px'] }
                                ], 4)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    } else {
        bodyHtml = `
            <div class="surface-card p-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                    <div class="flex-grow-1">
                        ${sk('height:18px;width:320px;max-width:90%;', 'mb-2')}
                        ${sk('height:13px;width:380px;max-width:92%;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:32px;width:168px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
                <div class="row g-3 align-items-end">
                    <div class="col-md-7">
                        ${sk('height:12px;width:128px;', 'mb-2')}
                        ${sk('height:74px;width:100%;border-radius:0.75rem;')}
                    </div>
                    <div class="col-md-5">
                        ${sk('height:12px;width:118px;', 'mb-2')}
                        ${sk('', 'lobey-skeleton--input')}
                    </div>
                </div>
            </div>
        `;
    }

    return wrapStatus('Loading Data Tools & Sync Inspector...', `
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
                ${sk('height:13px;width:248px;', 'mb-2')}
                ${sk('height:36px;width:316px;max-width:85vw;')}
            </div>
            <div class="d-flex flex-wrap gap-2">
                ${sk('height:32px;width:120px;', tab === 'import' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:124px;', tab === 'export' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:132px;', tab === 'ai-config' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:32px;width:116px;', tab === 'sync' ? 'lobey-skeleton--btn' : 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
        </div>
        ${bodyHtml}
    `);
}

/**
 * Matches renderStudentParentPortal (/portal standalone & embedded)
 */
export function renderStudentPortalSkeleton({ embedded = false } = {}) {
    const contentHtml = `
        <div class="surface-card p-4 mb-4">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                <div>
                    ${sk('height:13px;width:142px;', 'mb-2 lobey-skeleton--subtle')}
                    ${sk('height:28px;width:236px;', 'mb-2')}
                    ${sk('height:13px;width:210px;', 'lobey-skeleton--subtle')}
                </div>
                ${sk('height:36px;width:190px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
            </div>
        </div>
        <div class="row g-3 mb-4">
            ${Array.from({ length: 3 }).map(() => `
                <div class="col-sm-4">
                    <div class="lobey-kpi-card">
                        ${sk('height:13px;width:110px;', 'mb-2 lobey-skeleton--subtle')}
                        ${sk('height:28px;width:92px;', 'mb-2')}
                        ${sk('height:12px;width:72%;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="lobey-subtabs mb-4">
            ${sk('height:32px;width:96px;', 'lobey-skeleton--btn')}
            ${sk('height:32px;width:112px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:108px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:118px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
        </div>
        <div class="surface-card p-4">
            <div class="d-flex justify-content-between align-items-center mb-3">
                ${sk('height:18px;width:196px;')}
                ${sk('height:32px;width:132px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
            <div class="table-responsive">
                <table class="lobey-table">
                    <tbody>
                        ${skeletonTableRows([
                            { widths: ['164px', '142px', '172px'] },
                            { widths: ['46px'] },
                            { widths: ['46px'] },
                            { widths: ['52px'] },
                            { type: 'pill', widths: ['56px'] }
                        ], 5)}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    if (embedded) {
        return wrapStatus('Loading Student & Parent portal...', `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:196px;', 'mb-2')}
                    ${sk('height:36px;width:274px;max-width:82vw;')}
                </div>
                <div class="d-flex gap-2">
                    ${sk('height:34px;width:146px;', 'lobey-skeleton--btn')}
                    ${sk('height:34px;width:128px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
            </div>
            ${contentHtml}
        `);
    }

    return wrapStatus('Loading Student & Parent portal...', `
        <div class="min-vh-100 d-flex flex-column" style="background: var(--lobey-bg-canvas);">
            <header class="os-topbar" aria-hidden="true">
                <div class="d-flex align-items-center gap-2">
                    ${sk('width:30px;height:30px;border-radius:0.5rem;')}
                    <div>
                        ${sk('height:14px;width:142px;', 'mb-1')}
                        ${sk('height:10px;width:82px;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2">
                    ${sk('height:30px;width:96px;border-radius:0.5rem;', 'd-none d-sm-block lobey-skeleton--subtle')}
                    ${sk('height:30px;width:30px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                    ${sk('height:30px;width:82px;border-radius:0.5rem;')}
                </div>
            </header>
            <main class="container py-4 flex-grow-1" style="max-width: 960px;">
                ${contentHtml}
            </main>
        </div>
    `);
}

/**
 * Matches mountMandatorySchoolOnboarding (/onboarding)
 */
export function renderMandatoryOnboardingSkeleton() {
    return wrapStatus('Loading Verified School Onboarding Wizard...', `
        <div class="min-vh-100 d-flex flex-column" style="background: var(--lobey-bg-canvas);">
            <header class="os-topbar" aria-hidden="true">
                <div class="d-flex align-items-center gap-2">
                    ${sk('width:30px;height:30px;border-radius:0.5rem;')}
                    <div>
                        ${sk('height:14px;width:152px;', 'mb-1')}
                        ${sk('height:10px;width:176px;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2">
                    ${sk('height:24px;width:82px;', 'lobey-skeleton--pill d-none d-sm-block')}
                    ${sk('height:30px;width:144px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                </div>
            </header>
            <main class="container py-4 py-md-5 flex-grow-1" style="max-width: 860px;">
                <div class="mb-4">
                    ${sk('height:24px;width:214px;', 'lobey-skeleton--pill mb-2')}
                    ${sk('height:38px;width:390px;max-width:90%;', 'mb-2')}
                    ${sk('height:14px;width:480px;max-width:94%;', 'lobey-skeleton--subtle')}
                </div>
                <div class="surface-card p-3 mb-4 border border-primary border-opacity-25">
                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                        <div class="flex-grow-1">
                            ${sk('height:14px;width:290px;max-width:90%;', 'mb-2')}
                            ${sk('height:12px;width:96%;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:12px;width:72%;', 'lobey-skeleton--subtle')}
                        </div>
                        ${sk('height:32px;width:148px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
                <div class="surface-card p-4 p-md-5">
                    <div class="surface-inset p-3 mb-4">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            ${sk('height:14px;width:76%;')}
                            ${sk('height:20px;width:70px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                        </div>
                        <div class="row g-3">
                            ${Array.from({ length: 2 }).map(() => `
                                <div class="col-md-6">
                                    ${sk('height:12px;width:76%;', 'mb-2')}
                                    ${sk('height:36px;width:100%;', 'lobey-skeleton--input')}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                    <div class="d-flex flex-wrap gap-2 pb-3 mb-4 border-bottom border-secondary border-opacity-10">
                        ${[112, 108, 118, 114, 102].map((w, i) => sk(`height:30px;width:${w}px;`, `lobey-skeleton--pill ${i === 0 ? '' : 'lobey-skeleton--subtle'}`)).join('')}
                    </div>
                    <div class="d-flex flex-column gap-2 mb-4">
                        ${Array.from({ length: 3 }).map(() => `
                            <div class="surface-inset p-3 d-flex justify-content-between align-items-center">
                                ${sk('height:15px;width:58%;')}
                                ${sk('height:14px;width:18px;', 'lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>
                    <div class="row g-3 mb-3">
                        ${Array.from({ length: 8 }).map(() => `
                            <div class="col-md-6">
                                ${sk('height:12px;width:110px;', 'mb-2')}
                                ${sk('', 'lobey-skeleton--input')}
                            </div>
                        `).join('')}
                    </div>
                    <div class="surface-inset p-3 mt-3 mb-4">
                        ${sk('height:14px;width:94%;', 'lobey-skeleton--subtle')}
                    </div>
                    <div class="d-flex justify-content-end">
                        ${sk('height:38px;width:168px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
            </main>
        </div>
    `);
}

/**
 * Generic 2-column tabbed workspace skeleton (fallback utility)
 */
export function renderWorkspaceSplitSkeleton(label = 'Loading workspace...') {
    return wrapStatus(label, `
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-4">
            <div>
                ${sk('height:13px;width:168px;', 'mb-2')}
                ${sk('height:36px;width:290px;max-width:85vw;')}
            </div>
            <div class="d-flex flex-wrap gap-2">
                ${sk('height:34px;width:128px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                ${sk('height:34px;width:142px;', 'lobey-skeleton--btn')}
            </div>
        </div>
        <div class="d-flex flex-wrap gap-2 pb-3 mb-4" style="border-bottom: 1px solid var(--lobey-border-subtle);">
            ${sk('height:32px;width:124px;', 'lobey-skeleton--btn')}
            ${sk('height:32px;width:136px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            ${sk('height:32px;width:118px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
        </div>
        <div class="row g-4">
            <div class="col-lg-5">
                <div class="surface-card p-4">
                    ${sk('height:18px;width:186px;', 'mb-2')}
                    ${sk('height:13px;width:82%;', 'mb-4 lobey-skeleton--subtle')}
                    ${Array.from({ length: 4 }).map(() => `
                        <div class="mb-3">
                            ${sk('height:12px;width:112px;', 'mb-2')}
                            ${sk('', 'lobey-skeleton--input')}
                        </div>
                    `).join('')}
                    ${sk('height:38px;width:100%;', 'lobey-skeleton--btn')}
                </div>
            </div>
            <div class="col-lg-7">
                <div class="surface-card p-4">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        ${sk('height:18px;width:190px;')}
                        ${sk('height:24px;width:82px;', 'lobey-skeleton--pill')}
                    </div>
                    <div class="table-responsive">
                        <table class="lobey-table">
                            <tbody>
                                ${skeletonTableRows([
                                    { type: 'stack', widths: ['74%', '62%', '80%'], subWidth: '48%' },
                                    { type: 'pill', widths: ['78px', '92px', '70px'] },
                                    { type: 'btn', align: 'end', widths: ['84px'] }
                                ], 5)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `);
}

export function renderWorkflowStudioSkeleton() {
    return wrapStatus('Loading Workflow Studio...', `
        <div class="wf-catalog-wrap">
            <div class="wf-catalog-header">
                <div>
                    <div class="d-flex align-items-center gap-2 mb-2">
                        ${sk('height:22px;width:158px;border-radius:6px;')}
                        ${sk('height:13px;width:168px;', 'lobey-skeleton--subtle')}
                    </div>
                    ${sk('height:30px;width:164px;', 'mb-2')}
                    ${sk('height:13px;width:420px;max-width:84vw;', 'lobey-skeleton--subtle')}
                </div>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    ${sk('height:34px;width:210px;border-radius:8px;', 'lobey-skeleton--subtle')}
                    ${sk('height:34px;width:112px;border-radius:8px;', 'lobey-skeleton--subtle')}
                    ${sk('height:34px;width:142px;border-radius:8px;', 'lobey-skeleton--subtle')}
                    ${sk('height:34px;width:124px;border-radius:8px;')}
                </div>
            </div>
            <div class="row g-3 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-md-3">
                        <div class="wf-kpi-card">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                ${sk('height:12px;width:106px;', 'lobey-skeleton--subtle')}
                                ${sk('width:16px;height:16px;border-radius:4px;')}
                            </div>
                            ${sk('height:28px;width:58px;', 'mb-2')}
                            ${sk('height:11px;width:120px;', 'lobey-skeleton--subtle')}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div class="d-flex flex-wrap gap-2">
                    ${[108, 152, 128, 96, 92, 102].map((w) => sk(`height:30px;width:${w}px;border-radius:999px;`, 'lobey-skeleton--subtle')).join('')}
                </div>
                ${sk('height:34px;width:220px;border-radius:8px;', 'lobey-skeleton--subtle')}
            </div>
            <div class="row g-3">
                ${Array.from({ length: 6 }).map(() => `
                    <div class="col-12 col-md-6 col-lg-4">
                        <div class="wf-app-card" style="pointer-events:none;">
                            <div>
                                <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
                                    <div class="d-flex align-items-center gap-2">
                                        ${sk('width:40px;height:40px;border-radius:10px;')}
                                        <div>
                                            ${sk('height:15px;width:156px;', 'mb-1')}
                                            ${sk('height:11px;width:110px;', 'lobey-skeleton--subtle')}
                                        </div>
                                    </div>
                                    ${sk('height:20px;width:52px;border-radius:6px;', 'lobey-skeleton--subtle')}
                                </div>
                                ${sk('height:12px;width:92%;', 'mb-2 lobey-skeleton--subtle')}
                                ${sk('height:12px;width:74%;', 'mb-3 lobey-skeleton--subtle')}
                                ${sk('height:38px;width:100%;border-radius:8px;', 'mb-3 lobey-skeleton--subtle')}
                            </div>
                            <div class="d-flex align-items-center gap-2 pt-2">
                                ${sk('height:34px;width:100%;border-radius:8px;')}
                                ${sk('height:34px;width:38px;border-radius:8px;', 'lobey-skeleton--subtle')}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `);
}

/**
 * Dispatcher: returns the 1:1 layout-matched skeleton for every authenticated OS route
 */
export function renderRouteSkeleton(effectivePath = '/', urlParams = null) {
    switch (effectivePath) {
        case '/':
            return renderOsLauncherSkeleton();
        case '/workflows':
            return renderWorkflowStudioSkeleton();
        case '/overview':
            return renderOverviewDashboardSkeleton();
        case '/directory':
            return renderDirectorySkeleton(urlParams?.get?.('tab') || 'students');
        case '/academics':
            return renderAcademicsSkeleton(urlParams);
        case '/report-cards':
            return renderReportCardsSkeleton(urlParams?.get?.('view') || 'cards');
        case '/sections':
            return renderSectionsPromotionSkeleton(urlParams?.get?.('tab') || 'matrix');
        case '/bursary':
            return renderBursarySkeleton(urlParams?.get?.('tab') || 'ledger');
        case '/checkout':
            return renderCheckoutSkeleton();
        case '/marketplace':
            return renderAppStoreSkeleton();
        case '/terminals':
            return renderTerminalsSkeleton();
        case '/support':
            return renderSupportWorkspaceSkeleton();
        case '/cbt':
            return renderCbtSkeleton(urlParams?.get?.('tab') || 'bank');
        case '/teacher-portal':
            return renderTeacherPortalSkeleton();
        case '/result-checker':
            return renderResultCheckerSkeleton();
        case '/users':
            return renderStaffRbacSkeleton(urlParams?.get?.('tab') || 'parents');
        case '/staff':
            return renderStaffRbacSkeleton(urlParams?.get?.('tab') || 'roles');
        case '/profile':
            return renderProfileConfigSkeleton(urlParams?.get?.('tab') || 'details');
        case '/data-tools':
            return renderDataToolsSkeleton(urlParams?.get?.('tab') || 'import');
        case '/portal':
            return renderStudentPortalSkeleton({ embedded: true });
        case '/onboarding':
            return renderMandatoryOnboardingSkeleton();
        case '/settings':
            return renderSettingsSkeleton(urlParams?.get?.('tab') || 'academics');
        default:
            return renderOsLauncherSkeleton();
    }
}


// ============================================================================
// OFFICE SUPERADMIN COMMAND CENTER SKELETONS (/admin)
// ============================================================================

export function renderSuperadminTabSkeleton(tab = 'overview') {
    if (tab === 'workflows') {
        return renderWorkflowStudioSkeleton();
    }
    if (tab === 'support') {
        return wrapStatus('Loading Support Relay Desk...', `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:238px;', 'mb-2')}
                    ${sk('height:36px;width:256px;max-width:82vw;')}
                </div>
                ${sk('height:34px;width:138px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
            </div>
            <div class="row g-3 mb-4">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="col-6 col-lg-3">
                        <div class="lobey-kpi-card">
                            ${sk('height:13px;width:118px;', 'mb-2 lobey-skeleton--subtle')}
                            ${sk('height:28px;width:64px;')}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="surface-card p-3 p-md-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    ${sk('height:38px;width:290px;max-width:100%;border-radius:999px;')}
                    <div class="d-none d-md-flex gap-2">
                        ${sk('height:34px;width:140px;border-radius:0.5rem;')}
                        ${sk('height:34px;width:130px;border-radius:0.5rem;')}
                        ${sk('height:34px;width:135px;border-radius:0.5rem;')}
                    </div>
                </div>
                <div class="lobey-grid-scroll">
                    <table class="lobey-table">
                        <thead>
                            <tr>
                                <th class="sticky-col" style="min-width:240px;">School &amp; Ticket</th>
                                <th>Subject</th>
                                <th>Category</th>
                                <th>Priority</th>
                                <th>Status</th>
                                <th class="text-end">Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['78%', '64%', '84%', '72%'], subWidth: '62%', sticky: true },
                                { type: 'stack', widths: ['86%', '72%', '92%', '68%'], subWidth: '54%' },
                                { widths: ['92px', '104px', '84px', '96px'] },
                                { type: 'pill', widths: ['72px', '68px', '78px', '64px'] },
                                { type: 'pill', widths: ['108px', '96px', '118px', '88px'] },
                                { align: 'end', widths: ['68px', '74px', '62px', '80px'] }
                            ], 6)}
                        </tbody>
                    </table>
                </div>
            </div>
        `);
    }

    if (tab === 'tenants') {
        return wrapStatus('Loading schools directory...', `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:210px;', 'mb-2')}
                    ${sk('height:36px;width:260px;')}
                </div>
                <div class="d-flex flex-wrap gap-2">
                    ${sk('height:34px;width:150px;border-radius:0.5rem;')}
                    ${sk('height:34px;width:130px;border-radius:0.5rem;')}
                    ${sk('height:34px;width:230px;border-radius:0.5rem;')}
                </div>
            </div>
            <div class="surface-card p-3">
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Institution</th>
                                <th>Owner / Principal</th>
                                <th>Status</th>
                                <th>Plan</th>
                                <th class="text-end">Students</th>
                                <th class="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { type: 'stack', widths: ['76%', '62%', '84%'], subWidth: '58%' },
                                { type: 'stack', widths: ['66%', '58%', '74%'], subWidth: '72%' },
                                { type: 'pill', widths: ['92px', '104px', '84px'] },
                                { type: 'pill', widths: ['74px', '82px', '68px'] },
                                { align: 'end', widths: ['42px', '54px', '38px'] },
                                { type: 'btn', align: 'end', widths: ['82px'] }
                            ], 6)}
                        </tbody>
                    </table>
                </div>
            </div>
        `);
    }

    if (tab === 'registries') {
        return wrapStatus('Loading global registries...', `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:180px;', 'mb-2')}
                    ${sk('height:36px;width:310px;')}
                </div>
                <div class="d-flex gap-2">
                    ${sk('height:34px;width:168px;', 'lobey-skeleton--btn')}
                    ${sk('height:34px;width:156px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                    ${sk('height:34px;width:148px;', 'lobey-skeleton--btn lobey-skeleton--subtle')}
                </div>
            </div>
            <div class="row g-4">
                <div class="col-lg-4">
                    <div class="surface-card p-3 d-flex flex-column gap-2">
                        ${Array.from({ length: 5 }).map(() => `
                            <div class="surface-inset p-3">
                                ${sk('height:15px;width:68%;', 'mb-2')}
                                ${sk('height:11px;width:48%;', 'lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div class="col-lg-8">
                    <div class="surface-card p-4">
                        ${sk('height:20px;width:220px;', 'mb-3')}
                        <div class="row g-2 mb-3">
                            <div class="col-md-4">${sk('', 'lobey-skeleton--input')}</div>
                            <div class="col-md-5">${sk('', 'lobey-skeleton--input')}</div>
                            <div class="col-md-3">${sk('', 'lobey-skeleton--input')}</div>
                        </div>
                        <div class="row g-3 mb-3">
                            <div class="col-md-6">${sk('height:110px;width:100%;border-radius:0.5rem;')}</div>
                            <div class="col-md-6">${sk('height:110px;width:100%;border-radius:0.5rem;')}</div>
                        </div>
                        ${sk('height:36px;width:210px;', 'lobey-skeleton--btn')}
                    </div>
                </div>
            </div>
        `);
    }

    if (tab === 'banners') {
        return wrapStatus('Loading broadcast banners...', `
            <div class="row g-4">
                <div class="col-lg-5">
                    <div class="surface-card p-4">
                        ${sk('height:20px;width:190px;', 'mb-2')}
                        ${sk('height:13px;width:82%;', 'mb-4 lobey-skeleton--subtle')}
                        ${sk('', 'lobey-skeleton--input mb-3')}
                        ${sk('height:84px;width:100%;border-radius:0.5rem;', 'mb-3')}
                        <div class="row g-2 mb-3">
                            <div class="col-4">${sk('', 'lobey-skeleton--input')}</div>
                            <div class="col-4">${sk('', 'lobey-skeleton--input')}</div>
                            <div class="col-4">${sk('', 'lobey-skeleton--input')}</div>
                        </div>
                        ${sk('height:38px;width:100%;', 'lobey-skeleton--btn')}
                    </div>
                </div>
                <div class="col-lg-7">
                    <div class="surface-card p-4 d-flex flex-column gap-2">
                        ${sk('height:20px;width:220px;', 'mb-3')}
                        ${Array.from({ length: 3 }).map(() => `
                            <div class="surface-inset p-3">
                                ${sk('height:16px;width:54%;', 'mb-2')}
                                ${sk('height:13px;width:88%;', 'lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
        `);
    }

    if (tab === 'audit') {
        return wrapStatus('Loading immutable audit log...', `
            <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
                <div>
                    ${sk('height:13px;width:180px;', 'mb-2')}
                    ${sk('height:36px;width:300px;')}
                </div>
                <div class="d-flex gap-2">
                    ${sk('height:34px;width:150px;border-radius:0.5rem;')}
                    ${sk('height:34px;width:240px;border-radius:0.5rem;')}
                </div>
            </div>
            <div class="surface-card p-3">
                <div class="table-responsive">
                    <table class="table lobey-table align-middle mb-0">
                        <thead>
                            <tr><th>Timestamp</th><th>Office Admin</th><th>Action</th><th>Summary</th><th class="text-end">IP</th></tr>
                        </thead>
                        <tbody>
                            ${skeletonTableRows([
                                { widths: ['96px', '104px', '88px'] },
                                { widths: ['132px', '120px', '142px'] },
                                { type: 'pill', widths: ['112px', '96px', '128px'] },
                                { widths: ['84%', '70%', '92%'] },
                                { align: 'end', widths: ['82px'] }
                            ], 7)}
                        </tbody>
                    </table>
                </div>
            </div>
        `);
    }

    // Default: Overview Telemetry
    const barHeights = [28, 48, 62, 42, 78, 65, 90];
    return wrapStatus('Loading platform telemetry...', `
        <div class="mb-4">
            ${sk('height:13px;width:180px;', 'mb-2')}
            ${sk('height:36px;width:320px;max-width:85vw;')}
        </div>
        <div class="row g-3 mb-4">
            ${Array.from({ length: 4 }).map(() => `
                <div class="col-sm-6 col-xl-3">
                    <div class="lobey-kpi-card">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            ${sk('height:13px;width:118px;')}
                            ${sk('height:30px;width:30px;border-radius:0.5rem;')}
                        </div>
                        <div class="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                            ${sk('height:30px;width:96px;')}
                            ${sk('height:20px;width:68px;', 'lobey-skeleton--pill')}
                        </div>
                        ${sk('height:12px;width:72%;', 'lobey-skeleton--subtle')}
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="row g-4 mb-4">
            <div class="col-lg-5">
                <div class="surface-card p-4 h-100">
                    ${sk('height:18px;width:180px;', 'mb-2')}
                    ${sk('height:12px;width:240px;', 'mb-4 lobey-skeleton--subtle')}
                    <div class="lobey-bar-chart">
                        ${barHeights.map((h) => `
                            <div class="lobey-bar-col">
                                <div class="lobey-bar-track"><div class="lobey-skeleton w-100" style="height:${h}%;border-radius:0.35rem 0.35rem 0 0;"></div></div>
                                ${sk('height:10px;width:22px;', 'lobey-skeleton--subtle')}
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
            <div class="col-lg-7">
                <div class="surface-card p-4 h-100">
                    ${sk('height:18px;width:230px;', 'mb-3')}
                    <div class="table-responsive">
                        <table class="table lobey-table align-middle mb-0">
                            <tbody>
                                ${skeletonTableRows([
                                    { type: 'stack', widths: ['70%', '62%'], subWidth: '48%' },
                                    { type: 'pill', widths: ['74px'] },
                                    { align: 'end', widths: ['44px'] },
                                    { align: 'end', widths: ['44px'] },
                                    { align: 'end', widths: ['44px'] }
                                ], 4)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `);
}

export function renderSuperadminShellSkeleton(tab = 'overview', { sidebarCollapsed = false } = {}) {
    return wrapStatus('Loading Lobey Office Command Center...', `
        <div class="os-shell">
            <header class="os-topbar no-print" aria-hidden="true">
                <div class="d-flex align-items-center gap-2 gap-md-3 min-w-0">
                    ${sk('width:32px;height:32px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                    <div class="d-flex align-items-center gap-2">
                        ${sk('width:30px;height:30px;border-radius:0.5rem;')}
                        ${sk('height:15px;width:96px;', 'd-none d-md-block')}
                    </div>
                    ${sk('height:14px;width:132px;', 'd-none d-lg-block lobey-skeleton--subtle')}
                </div>
                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                    ${sk('height:32px;width:128px;border-radius:999px;', 'd-none d-md-block lobey-skeleton--subtle')}
                    ${sk('width:32px;height:32px;border-radius:0.5rem;', 'lobey-skeleton--subtle')}
                    ${sk('height:28px;width:68px;', 'lobey-skeleton--pill lobey-skeleton--subtle')}
                    <div class="ps-2 border-start border-secondary border-opacity-25">
                        ${sk('height:32px;width:96px;', 'lobey-skeleton--pill')}
                    </div>
                </div>
            </header>

            <div class="os-body-frame">
                <aside class="os-sidebar no-print ${sidebarCollapsed ? 'collapsed' : ''}" aria-hidden="true">
                    <nav class="os-sb-nav">
                        ${sk('height:10px;width:62px;', 'os-sb-group-label lobey-skeleton--subtle')}
                        ${Array.from({ length: 2 }).map((_, i) => `
                            <div class="os-sb-link">
                                ${sk('width:18px;height:18px;border-radius:4px;flex-shrink:0;')}
                                ${sk(`height:13px;width:${112 - i * 10}px;`, 'os-sb-text')}
                            </div>
                        `).join('')}
                        ${sk('height:10px;width:96px;', 'os-sb-group-label lobey-skeleton--subtle')}
                        ${Array.from({ length: 3 }).map((_, i) => `
                            <div class="os-sb-link">
                                ${sk('width:18px;height:18px;border-radius:4px;flex-shrink:0;')}
                                ${sk(`height:13px;width:${92 + i * 14}px;`, 'os-sb-text')}
                            </div>
                        `).join('')}
                        ${sk('height:10px;width:74px;', 'os-sb-group-label lobey-skeleton--subtle')}
                        ${Array.from({ length: 3 }).map((_, i) => `
                            <div class="os-sb-link">
                                ${sk('width:18px;height:18px;border-radius:4px;flex-shrink:0;')}
                                ${sk(`height:13px;width:${106 - i * 12}px;`, 'os-sb-text')}
                            </div>
                        `).join('')}
                    </nav>
                    <div class="os-sb-footer">
                        <div class="os-sb-link">
                            ${sk('width:18px;height:18px;border-radius:4px;flex-shrink:0;', 'lobey-skeleton--subtle')}
                            ${sk('height:12px;width:98px;', 'os-sb-text lobey-skeleton--subtle')}
                        </div>
                    </div>
                </aside>

                <main class="os-viewport">
                    ${renderSuperadminTabSkeleton(tab)}
                </main>
            </div>

            <nav class="os-dock-wrap no-print" aria-hidden="true">
                <div class="os-dock">
                    ${Array.from({ length: 6 }).map(() => sk('width:36px;height:36px;border-radius:0.65rem;', 'lobey-skeleton--subtle')).join('')}
                </div>
            </nav>

            <nav class="os-mobile-tabbar no-print" aria-hidden="true">
                ${Array.from({ length: 4 }).map(() => `
                    <div class="os-mobile-tab">
                        ${sk('width:20px;height:20px;border-radius:5px;')}
                        ${sk('height:9px;width:36px;', 'lobey-skeleton--subtle')}
                    </div>
                `).join('')}
            </nav>
        </div>
    `);
}
