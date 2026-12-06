import { escapeHtml } from './components.js';
import { renderIcon } from './icons.js';
import { openSlideOver } from './overlays.js';
import { toast } from './notifications.js';

/**
 * Lobey OS — Floating Dock System Tray, Navigation Layout & Dock Customizer
 * Features:
 *  - Dynamic Battery Status (Web Battery API live events + 15s refresh poll + charging/low/time-left)
 *  - Live Wi-Fi / Connectivity indicator (clicks through to Sync Drawer)
 *  - Live Local Clock & Date (12h / 24h customizable)
 *  - Navigation Layout Mode: Both (Sidebar + Dock) | Dock Only | Sidebar Only
 *  - Full Dock Customizer: size, auto-hide, tray widget toggles, pin/unpin & reorder apps
 */

const DOCK_PREFS_KEY = 'lobey-dock-prefs';
let activeCleanup = null;

export const DEFAULT_DOCK_PREFS = {
    navLayout: 'both',       // 'both' | 'dock' | 'sidebar'
    dockSize: 'md',          // 'sm' | 'md' | 'lg'
    autoHide: false,
    showWifi: true,
    showBattery: true,
    showClock: true,
    clock24h: false,
    showLauncherBtn: true,
    showSearchBtn: true,
    pinnedAppIds: null       // null = default roster apps where app.dock === true
};

export function getDockPreferences() {
    let parsed = {};
    try {
        const raw = localStorage.getItem(DOCK_PREFS_KEY);
        if (raw) parsed = JSON.parse(raw) || {};
    } catch {
        parsed = {};
    }

    // Back-compat migration from legacy 'lobey-dock-hidden' flag if navLayout not yet saved
    let navLayout = parsed.navLayout;
    if (!['both', 'dock', 'sidebar'].includes(navLayout)) {
        navLayout = localStorage.getItem('lobey-dock-hidden') === '1' ? 'sidebar' : 'both';
    }

    return {
        navLayout,
        dockSize: ['sm', 'md', 'lg'].includes(parsed.dockSize) ? parsed.dockSize : 'md',
        autoHide: Boolean(parsed.autoHide),
        showWifi: parsed.showWifi !== false,
        showBattery: parsed.showBattery !== false,
        showClock: parsed.showClock !== false,
        clock24h: Boolean(parsed.clock24h),
        showLauncherBtn: parsed.showLauncherBtn !== false,
        showSearchBtn: parsed.showSearchBtn !== false,
        pinnedAppIds: Array.isArray(parsed.pinnedAppIds) ? [...parsed.pinnedAppIds] : null
    };
}

export function applyWorkspaceNavLayout(prefs = getDockPreferences()) {
    const layout = ['both', 'dock', 'sidebar'].includes(prefs.navLayout) ? prefs.navLayout : 'both';
    const dockHidden = layout === 'sidebar';

    document.body.classList.toggle('os-layout-dock-only', layout === 'dock');
    document.body.classList.toggle('os-layout-sidebar-only', layout === 'sidebar');
    document.body.classList.toggle('os-dock-hidden', dockHidden);
    document.body.classList.toggle('os-dock-size-sm', prefs.dockSize === 'sm');
    document.body.classList.toggle('os-dock-size-lg', prefs.dockSize === 'lg');
    document.body.classList.toggle('os-dock-autohide', Boolean(prefs.autoHide) && !dockHidden);

    try {
        localStorage.setItem('lobey-dock-hidden', dockHidden ? '1' : '0');
    } catch { /* ignore restricted storage */ }
}

export function saveDockPreferences(patch = {}) {
    const next = { ...getDockPreferences(), ...patch };
    try {
        localStorage.setItem(DOCK_PREFS_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage quota errors
    }
    applyWorkspaceNavLayout(next);
    window.dispatchEvent(new CustomEvent('lobey:dock-prefs-changed', { detail: next }));
    return next;
}

export function resetDockPreferences() {
    const fresh = { ...DEFAULT_DOCK_PREFS };
    try {
        localStorage.setItem(DOCK_PREFS_KEY, JSON.stringify(fresh));
    } catch {
        // Ignore
    }
    applyWorkspaceNavLayout(fresh);
    window.dispatchEvent(new CustomEvent('lobey:dock-prefs-changed', { detail: fresh }));
    return fresh;
}

export function resolvePinnedDockApps(schoolApps = [], systemApps = [], prefs = getDockPreferences()) {
    const all = [...schoolApps, ...systemApps];
    if (!Array.isArray(prefs.pinnedAppIds)) {
        const combined = [...schoolApps.filter((a) => a.dock), ...systemApps.filter((a) => a.dock)].slice(0, 15);
        const schoolIds = new Set(schoolApps.map((a) => a.id));
        return {
            dockSchoolApps: combined.filter((a) => schoolIds.has(a.id)),
            dockSystemApps: combined.filter((a) => !schoolIds.has(a.id)),
            orderedPinned: combined,
            isCustomOrder: false
        };
    }

    const byId = new Map(all.map((a) => [a.id, a]));
    const orderedPinned = prefs.pinnedAppIds.map((id) => byId.get(id)).filter(Boolean).slice(0, 15);
    const schoolIds = new Set(schoolApps.map((a) => a.id));
    return {
        dockSchoolApps: orderedPinned.filter((a) => schoolIds.has(a.id)),
        dockSystemApps: orderedPinned.filter((a) => !schoolIds.has(a.id)),
        orderedPinned,
        isCustomOrder: true
    };
}

function buildWifiSvg(online) {
    if (!online) {
        return `
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="2" y1="2" x2="22" y2="22" />
                <path d="M8.5 16.5a5 5 0 0 1 7 0" />
                <path d="M2 8.82a15 15 0 0 1 4.17-2.65" />
                <path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" />
                <path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" />
                <path d="M5 12.86a10 10 0 0 1 5.17-2.69" />
                <line x1="12" y1="20" x2="12.01" y2="20" />
            </svg>
        `;
    }
    return `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.55a11 11 0 0 1 14.08 0" />
            <path d="M1.42 9a16 16 0 0 1 21.16 0" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
            <line x1="12" y1="20" x2="12.01" y2="20" />
        </svg>
    `;
}

function buildBatterySvg(pct, charging) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const fillW = Math.max(1.2, (clamped / 100) * 13);
    return `
        <svg width="20" height="14" viewBox="0 0 24 16" fill="none" aria-hidden="true">
            <rect x="1.5" y="2.5" width="18" height="11" rx="2.5" stroke="currentColor" stroke-width="1.6" />
            <path d="M21.5 6v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            <rect class="os-dock-bat-fill" x="4" y="5" width="${fillW.toFixed(1)}" height="6" rx="1.1" fill="currentColor" />
            ${charging ? `
                <path d="M11.6 3.5 8.7 8.4h2.4l-.8 4.2 3-4.9h-2.4l.7-4.2z" fill="var(--bg-canvas)" stroke="var(--bg-canvas)" stroke-width="0.6" stroke-linejoin="round" />
            ` : ''}
        </svg>
    `;
}

function formatDurationMinutes(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds === Infinity) return '';
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatClockParts(now, clock24h = false) {
    const timeStr = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: !clock24h
    });
    const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    const shortDate = now.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
    return { timeStr, dateStr, shortDate };
}

export function renderDockStatusTrayMarkup(prefs = getDockPreferences()) {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const { timeStr, dateStr, shortDate } = formatClockParts(new Date(), prefs.clock24h);
    const hasAnyWidget = prefs.showWifi || prefs.showBattery || prefs.showClock;

    return `
        <span class="os-dock-divider" aria-hidden="true"></span>
        <div class="os-dock-tray" id="os-dock-status-tray" aria-label="System status">
            ${prefs.showWifi ? `
                <button type="button"
                    class="os-dock-tray-item os-dock-wifi ${online ? 'is-online' : 'is-offline'}"
                    id="os-dock-wifi-btn"
                    data-tooltip="${online ? 'Wi-Fi · Online' : 'Offline · Local Mode'}"
                    data-tooltip-pos="top"
                    aria-label="${online ? 'Online' : 'Offline'}">
                    <span class="os-dock-wifi-icon">${buildWifiSvg(online)}</span>
                </button>
            ` : ''}

            ${prefs.showBattery ? `
                <button type="button"
                    class="os-dock-tray-item os-dock-battery"
                    id="os-dock-battery-el"
                    data-tooltip="Battery · Reading level..."
                    data-tooltip-pos="top"
                    aria-label="Battery status">
                    <span class="os-dock-bat-icon">${buildBatterySvg(100, false)}</span>
                    <span class="os-dock-bat-pct tabular-nums" id="os-dock-bat-pct">—</span>
                </button>
            ` : ''}

            ${prefs.showClock ? `
                <div class="os-dock-tray-item os-dock-clock"
                    id="os-dock-clock-el"
                    data-tooltip="${escapeHtml(dateStr)}"
                    data-tooltip-pos="top"
                    aria-label="Current time">
                    <span class="os-dock-clock-time tabular-nums" id="os-dock-clock-time">${escapeHtml(timeStr)}</span>
                    <span class="os-dock-clock-date" id="os-dock-clock-date">${escapeHtml(shortDate)}</span>
                </div>
            ` : ''}

            <button type="button"
                class="os-dock-tray-item os-dock-customize-btn"
                id="os-dock-customize-btn"
                data-tooltip="Customize Dock &amp; Layout"
                data-tooltip-pos="top"
                aria-label="Customize dock and layout"
                style="${hasAnyWidget ? '' : 'padding: 0 0.5rem;'}">
                ${renderIcon('sliders', { size: 14 })}
            </button>
        </div>
    `;
}

export function mountDockStatusTray(dockEl, { onCustomize = null } = {}) {
    if (activeCleanup) {
        activeCleanup();
        activeCleanup = null;
    }
    if (!dockEl) return { destroy() {} };

    const trayEl = dockEl.querySelector('#os-dock-status-tray');
    if (!trayEl) return { destroy() {} };

    const prefs = getDockPreferences();
    const wifiBtn = trayEl.querySelector('#os-dock-wifi-btn');
    const wifiIcon = trayEl.querySelector('.os-dock-wifi-icon');
    const batEl = trayEl.querySelector('#os-dock-battery-el');
    const batIcon = trayEl.querySelector('.os-dock-bat-icon');
    const batPctEl = trayEl.querySelector('#os-dock-bat-pct');
    const clockEl = trayEl.querySelector('#os-dock-clock-el');
    const clockTimeEl = trayEl.querySelector('#os-dock-clock-time');
    const clockDateEl = trayEl.querySelector('#os-dock-clock-date');
    const customizeBtn = trayEl.querySelector('#os-dock-customize-btn');

    let destroyed = false;
    let batteryObj = null;
    let lastBatteryTip = 'Power status active';

    // 1. Live Wi-Fi / Connectivity updates
    const updateWifi = () => {
        if (destroyed || !wifiBtn) return;
        const online = navigator.onLine;
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        const netType = conn?.effectiveType ? conn.effectiveType.toUpperCase() : '';
        const downlink = conn?.downlink ? ` · ${conn.downlink} Mbps` : '';
        const label = online
            ? (netType ? `Online · ${netType}${downlink}` : 'Wi-Fi · Online')
            : 'Offline · Working Locally';

        wifiBtn.classList.toggle('is-online', online);
        wifiBtn.classList.toggle('is-offline', !online);
        wifiBtn.setAttribute('data-tooltip', label);
        wifiBtn.setAttribute('aria-label', label);
        if (wifiIcon) wifiIcon.innerHTML = buildWifiSvg(online);
    };

    const onWifiClick = () => {
        const syncTrigger = document.querySelector('#tenant-sync-slot button');
        if (syncTrigger) syncTrigger.click();
    };
    wifiBtn?.addEventListener('click', onWifiClick);

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    window.addEventListener('online', updateWifi);
    window.addEventListener('offline', updateWifi);
    conn?.addEventListener?.('change', updateWifi);
    updateWifi();

    // 2. Truly Dynamic Live Battery Status (real-time events + 15s refresh poll)
    const renderBatteryState = (bat) => {
        if (destroyed || !batEl || !bat) return;
        const pct = Math.max(0, Math.min(100, Math.round((Number(bat.level ?? 1)) * 100)));
        const charging = Boolean(bat.charging);

        batEl.classList.toggle('is-charging', charging);
        batEl.classList.toggle('is-low', !charging && pct <= 20 && pct > 10);
        batEl.classList.toggle('is-critical', !charging && pct <= 10);

        if (batIcon) {
            const existingFill = batIcon.querySelector('.os-dock-bat-fill');
            const hadBolt = Boolean(batIcon.querySelector('path[fill="var(--bg-canvas)"]'));
            if (existingFill && hadBolt === charging) {
                const fillW = Math.max(1.2, (pct / 100) * 13);
                existingFill.setAttribute('width', fillW.toFixed(1));
            } else {
                batIcon.innerHTML = buildBatterySvg(pct, charging);
            }
        }
        if (batPctEl) batPctEl.textContent = `${pct}%`;

        let detail = '';
        if (charging && Number.isFinite(bat.chargingTime) && bat.chargingTime > 0 && bat.chargingTime !== Infinity) {
            detail = ` · ${formatDurationMinutes(bat.chargingTime)} to full`;
        } else if (!charging && Number.isFinite(bat.dischargingTime) && bat.dischargingTime > 0 && bat.dischargingTime !== Infinity) {
            detail = ` · ${formatDurationMinutes(bat.dischargingTime)} left`;
        }
        const tip = charging
            ? `Battery · ${pct}% (Charging${detail})`
            : `Battery · ${pct}%${detail}`;
        lastBatteryTip = tip;
        batEl.setAttribute('data-tooltip', tip);
        batEl.setAttribute('aria-label', tip);
    };

    const onBatteryChange = () => {
        if (batteryObj) renderBatteryState(batteryObj);
    };

    const pollBattery = () => {
        if (destroyed || !batEl || !trayEl.isConnected) return;
        if (typeof navigator.getBattery !== 'function') {
            if (batIcon) batIcon.innerHTML = buildBatterySvg(100, true);
            if (batPctEl) batPctEl.textContent = 'AC';
            lastBatteryTip = 'Power · Connected (AC / Browser telemetry restricted)';
            batEl.setAttribute('data-tooltip', lastBatteryTip);
            return;
        }
        navigator.getBattery().then((bat) => {
            if (destroyed) return;
            if (batteryObj !== bat) {
                if (batteryObj) {
                    batteryObj.removeEventListener('levelchange', onBatteryChange);
                    batteryObj.removeEventListener('chargingchange', onBatteryChange);
                    batteryObj.removeEventListener('chargingtimechange', onBatteryChange);
                    batteryObj.removeEventListener('dischargingtimechange', onBatteryChange);
                }
                batteryObj = bat;
                batteryObj.addEventListener('levelchange', onBatteryChange);
                batteryObj.addEventListener('chargingchange', onBatteryChange);
                batteryObj.addEventListener('chargingtimechange', onBatteryChange);
                batteryObj.addEventListener('dischargingtimechange', onBatteryChange);
            }
            renderBatteryState(bat);
        }).catch(() => {
            if (destroyed || !batEl) return;
            if (batIcon) batIcon.innerHTML = buildBatterySvg(100, true);
            if (batPctEl) batPctEl.textContent = 'AC';
            lastBatteryTip = 'Power · Connected (AC)';
            batEl.setAttribute('data-tooltip', lastBatteryTip);
        });
    };

    const onBatteryClick = () => {
        toast.info('Power & Battery', lastBatteryTip);
    };
    batEl?.addEventListener('click', onBatteryClick);
    pollBattery();
    const batteryTimer = setInterval(pollBattery, 15000);

    // 3. Live Local Clock & Date
    const updateClock = () => {
        if (destroyed || !trayEl.isConnected) {
            destroy();
            return;
        }
        const { timeStr, dateStr, shortDate } = formatClockParts(new Date(), prefs.clock24h);
        if (clockTimeEl && clockTimeEl.textContent !== timeStr) clockTimeEl.textContent = timeStr;
        if (clockDateEl && clockDateEl.textContent !== shortDate) clockDateEl.textContent = shortDate;
        clockEl?.setAttribute('data-tooltip', dateStr);
    };
    updateClock();
    const clockTimer = setInterval(updateClock, 5000);

    // 4. Customize Dock button & Right-Click on Dock
    const onCustomizeClick = () => onCustomize?.();
    const onDockContextMenu = (e) => {
        if (!onCustomize) return;
        e.preventDefault();
        onCustomize();
    };
    customizeBtn?.addEventListener('click', onCustomizeClick);
    dockEl.addEventListener('contextmenu', onDockContextMenu);

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        clearInterval(clockTimer);
        clearInterval(batteryTimer);
        window.removeEventListener('online', updateWifi);
        window.removeEventListener('offline', updateWifi);
        conn?.removeEventListener?.('change', updateWifi);
        wifiBtn?.removeEventListener('click', onWifiClick);
        batEl?.removeEventListener('click', onBatteryClick);
        customizeBtn?.removeEventListener('click', onCustomizeClick);
        dockEl.removeEventListener('contextmenu', onDockContextMenu);
        if (batteryObj) {
            batteryObj.removeEventListener('levelchange', onBatteryChange);
            batteryObj.removeEventListener('chargingchange', onBatteryChange);
            batteryObj.removeEventListener('chargingtimechange', onBatteryChange);
            batteryObj.removeEventListener('dischargingtimechange', onBatteryChange);
            batteryObj = null;
        }
    };

    activeCleanup = destroy;
    return { destroy };
}

/**
 * Interactive Slide-Over Customizer for Workspace Navigation Layout (Dock / Sidebar / Both)
 * and Full Dock Personalization (Size, Auto-Hide, Status Tray Widgets, Pinned Apps & Order).
 */
export function openDockCustomizer({ schoolApps = [], systemApps = [] } = {}) {
    const allApps = [...schoolApps, ...systemApps];
    const defaultPinnedIds = allApps.filter((a) => a.dock).map((a) => a.id);

    openSlideOver({
        title: 'Customize Dock & Layout',
        subtitle: 'Choose Sidebar, Dock, or Both and personalize pinned apps & status tray',
        kicker: 'WORKSPACE DOCK',
        icon: 'dock',
        size: 'md',
        expandable: true,
        menuItems: [
            {
                label: 'Reset to Defaults',
                icon: 'refresh',
                danger: true,
                onSelect: () => {
                    const btn = document.querySelector('#dock-cust-reset-btn');
                    btn?.click();
                }
            }
        ],
        bodyHtml: `<div id="dock-customizer-mount"></div>`,
        footerHtml: `
            <button type="button" id="dock-cust-reset-btn" class="btn btn-ghost-minimal btn-sm px-3">Reset Defaults</button>
            <button type="button" class="btn btn-primary-minimal btn-sm px-4" data-drawer-close>Done</button>
        `,
        onMount: ({ bodyEl, el }) => {
            const mount = bodyEl.querySelector('#dock-customizer-mount');

            function getEffectivePinned(prefs) {
                if (Array.isArray(prefs.pinnedAppIds)) {
                    const valid = new Set(allApps.map((a) => a.id));
                    return prefs.pinnedAppIds.filter((id) => valid.has(id));
                }
                return [...defaultPinnedIds];
            }

            function draw() {
                const prefs = getDockPreferences();
                const pinnedIds = getEffectivePinned(prefs);
                const pinnedSet = new Set(pinnedIds);
                const byId = new Map(allApps.map((a) => [a.id, a]));
                const orderedApps = [
                    ...pinnedIds.map((id) => byId.get(id)).filter(Boolean),
                    ...allApps.filter((a) => !pinnedSet.has(a.id))
                ];

                mount.innerHTML = `
                    <!-- 1. Workspace Navigation Layout -->
                    <div class="mb-4">
                        <div class="lobey-label mb-2">Workspace Navigation Layout (Desktop)</div>
                        <div class="row g-2">
                            ${[
                                { id: 'both', label: 'Both', desc: 'Sidebar + Floating Dock', icon: 'layers' },
                                { id: 'dock', label: 'Dock Only', desc: 'Full-width canvas + Dock', icon: 'dock' },
                                { id: 'sidebar', label: 'Sidebar Only', desc: 'Left rail, no bottom dock', icon: 'panel-right' }
                            ].map((opt) => `
                                <div class="col-4">
                                    <button type="button" class="lobey-option-card w-100 text-start p-2 px-3 h-100 ${prefs.navLayout === opt.id ? 'active' : ''}" data-dc-layout="${opt.id}">
                                        <div class="mb-1 text-white">${renderIcon(opt.icon, { size: 16 })}</div>
                                        <div class="small fw-semibold text-white">${escapeHtml(opt.label)}</div>
                                        <div class="text-subtle-ink" style="font-size:0.68rem;line-height:1.3;">${escapeHtml(opt.desc)}</div>
                                    </button>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <!-- 2. Dock Size & Auto-Hide -->
                    <div class="mb-4 ${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}">
                        <div class="lobey-label mb-2">Dock Appearance &amp; Behavior</div>
                        <div class="surface-inset p-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span class="small text-white">Dock Size</span>
                            <div class="lobey-subtabs" role="radiogroup" aria-label="Dock size">
                                ${[
                                    { id: 'sm', label: 'Compact' },
                                    { id: 'md', label: 'Standard' },
                                    { id: 'lg', label: 'Large' }
                                ].map((s) => `
                                    <button type="button" class="lobey-subtab ${prefs.dockSize === s.id ? 'active' : ''}" role="radio" aria-checked="${prefs.dockSize === s.id}" data-dc-size="${s.id}" style="padding:0.24rem 0.65rem;font-size:0.74rem;">
                                        ${s.label}
                                    </button>
                                `).join('')}
                            </div>
                        </div>

                        <div class="d-flex flex-column gap-2">
                            <label class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span>
                                    <span class="d-block small text-white">Auto-hide Dock</span>
                                    <span class="d-block text-subtle-ink" style="font-size:0.72rem;">Slides down automatically and reveals when your pointer moves to the bottom edge.</span>
                                </span>
                                <span class="form-check form-switch mb-0 flex-shrink-0">
                                    <input type="checkbox" class="form-check-input dc-toggle" data-dc-key="autoHide" ${prefs.autoHide ? 'checked' : ''} />
                                </span>
                            </label>
                            <label class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span class="small text-white">Show All Apps Launcher Shortcut</span>
                                <span class="form-check form-switch mb-0 flex-shrink-0">
                                    <input type="checkbox" class="form-check-input dc-toggle" data-dc-key="showLauncherBtn" ${prefs.showLauncherBtn ? 'checked' : ''} />
                                </span>
                            </label>
                            <label class="surface-inset p-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span class="small text-white">Show System Navigator (Ctrl+K) Shortcut</span>
                                <span class="form-check form-switch mb-0 flex-shrink-0">
                                    <input type="checkbox" class="form-check-input dc-toggle" data-dc-key="showSearchBtn" ${prefs.showSearchBtn ? 'checked' : ''} />
                                </span>
                            </label>
                        </div>
                    </div>

                    <!-- 3. Status Tray Widgets (Wi-Fi, Battery, Time) -->
                    <div class="mb-4 ${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}">
                        <div class="lobey-label mb-2">Dock System Tray</div>
                        <div class="d-flex flex-column gap-2">
                            <label class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span class="d-flex align-items-center gap-2 small text-white">${renderIcon('wifi', { size: 14 })}<span>Wi-Fi &amp; Connectivity Status</span></span>
                                <span class="form-check form-switch mb-0"><input type="checkbox" class="form-check-input dc-toggle" data-dc-key="showWifi" ${prefs.showWifi ? 'checked' : ''} /></span>
                            </label>
                            <label class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span class="d-flex align-items-center gap-2 small text-white">${renderIcon('zap', { size: 14 })}<span>Dynamic Battery Level</span></span>
                                <span class="form-check form-switch mb-0"><input type="checkbox" class="form-check-input dc-toggle" data-dc-key="showBattery" ${prefs.showBattery ? 'checked' : ''} /></span>
                            </label>
                            <label class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2 mb-0" style="cursor:pointer;">
                                <span class="d-flex align-items-center gap-2 small text-white">${renderIcon('clock', { size: 14 })}<span>Live Local Time &amp; Date</span></span>
                                <span class="form-check form-switch mb-0"><input type="checkbox" class="form-check-input dc-toggle" data-dc-key="showClock" ${prefs.showClock ? 'checked' : ''} /></span>
                            </label>
                            <label id="dc-clock24-row" class="surface-inset p-2 px-3 d-flex justify-content-between align-items-center gap-2 mb-0 ${prefs.showClock ? '' : 'd-none'}" style="cursor:pointer;">
                                <span class="small text-muted-ink ps-4">Use 24-Hour Clock Format</span>
                                <span class="form-check form-switch mb-0"><input type="checkbox" class="form-check-input dc-toggle" data-dc-key="clock24h" ${prefs.clock24h ? 'checked' : ''} /></span>
                            </label>
                        </div>
                    </div>

                    <!-- 4. Pinned Dock Apps & Reordering -->
                    <div class="${prefs.navLayout === 'sidebar' ? 'opacity-50' : ''}">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <span class="lobey-label mb-0">Pinned Dock Apps (${pinnedIds.length} / 15 max)</span>
                            <span class="text-subtle-ink" style="font-size:0.7rem;">Toggle or reorder</span>
                        </div>
                        <div class="d-flex flex-column gap-1">
                            ${orderedApps.map((app) => {
                                const isPinned = pinnedSet.has(app.id);
                                const pinIdx = pinnedIds.indexOf(app.id);
                                return `
                                    <div class="surface-inset p-2 px-3 d-flex align-items-center justify-content-between gap-2">
                                        <label class="d-flex align-items-center gap-2 min-w-0 mb-0 flex-grow-1" style="cursor:pointer;">
                                            <input type="checkbox" class="form-check-input mt-0 dc-pin-chk" data-app-id="${escapeHtml(app.id)}" ${isPinned ? 'checked' : ''} />
                                            <span class="text-muted-ink flex-shrink-0">${renderIcon(app.icon || 'cube', { size: 15 })}</span>
                                            <span class="small text-white text-truncate">${escapeHtml(app.name)}</span>
                                        </label>
                                        ${isPinned ? `
                                            <div class="d-flex align-items-center gap-1 flex-shrink-0">
                                                <button type="button" class="lobey-icon-btn dc-move-btn" data-app-id="${escapeHtml(app.id)}" data-dir="-1" ${pinIdx <= 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(app.name)} left" style="width:26px;height:26px;">
                                                    ${renderIcon('arrow-up', { size: 12 })}
                                                </button>
                                                <button type="button" class="lobey-icon-btn dc-move-btn" data-app-id="${escapeHtml(app.id)}" data-dir="1" ${pinIdx >= pinnedIds.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(app.name)} right" style="width:26px;height:26px;">
                                                    ${renderIcon('arrow-down', { size: 12 })}
                                                </button>
                                            </div>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;

                mount.querySelectorAll('[data-dc-layout]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        saveDockPreferences({ navLayout: btn.dataset.dcLayout });
                        draw();
                    });
                });

                mount.querySelectorAll('[data-dc-size]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        saveDockPreferences({ dockSize: btn.dataset.dcSize });
                        draw();
                    });
                });

                mount.querySelectorAll('.dc-toggle').forEach((chk) => {
                    chk.addEventListener('change', () => {
                        const key = chk.dataset.dcKey;
                        saveDockPreferences({ [key]: chk.checked });
                        if (key === 'showClock') {
                            const clock24Row = mount.querySelector('#dc-clock24-row');
                            if (clock24Row) {
                                clock24Row.classList.toggle('d-none', !chk.checked);
                            }
                        }
                    });
                });

                mount.querySelectorAll('.dc-pin-chk').forEach((chk) => {
                    chk.addEventListener('change', () => {
                        const appId = chk.dataset.appId;
                        let next = [...pinnedIds];
                        if (chk.checked) {
                            if (next.length >= 15) {
                                chk.checked = false;
                                toast.warning('Dock limit reached', 'The dock accommodates a maximum of 15 pinned apps.');
                                return;
                            }
                            if (!next.includes(appId)) next.push(appId);
                        } else {
                            next = next.filter((id) => id !== appId);
                        }
                        saveDockPreferences({ pinnedAppIds: next });
                        draw();
                    });
                });

                mount.querySelectorAll('.dc-move-btn').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const appId = btn.dataset.appId;
                        const dir = Number(btn.dataset.dir);
                        const next = [...pinnedIds];
                        const idx = next.indexOf(appId);
                        const swap = idx + dir;
                        if (idx >= 0 && swap >= 0 && swap < next.length) {
                            [next[idx], next[swap]] = [next[swap], next[idx]];
                            saveDockPreferences({ pinnedAppIds: next });
                            draw();
                        }
                    });
                });
            }

            el.querySelector('#dock-cust-reset-btn')?.addEventListener('click', () => {
                resetDockPreferences();
                toast.success('Dock reset', 'Restored default Both (Sidebar + Dock) layout and pinned apps.');
                draw();
            });

            draw();
        }
    });
}
