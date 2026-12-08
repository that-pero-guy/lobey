/**
 * ============================================================================
 * LOBEY OS - MODERN CONTEXTUAL SVG ICON SYSTEM
 * Crisp 24x24 geometric & duotone contextual SVGs (0ms offline, zero-dependency).
 * Also seamlessly upgrades legacy Font Awesome icon identifiers to modern SVGs.
 * ============================================================================
 */

const ICONS = {
    // ------------------------------------------------------------------------
    // CONTEXTUAL LOBEY OS APP & DOMAIN ICONS (Duotone-enhanced)
    // ------------------------------------------------------------------------
    'app-launcher': {
        body: `
            <rect x="3" y="3" width="7.5" height="7.5" rx="2.2" fill="currentColor" fill-opacity="0.14"/>
            <rect x="13.5" y="3" width="7.5" height="7.5" rx="2.2"/>
            <rect x="3" y="13.5" width="7.5" height="7.5" rx="2.2"/>
            <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2.2" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'analytics': {
        body: `
            <rect x="3" y="13" width="4" height="8" rx="1.2" fill="currentColor" fill-opacity="0.16"/>
            <rect x="10" y="9" width="4" height="12" rx="1.2" fill="currentColor" fill-opacity="0.16"/>
            <rect x="17" y="5" width="4" height="16" rx="1.2"/>
            <path d="M3.5 8.5L9 5l4 2.5L20 3"/>
        `
    },
    'students': {
        body: `
            <path d="M12 3L2 8l10 5 10-5-10-5z" fill="currentColor" fill-opacity="0.15"/>
            <path d="M6 10.5v5.2c0 1.4 2.7 2.8 6 2.8s6-1.4 6-2.8v-5.2"/>
            <path d="M22 9v6"/>
        `
    },
    'directory': {
        body: `
            <rect x="4" y="3" width="16" height="18" rx="2.5" fill="currentColor" fill-opacity="0.10"/>
            <circle cx="12" cy="9.5" r="2.6"/>
            <path d="M7.8 16.8c.9-1.7 2.4-2.5 4.2-2.5s3.3.8 4.2 2.5"/>
            <path d="M2 7h2M2 12h2M2 17h2"/>
        `
    },
    'academics': {
        body: `
            <path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H12v17H5.5A2.5 2.5 0 0 0 3 22V5.5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M21 5.5A2.5 2.5 0 0 0 18.5 3H12v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5z"/>
            <path d="M6.5 8h2.5M6.5 11.5h2.5M15 9.5l1.5 1.5L19 8"/>
        `
    },
    'report-cards': {
        body: `
            <path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="currentColor" fill-opacity="0.10"/>
            <path d="M15 3v4h4"/>
            <path d="M8 10h8M8 13.5h5"/>
            <circle cx="15.5" cy="16.5" r="2.2" fill="currentColor" fill-opacity="0.18"/>
            <path d="M14.3 18.4L13.8 21l1.7-.9 1.7.9-.5-2.6"/>
        `
    },
    'sections': {
        body: `
            <rect x="3" y="4" width="6" height="5" rx="1.4" fill="currentColor" fill-opacity="0.16"/>
            <rect x="15" y="4" width="6" height="5" rx="1.4"/>
            <rect x="15" y="15" width="6" height="5" rx="1.4" fill="currentColor" fill-opacity="0.16"/>
            <path d="M9 6.5h6M12 6.5v11h3"/>
            <path d="M13 15.5l2 2-2 2"/>
        `
    },
    'cbt': {
        body: `
            <rect x="2.5" y="4" width="19" height="13" rx="2.2" fill="currentColor" fill-opacity="0.12"/>
            <path d="M8.5 10.8l2 2 4.8-4.8"/>
            <path d="M8 20.5h8M12 17v3.5"/>
        `
    },
    'bursary': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.6" fill="currentColor" fill-opacity="0.12"/>
            <circle cx="12" cy="12" r="3.6" fill="currentColor" fill-opacity="0.14"/>
            <path d="M12 8.4V6.8M12 17.2v-1.6M8.4 12H6.8M17.2 12h-1.6"/>
            <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>
        `
    },
    'checkout': {
        body: `
            <rect x="2.5" y="5" width="19" height="14" rx="2.4" fill="currentColor" fill-opacity="0.12"/>
            <path d="M2.5 10h19"/>
            <path d="M6.5 14.5h4.5M15.5 14.5h2"/>
        `
    },
    'direct-debit': {
        body: `
            <path d="M3 9.5L12 4l9 5.5H3z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7"/>
            <path d="M3 19.5h18"/>
        `
    },
    'mailer': {
        body: `
            <path d="M21.5 3.5L10.5 14.5" />
            <path d="M21.5 3.5l-7 17.5-4-6.5-6.5-4 17.5-7z" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'appstore': {
        body: `
            <path d="M6 8h12l1.2 11a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2L6 8z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M9 8V6.2a3 3 0 0 1 6 0V8"/>
            <path d="M12 11.5v5M9.5 14h5"/>
        `
    },
    'staff-rbac': {
        body: `
            <path d="M12 3l7.5 3v5.4c0 4.6-3.1 8.4-7.5 9.6-4.4-1.2-7.5-5-7.5-9.6V6L12 3z" fill="currentColor" fill-opacity="0.12"/>
            <circle cx="12" cy="10" r="2.1"/>
            <path d="M8.8 15.6c.7-1.4 1.8-2.1 3.2-2.1s2.5.7 3.2 2.1"/>
        `
    },
    'data-tools': {
        body: `
            <ellipse cx="12" cy="6" rx="7.5" ry="3" fill="currentColor" fill-opacity="0.16"/>
            <path d="M4.5 6v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3V6"/>
            <path d="M4.5 12v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6"/>
        `
    },
    'branding': {
        body: `
            <path d="M12 3l2.1 2.2 3-.4.6 3 2.7 1.4-1.4 2.7 1.4 2.7-2.7 1.4-.6 3-3-.4L12 21l-2.1-2.2-3 .4-.6-3-2.7-1.4 1.4-2.7-1.4-2.7 2.7-1.4.6-3 3 .4L12 3z" fill="currentColor" fill-opacity="0.13"/>
            <circle cx="12" cy="12" r="3"/>
        `
    },
    'website': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.11"/>
            <ellipse cx="12" cy="12" rx="4" ry="9"/>
            <path d="M3.5 9h17M3.5 15h17"/>
        `
    },
    'terminals': {
        body: `
            <rect x="3" y="4" width="18" height="12.5" rx="2.2" fill="currentColor" fill-opacity="0.12"/>
            <path d="M8 20h8M12 16.5V20"/>
            <circle cx="9.5" cy="10.2" r="0.9" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="10.2" r="0.9" fill="currentColor" stroke="none"/>
            <circle cx="14.5" cy="10.2" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'settings': {
        body: `
            <path d="M4 7h4M12 7h8M4 12h10M18 12h2M4 17h6M14 17h6"/>
            <circle cx="10" cy="7" r="2" fill="currentColor" fill-opacity="0.18"/>
            <circle cx="16" cy="12" r="2" fill="currentColor" fill-opacity="0.18"/>
            <circle cx="12" cy="17" r="2" fill="currentColor" fill-opacity="0.18"/>
        `
    },
    'vault': {
        body: `
            <circle cx="8.5" cy="14" r="4.5" fill="currentColor" fill-opacity="0.15"/>
            <path d="M12 11l7.5-7.5M16.5 6.5l2.5 2.5M14 9l2 2"/>
            <circle cx="8.5" cy="14" r="1.2" fill="currentColor" stroke="none"/>
        `
    },
    'school': {
        body: `
            <path d="M3 10.5L12 4l9 6.5" fill="currentColor" fill-opacity="0.13"/>
            <path d="M5 9.5V20h14V9.5"/>
            <path d="M9.5 20v-5.5a2.5 2.5 0 0 1 5 0V20"/>
            <circle cx="12" cy="9.5" r="1.1" fill="currentColor" stroke="none"/>
        `
    },

    // ------------------------------------------------------------------------
    // NAVIGATION, MENUS & OVERLAY CONTROLS
    // ------------------------------------------------------------------------
    'search': {
        body: `<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>`
    },
    'compass': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.10"/>
            <polygon points="15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3 15.8 8.2" fill="currentColor" fill-opacity="0.22"/>
        `
    },
    'command': {
        body: `<path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/>`
    },
    'menu': {
        body: `<path d="M4 7h16M4 12h12M4 17h16"/>`
    },
    'sidebar-collapse': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.08"/>
            <path d="M9 4v16M15 9.5L12.5 12l2.5 2.5"/>
        `
    },
    'sidebar-expand': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.08"/>
            <path d="M9 4v16M13 9.5l2.5 2.5-2.5 2.5"/>
        `
    },
    'more-vertical': {
        body: `
            <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>
        `
    },
    'more-horizontal': {
        body: `
            <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>
            <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>
        `
    },
    'chevron-down': {
        body: `<path d="M6 9l6 6 6-6"/>`
    },
    'chevron-right': {
        body: `<path d="M9 6l6 6-6 6"/>`
    },
    'chevron-left': {
        body: `<path d="M15 18l-6-6 6-6"/>`
    },
    'sliders': {
        body: `
            <path d="M4 6h10M18 6h2"/>
            <circle cx="16" cy="6" r="2" fill="currentColor" fill-opacity="0.18"/>
            <path d="M4 12h4M12 12h8"/>
            <circle cx="10" cy="12" r="2" fill="currentColor" fill-opacity="0.18"/>
            <path d="M4 18h8M16 18h4"/>
            <circle cx="14" cy="18" r="2" fill="currentColor" fill-opacity="0.18"/>
        `
    },
    'file-text': {
        body: `
            <path d="M6 3h8.5L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4.5A1.5 1.5 0 0 1 6.5 3z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M14 3v5h5"/>
            <path d="M8.5 11.5h7M8.5 15h5M8.5 18h3"/>
        `
    },
    'globe': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.12"/>
            <path d="M3 12h18"/>
            <path d="M12 3a13.5 13.5 0 0 1 3.5 9 13.5 13.5 0 0 1-3.5 9 13.5 13.5 0 0 1-3.5-9A13.5 13.5 0 0 1 12 3z"/>
        `
    },
    'refresh': {
        body: `
            <path d="M20 11a8 8 0 0 0-14.2-4.8L4 8"/>
            <path d="M4 4v4h4"/>
            <path d="M4 13a8 8 0 0 0 14.2 4.8L20 16"/>
            <path d="M20 20v-4h-4"/>
        `
    },
    'external-link': {
        body: `
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" fill="currentColor" fill-opacity="0.10"/>
            <path d="M15 3h6v6"/>
            <path d="M10 14L21 3"/>
        `
    },
    'key': {
        body: `
            <circle cx="8" cy="15" r="4.5" fill="currentColor" fill-opacity="0.15"/>
            <circle cx="8" cy="15" r="1.5" fill="currentColor" stroke="none"/>
            <path d="M11.2 11.8L21 2"/>
            <path d="M15.5 5.5l2.5 2.5"/>
            <path d="M18.5 2.5l2.5 2.5"/>
        `
    },
    'ticket': {
        body: `
            <path d="M3 8a3 3 0 0 1 0 8v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3a3 3 0 0 1 0-8V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v3z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M12 4v2M12 9v2M12 14v2M12 19v1"/>
        `
    },
    'code': {
        body: `
            <polyline points="16 18 22 12 16 6"/>
            <polyline points="8 6 2 12 8 18"/>
        `
    },
    'calculator': {
        body: `
            <rect x="4" y="2" width="16" height="20" rx="2.5" fill="currentColor" fill-opacity="0.11"/>
            <rect x="7" y="5" width="10" height="3.5" rx="1"/>
            <circle cx="8" cy="12.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="12.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="16" cy="12.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="8" cy="16.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="16" cy="16.5" r="1" fill="currentColor" stroke="none"/>
        `
    },
    'paperclip': {
        body: `<path d="M21.4 11l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>`
    },
    'server': {
        body: `
            <rect x="3" y="4" width="18" height="6.5" rx="1.8" fill="currentColor" fill-opacity="0.12"/>
            <rect x="3" y="13.5" width="18" height="6.5" rx="1.8" fill="currentColor" fill-opacity="0.12"/>
            <circle cx="7" cy="7.2" r="1" fill="currentColor" stroke="none"/>
            <circle cx="7" cy="16.7" r="1" fill="currentColor" stroke="none"/>
            <path d="M11 7.2h6M11 16.7h6"/>
        `
    },
    'undo': {
        body: `
            <path d="M4 13a8 8 0 0 1 14.2-4.8L20 10"/>
            <path d="M20 4v6h-6"/>
            <path d="M20 11a8 8 0 0 1-14.2 4.8L4 14"/>
        `
    },
    'arrow-right': {
        body: `<path d="M5 12h14M13 6l6 6-6 6"/>`
    },
    'arrow-left': {
        body: `<path d="M19 12H5M11 6l-6 6 6 6"/>`
    },
    'arrow-up-right': {
        body: `<path d="M7 17L17 7M9 7h8v8"/>`
    },
    'plus': {
        body: `<path d="M12 5v14M5 12h14"/>`
    },
    'x': {
        body: `<path d="M18 6L6 18M6 6l12 12"/>`
    },
    'check': {
        body: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`
    },
    'check-circle': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.14"/>
            <path d="M8.5 12.2l2.3 2.3 4.7-4.8"/>
        `
    },
    'alert-triangle': {
        body: `
            <path d="M10.3 4.3L2.6 18a1.9 1.9 0 0 0 1.7 2.8h15.4a1.9 1.9 0 0 0 1.7-2.8L13.7 4.3a1.9 1.9 0 0 0-3.4 0z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M12 9.5v4"/>
            <circle cx="12" cy="16.8" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'alert-circle': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.14"/>
            <path d="M12 8v4.5"/>
            <circle cx="12" cy="16" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'info': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.12"/>
            <path d="M12 11.2v4.8"/>
            <circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'bell': {
        body: `
            <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4.5 2 6 2 6H4.5s2-1.5 2-6z" fill="currentColor" fill-opacity="0.13"/>
            <path d="M10 19.2a2.2 2.2 0 0 0 4 0"/>
        `
    },
    'sync': {
        body: `
            <path d="M20 11a8 8 0 0 0-14.2-4.8L4 8"/>
            <path d="M4 4v4h4"/>
            <path d="M4 13a8 8 0 0 0 14.2 4.8L20 16"/>
            <path d="M20 20v-4h-4"/>
        `
    },
    'wifi': {
        body: `
            <path d="M3 9.2a13.5 13.5 0 0 1 18 0"/>
            <path d="M6.5 12.8a8.8 8.8 0 0 1 11 0"/>
            <path d="M10 16.3a3.6 3.6 0 0 1 4 0"/>
            <circle cx="12" cy="19.3" r="1.1" fill="currentColor" stroke="none"/>
        `
    },
    'cloud-upload': {
        body: `
            <path d="M7 18.5h10.5a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 8.5 4.2 4.2 0 0 0 7 18.5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M12 16v-6M9.5 12.5L12 10l2.5 2.5"/>
        `
    },
    'cloud': {
        body: `<path d="M7 18.5h10.5a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 8.5 4.2 4.2 0 0 0 7 18.5z" fill="currentColor" fill-opacity="0.12"/>`
    },
    'palette': {
        body: `
            <path d="M12 3a9 9 0 0 0 0 18h1.5a2.2 2.2 0 0 0 1.6-3.7 1.8 1.8 0 0 1 1.3-3.1h1.3A3.3 3.3 0 0 0 21 10.9C21 6.5 17 3 12 3z" fill="currentColor" fill-opacity="0.12"/>
            <circle cx="8" cy="10.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="11.5" cy="7.8" r="1" fill="currentColor" stroke="none"/>
            <circle cx="15.5" cy="9.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="7.8" cy="14.5" r="1" fill="currentColor" stroke="none"/>
        `
    },
    'contrast': {
        body: `
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 3a9 9 0 0 1 0 18V3z" fill="currentColor" fill-opacity="0.24"/>
        `
    },
    'moon': {
        body: `<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.7 6.7 0 0 0 10.5 10.5z" fill="currentColor" fill-opacity="0.16"/>`
    },
    'waves': {
        body: `<path d="M3 9c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M3 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/>`
    },
    'trees': {
        body: `
            <path d="M12 3l5.5 7.5H14l4 6H6l4-6H6.5L12 3z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M12 16.5V21"/>
        `
    },
    'sun': {
        body: `
            <circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.18"/>
            <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>
        `
    },
    'heart': {
        body: `<path d="M12 20s-7.5-4.8-7.5-10.2A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 3C19.5 15.2 12 20 12 20z" fill="currentColor" fill-opacity="0.16"/>`
    },
    'help-circle': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.10"/>
            <path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.6"/>
            <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'lock': {
        body: `
            <rect x="5" y="11" width="14" height="10" rx="2.2" fill="currentColor" fill-opacity="0.14"/>
            <path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>
        `
    },
    'unlock': {
        body: `
            <rect x="5" y="11" width="14" height="10" rx="2.2" fill="currentColor" fill-opacity="0.14"/>
            <path d="M8 11V7.5a4 4 0 0 1 7.6-1.7"/>
        `
    },
    'log-out': {
        body: `<path d="M10 17l5-5-5-5M15 12H3M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/>`
    },
    'user-plus': {
        body: `
            <circle cx="9.5" cy="8" r="3.5" fill="currentColor" fill-opacity="0.15"/>
            <path d="M3 19.5c.8-3 3.4-4.8 6.5-4.8s5.7 1.8 6.5 4.8"/>
            <path d="M19 8v6M16 11h6"/>
        `
    },
    'users': {
        body: `
            <circle cx="9" cy="8.5" r="3.2" fill="currentColor" fill-opacity="0.15"/>
            <path d="M3 19c.8-2.8 3-4.3 6-4.3s5.2 1.5 6 4.3"/>
            <circle cx="16.5" cy="9.5" r="2.3"/>
            <path d="M17.5 14.8c1.9.4 3.2 1.6 3.7 3.7"/>
        `
    },
    'clipboard-check': {
        body: `
            <rect x="5" y="4.5" width="14" height="16.5" rx="2.2" fill="currentColor" fill-opacity="0.11"/>
            <rect x="9" y="2.5" width="6" height="3.5" rx="1"/>
            <path d="M9 13l2 2 4.5-4.5"/>
        `
    },
    'receipt': {
        body: `
            <path d="M5 3.5h14v17l-2.3-1.5-2.3 1.5L12 19l-2.4 1.5L7.3 19 5 20.5v-17z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>
        `
    },
    'file-invoice': {
        body: `
            <path d="M6 3h8.5L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4.5A1.5 1.5 0 0 1 6.5 3z" fill="currentColor" fill-opacity="0.11"/>
            <path d="M14 3v5h5M8.5 12h7M8.5 15.5h5"/>
        `
    },
    'filter': {
        body: `<path d="M3.5 5h17l-6.5 7.4V19l-4-2v-4.6L3.5 5z" fill="currentColor" fill-opacity="0.12"/>`
    },
    'eye': {
        body: `
            <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" fill="currentColor" fill-opacity="0.10"/>
            <circle cx="12" cy="12" r="2.8"/>
        `
    },
    'eye-off': {
        body: `
            <path d="M3 3l18 18"/>
            <path d="M10.6 10.6a2.8 2.8 0 0 0 3.8 3.8"/>
            <path d="M9.9 5.3A9.7 9.7 0 0 1 12 5.1c6 0 9.5 6.9 9.5 6.9a17 17 0 0 1-3.3 4.3"/>
            <path d="M6.4 6.6A16.5 16.5 0 0 0 2.5 12s3.5 6.9 9.5 6.9c1.5 0 2.9-.4 4.1-1"/>
        `
    },
    'trash': {
        body: `
            <path d="M4 6.5h16M9.5 6.5V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2"/>
            <path d="M6.5 6.5l1 13a1.8 1.8 0 0 0 1.8 1.5h5.4a1.8 1.8 0 0 0 1.8-1.5l1-13" fill="currentColor" fill-opacity="0.10"/>
            <path d="M10 11v6M14 11v6"/>
        `
    },
    'edit': {
        body: `
            <path d="M4 20h4.5L19 9.5a2.1 2.1 0 0 0-3-3L5.5 17 4 20z" fill="currentColor" fill-opacity="0.13"/>
            <path d="M13.8 8.2l3 3"/>
        `
    },
    'printer': {
        body: `
            <path d="M7 8V4h10v4"/>
            <rect x="4" y="8" width="16" height="8" rx="2" fill="currentColor" fill-opacity="0.12"/>
            <path d="M7 14h10v6H7v-6z" fill="currentColor" fill-opacity="0.08"/>
        `
    },
    'sparkles': {
        body: `
            <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/>
        `
    },
    'layers': {
        body: `
            <polygon points="12 3 3 8 12 13 21 8 12 3" fill="currentColor" fill-opacity="0.16"/>
            <path d="M3 12.5l9 5 9-5M3 17l9 5 9-5"/>
        `
    },
    'table': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2" fill="currentColor" fill-opacity="0.10"/>
            <path d="M3 9.5h18M3 14.5h18M9.5 4v16M15.5 4v16"/>
        `
    },
    'clock': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.11"/>
            <path d="M12 7.5V12l3 2"/>
        `
    },
    'shield-check': {
        body: `
            <path d="M12 3l7.5 3v5.4c0 4.6-3.1 8.4-7.5 9.6-4.4-1.2-7.5-5-7.5-9.6V6L12 3z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M9 12l2.2 2.2 4-4.2"/>
        `
    },
    'folder-open': {
        body: `
            <path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4.2l1.8 2h7a2 2 0 0 1 2 2v1.5H4.8L3.5 18V6.5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M3.5 18l1.6-7.5h15.4L18.9 18a1.8 1.8 0 0 1-1.8 1.5H5.2A1.7 1.7 0 0 1 3.5 18z"/>
        `
    },
    'panel-right': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.08"/>
            <path d="M14.5 4v16"/>
        `
    },
    'dock': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.08"/>
            <rect x="7" y="14.5" width="10" height="2.8" rx="1.4" fill="currentColor" fill-opacity="0.35" stroke="none"/>
        `
    },
    'zap': {
        body: `<path d="M13 2.5L4.5 13h6.5l-1 8.5L19.5 11H13l0-8.5z" fill="currentColor" fill-opacity="0.16"/>`
    },
    'workflow': {
        body: `
            <rect x="3" y="3" width="6" height="6" rx="1.5" fill="currentColor" fill-opacity="0.2"/>
            <rect x="15" y="3" width="6" height="6" rx="1.5" fill="currentColor" fill-opacity="0.2"/>
            <rect x="9" y="15" width="6" height="6" rx="1.5" fill="currentColor" fill-opacity="0.2"/>
            <path d="M6 9v3a3 3 0 0 0 3 3h3m6-6v3a3 3 0 0 1-3 3"/>
        `
    },
    'cube': {
        body: `
            <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" fill="currentColor" fill-opacity="0.13"/>
            <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>
        `
    },
    'calendar': {
        body: `
            <rect x="3.5" y="5" width="17" height="15.5" rx="2.2" fill="currentColor" fill-opacity="0.11"/>
            <path d="M8 3v4M16 3v4M3.5 10h17"/>
        `
    },
    'user': {
        body: `
            <circle cx="12" cy="8.5" r="3.6" fill="currentColor" fill-opacity="0.14"/>
            <path d="M5 19.5c1-3.2 3.7-5 7-5s6 1.8 7 5"/>
        `
    },
    'mail': {
        body: `
            <rect x="3" y="5" width="18" height="14" rx="2.2" fill="currentColor" fill-opacity="0.11"/>
            <path d="M3.5 7l8.5 6 8.5-6"/>
        `
    },
    'phone': {
        body: `<path d="M6.5 4h3.2l1.3 3.6-2 1.5a11 11 0 0 0 5.9 5.9l1.5-2L20 14.3v3.2a2 2 0 0 1-2.2 2A14.5 14.5 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z" fill="currentColor" fill-opacity="0.12"/>`
    },
    'download': {
        body: `
            <path d="M12 4v11M8 11.5l4 4 4-4"/>
            <path d="M4 17.5v1.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/>
        `
    },
    'upload': {
        body: `
            <path d="M12 15.5V4.5M8 8.5l4-4 4 4"/>
            <path d="M4 17.5v1.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/>
        `
    },
    'award': {
        body: `
            <circle cx="12" cy="9" r="5" fill="currentColor" fill-opacity="0.15"/>
            <path d="M9.2 13.3L8 21l4-2.2L16 21l-1.2-7.7"/>
        `
    },
    'copy': {
        body: `
            <rect x="9" y="9" width="11" height="11" rx="2" fill="currentColor" fill-opacity="0.12"/>
            <path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/>
        `
    },
    'link': {
        body: `<path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l2.5-2.5a4.5 4.5 0 0 0-6.4-6.4l-1.3 1.3M14 10.5a4.5 4.5 0 0 0-6.4-.4L5.1 12.6a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"/>`
    },
    'image': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.10"/>
            <circle cx="8.5" cy="9" r="1.5" fill="currentColor" stroke="none"/>
            <path d="M21 15.5l-4.5-4.5-6.5 6.5M14 17.5l-3-3-4 4"/>
        `
    },
    'star': {
        body: `<polygon points="12 3 14.8 8.7 21 9.6 16.5 14 17.6 20.2 12 17.3 6.4 20.2 7.5 14 3 9.6 9.2 8.7 12 3" fill="currentColor" fill-opacity="0.15"/>`
    },
    'home': {
        body: `
            <path d="M3.5 10.5L12 3.5l8.5 7V19a1.8 1.8 0 0 1-1.8 1.8H5.3A1.8 1.8 0 0 1 3.5 19v-8.5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M9.5 20.8V14h5v6.8"/>
        `
    },
    'arrow-up': {
        body: `<path d="M12 19V5M6 11l6-6 6 6"/>`
    },
    'arrow-down': {
        body: `<path d="M12 5v14M6 13l6 6 6-6"/>`
    },
    'arrow-left-right': {
        body: `<path d="M4 9h16M16 5l4 4-4 4M20 15H4M8 11l-4 4 4 4"/>`
    },
    'chevron-up': {
        body: `<path d="M18 15l-6-6-6 6"/>`
    },
    'circle': {
        body: `<circle cx="12" cy="12" r="7.5" fill="currentColor" fill-opacity="0.14"/>`
    },
    'circle-minus': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.12"/>
            <path d="M8.5 12h7"/>
        `
    },
    'coins': {
        body: `
            <circle cx="9.5" cy="10" r="5.5" fill="currentColor" fill-opacity="0.15"/>
            <path d="M15.8 10.6a5.5 5.5 0 1 1-5.2 8.7"/>
            <path d="M9.5 7.5v5M7.8 9.2h3.4"/>
        `
    },
    'expand': {
        body: `<path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6"/>`
    },
    'minimize': {
        body: `<path d="M4 14h6v6M10 14l-6 6M20 10h-6V4M14 10l6-6"/>`
    },
    'flask': {
        body: `
            <path d="M9 3h6M10 3v5.5L5.2 17.6A2.2 2.2 0 0 0 7.1 21h9.8a2.2 2.2 0 0 0 1.9-3.4L14 8.5V3" fill="currentColor" fill-opacity="0.12"/>
            <path d="M7.5 15h9"/>
        `
    },
    'save': {
        body: `
            <path d="M5 4h11l3 3v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M8 4v5h7V4M8 20.5v-6h8v6"/>
        `
    },
    'football': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.10"/>
            <polygon points="12 8.2 15.4 10.7 14.1 14.6 9.9 14.6 8.6 10.7" fill="currentColor" fill-opacity="0.22"/>
            <path d="M12 3v5.2M20.5 9.2l-5.1 1.5M17.3 19.2l-3.2-4.6M6.7 19.2l3.2-4.6M3.5 9.2l5.1 1.5"/>
        `
    },
    'grip-vertical': {
        body: `
            <circle cx="9.2" cy="6.5" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="14.8" cy="6.5" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="9.2" cy="12" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="14.8" cy="12" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="9.2" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="14.8" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>
        `
    },
    'hourglass': {
        body: `
            <path d="M6.5 3h11M6.5 21h11"/>
            <path d="M8 3v3.5a4 4 0 0 0 2 3.5l2 1.2 2-1.2a4 4 0 0 0 2-3.5V3" fill="currentColor" fill-opacity="0.14"/>
            <path d="M8 21v-3.5a4 4 0 0 1 2-3.5l2-1.2 2 1.2a4 4 0 0 1 2 3.5V21" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'id-badge': {
        body: `
            <rect x="5" y="3.5" width="14" height="17" rx="2.4" fill="currentColor" fill-opacity="0.11"/>
            <path d="M9.5 3.5v2h5v-2"/>
            <circle cx="12" cy="11" r="2.2"/>
            <path d="M8.5 17c.7-1.4 1.9-2.1 3.5-2.1s2.8.7 3.5 2.1"/>
        `
    },
    'list-checks': {
        body: `
            <path d="M4 7.5l1.6 1.6L8.5 6M11 7.5h9"/>
            <path d="M4 12.5l1.6 1.6L8.5 11M11 12.5h9"/>
            <path d="M4 17.5l1.6 1.6L8.5 16M11 17.5h9"/>
        `
    },
    'map-pin': {
        body: `
            <path d="M12 21s-6.5-5.2-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.8 12 21 12 21z" fill="currentColor" fill-opacity="0.14"/>
            <circle cx="12" cy="10.5" r="2.3"/>
        `
    },
    'cpu': {
        body: `
            <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" fill-opacity="0.13"/>
            <rect x="9.5" y="9.5" width="5" height="5" rx="0.8"/>
            <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>
        `
    },
    'microscope': {
        body: `
            <path d="M6 20h12M9 20a6 6 0 0 0 6-6v-1"/>
            <path d="M11 4l3 1.7-2.6 4.6-3-1.7L11 4z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M8.5 13h6"/>
        `
    },
    'smartphone': {
        body: `
            <rect x="6.5" y="2.5" width="11" height="19" rx="2.4" fill="currentColor" fill-opacity="0.11"/>
            <circle cx="12" cy="18" r="0.9" fill="currentColor" stroke="none"/>
        `
    },
    'music': {
        body: `
            <path d="M9 18V6.5l10-2V16"/>
            <circle cx="6.8" cy="18" r="2.2" fill="currentColor" fill-opacity="0.18"/>
            <circle cx="16.8" cy="16" r="2.2" fill="currentColor" fill-opacity="0.18"/>
        `
    },
    'pen-nib': {
        body: `
            <path d="M12 19l7-7 2 2-7 7-2-2z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M18 13l-1.5-7.5L3 3l2.5 13.5L13 18l5-5z" fill="currentColor" fill-opacity="0.10"/>
            <path d="M3 3l7.2 7.2"/>
            <circle cx="11.2" cy="11.2" r="1.4"/>
        `
    },
    'play': {
        body: `<polygon points="7 5 19 12 7 19 7 5" fill="currentColor" fill-opacity="0.18"/>`
    },
    'pause': {
        body: `
            <rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" fill-opacity="0.18"/>
            <rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" fill-opacity="0.18"/>
        `
    },
    'rocket': {
        body: `
            <path d="M14.5 4.5c2.6-.9 4.7-.7 5.2-.2.5.5.7 2.6-.2 5.2-1.1 3-3.5 5.4-6.5 6.5l-4-4c1.1-3 3.5-5.4 6.5-6.5z" fill="currentColor" fill-opacity="0.15"/>
            <path d="M9 12L5.5 13l-1.5 3 3-1.5L8 18l1-3.5"/>
            <circle cx="14.5" cy="9.5" r="1.2" fill="currentColor" stroke="none"/>
        `
    },
    'scale': {
        body: `
            <path d="M12 4v16M7 20h10M5 7h14"/>
            <path d="M5 7l-2.5 6h5L5 7zM19 7l-2.5 6h5L19 7z" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'sprout': {
        body: `
            <path d="M12 20v-9"/>
            <path d="M12 12c0-4.2 3-7 7.5-7 0 4.5-2.8 7-7.5 7z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M12 14c0-3.5-2.5-6-6.5-6 0 3.8 2.4 6 6.5 6z" fill="currentColor" fill-opacity="0.12"/>
        `
    },
    'signature': {
        body: `
            <path d="M3 18.5h18"/>
            <path d="M4 15c1.8-4.5 3.6-7.5 4.7-7.5 1.2 0 .2 5.5 1.5 5.5 1.1 0 2.5-3.2 3.6-3.2 1 0 1 2.7 2.4 2.7 1.1 0 2-.8 3.3-1.8"/>
        `
    },
    'trophy': {
        body: `
            <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M7 6H4.5a2 2 0 0 0 0 4H7M17 6h2.5a2 2 0 0 1 0 4H17"/>
            <path d="M12 14v4M8.5 20h7"/>
        `
    },
    'user-check': {
        body: `
            <circle cx="9.5" cy="8.5" r="3.4" fill="currentColor" fill-opacity="0.15"/>
            <path d="M3 19.5c.8-3 3.4-4.7 6.5-4.7 1.9 0 3.6.7 4.8 1.9"/>
            <path d="M15.5 12.2l1.8 1.8 3.7-3.8"/>
        `
    },
    'atom': {
        body: `
            <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(45 12 12)"/>
            <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-45 12 12)"/>
            <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>
        `
    },
    'megaphone': {
        body: `
            <path d="M4 11v2a2 2 0 0 0 2 2h1.5l1.5 4.5h2.2L10 15h1.5l7.5 3.5V5.5L11.5 9H6a2 2 0 0 0-2 2z" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'target': {
        body: `
            <circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.10"/>
            <circle cx="12" cy="12" r="5"/>
            <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>
        `
    },
    'hash': {
        body: `<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>`
    },
    'dollar-sign': {
        body: `<path d="M12 2.5v19M16.5 7c0-1.9-2-3.2-4.5-3.2S7.5 5.1 7.5 7s1.8 2.8 4.5 3.4 4.8 1.6 4.8 3.8-2.1 3.5-4.8 3.5-4.8-1.3-4.8-3.3"/>`
    },
    'percent': {
        body: `
            <path d="M19 5L5 19"/>
            <circle cx="6.5" cy="6.5" r="2.5" fill="currentColor" fill-opacity="0.14"/>
            <circle cx="17.5" cy="17.5" r="2.5" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'mouse-pointer': {
        body: `<path d="M5 3.5l13.5 6.8-5.7 1.8-2.4 5.7L5 3.5z" fill="currentColor" fill-opacity="0.16"/><path d="M12.8 12.1l5.2 5.2"/>`
    },
    'chart-bar': {
        body: `
            <rect x="4" y="13" width="4" height="7" rx="1" fill="currentColor" fill-opacity="0.16"/>
            <rect x="10" y="9" width="4" height="11" rx="1" fill="currentColor" fill-opacity="0.16"/>
            <rect x="16" y="4" width="4" height="16" rx="1"/>
            <path d="M3 20h18"/>
        `
    },
    'layout-grid': {
        body: `
            <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill="currentColor" fill-opacity="0.14"/>
            <rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/>
            <rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/>
            <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" fill="currentColor" fill-opacity="0.14"/>
        `
    },
    'reply': {
        body: `<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5V19"/>`
    },
    'battery-full': {
        body: `
            <rect x="2.5" y="7" width="17" height="10" rx="2" fill="currentColor" fill-opacity="0.12"/>
            <rect x="5" y="9.5" width="12" height="5" rx="0.8" fill="currentColor" stroke="none"/>
            <path d="M21.5 10v4"/>
        `
    },
    'circle-x': {
        body: `
            <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.12"/>
            <path d="M15 9l-6 6M9 9l6 6"/>
        `
    },
    'delete-left': {
        body: `
            <path d="M21 5H9l-6 7 6 7h12a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 21 5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M17 9.5l-5 5M12 9.5l5 5"/>
        `
    },
    'message': {
        body: `<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8A2.5 2.5 0 0 1 17.5 16H9l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8z" fill="currentColor" fill-opacity="0.12"/>`
    },
    'messages': {
        body: `
            <path d="M14 9a2 2 0 0 1-2 2H6l-3 3V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M17 8h2a2 2 0 0 1 2 2v9l-3-3h-6a2 2 0 0 1-2-2v-1"/>
        `
    },
    'brain': {
        body: `
            <path d="M9.5 4.5a3 3 0 0 0-5.2 2.1A3.2 3.2 0 0 0 3.5 12a3.2 3.2 0 0 0 1.6 5.6A3 3 0 0 0 12 18.5V5.5a2.5 2.5 0 0 0-2.5-1z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M14.5 4.5a3 3 0 0 1 5.2 2.1 3.2 3.2 0 0 1 .8 5.4 3.2 3.2 0 0 1-1.6 5.6A3 3 0 0 1 12 18.5V5.5a2.5 2.5 0 0 1 2.5-1z" fill="currentColor" fill-opacity="0.10"/>
        `
    },
    'shapes': {
        body: `
            <path d="M8.5 3.5L4 11h9L8.5 3.5z" fill="currentColor" fill-opacity="0.16"/>
            <circle cx="17.5" cy="7.5" r="3.5" fill="currentColor" fill-opacity="0.12"/>
            <rect x="4" y="14" width="7" height="7" rx="1.4"/>
            <path d="M14.5 17.5h6M17.5 14.5v6"/>
        `
    },
    'leaf': {
        body: `
            <path d="M19.5 4.5C11 4.5 5 9 5 17.5c0 1 .2 1.8.5 2.5 8.5 0 14-6 14-15.5z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M5 19.5l9-9"/>
        `
    },
    'font': {
        body: `<path d="M5 19L12 4l7 15M7.5 14h9"/>`
    },
    'masks': {
        body: `
            <path d="M3.5 6.5c0-.8.7-1.5 1.5-1.5h7c.8 0 1.5.7 1.5 1.5V11a5 5 0 0 1-10 0V6.5z" fill="currentColor" fill-opacity="0.14"/>
            <path d="M10.5 12.5V9.5c0-.8.7-1.5 1.5-1.5h7c.8 0 1.5.7 1.5 1.5V14a5 5 0 0 1-10 0v-1.5z" fill="currentColor" fill-opacity="0.10"/>
        `
    },
    'code-compare': {
        body: `
            <circle cx="6" cy="6" r="2.2" fill="currentColor" fill-opacity="0.16"/>
            <circle cx="18" cy="18" r="2.2" fill="currentColor" fill-opacity="0.16"/>
            <path d="M13 6h3a2 2 0 0 1 2 2v7.8M11 18H8a2 2 0 0 1-2-2V8.2"/>
            <path d="M15 4l-2 2 2 2M9 16l2 2-2 2"/>
        `
    },
    'hard-drive': {
        body: `
            <rect x="3" y="13" width="18" height="7" rx="2" fill="currentColor" fill-opacity="0.14"/>
            <path d="M5.5 13l2.2-7.5A2 2 0 0 1 9.6 4h4.8a2 2 0 0 1 1.9 1.5L18.5 13"/>
            <circle cx="16.5" cy="16.5" r="1" fill="currentColor" stroke="none"/>
            <path d="M7 16.5h4"/>
        `
    },
    'clipboard-list': {
        body: `
            <rect x="5" y="4.5" width="14" height="16.5" rx="2.2" fill="currentColor" fill-opacity="0.11"/>
            <rect x="9" y="2.5" width="6" height="3.5" rx="1"/>
            <path d="M9 11h6M9 15h6"/>
        `
    },
    'inbox': {
        body: `
            <path d="M4 13l2-8h12l2 8v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5z" fill="currentColor" fill-opacity="0.12"/>
            <path d="M4 13h4.5l1.5 2.5h4L15.5 13H20"/>
        `
    },
    'calendar-check': {
        body: `
            <rect x="3.5" y="5" width="17" height="15.5" rx="2.2" fill="currentColor" fill-opacity="0.11"/>
            <path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4"/>
        `
    },
    'cart-shopping': {
        body: `
            <path d="M3 4h2.5l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.5a1.5 1.5 0 0 0 1.4-1.1L21 7.5H6.5" fill="currentColor" fill-opacity="0.10"/>
            <circle cx="9.5" cy="19.5" r="1.4" fill="currentColor" stroke="none"/>
            <circle cx="17.5" cy="19.5" r="1.4" fill="currentColor" stroke="none"/>
        `
    },
    'columns': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2" fill="currentColor" fill-opacity="0.10"/>
            <path d="M12 4v16"/>
        `
    },
    'window-maximize': {
        body: `
            <rect x="3" y="4" width="18" height="16" rx="2.2" fill="currentColor" fill-opacity="0.10"/>
            <path d="M3 9h18"/>
        `
    },
    'compass-drafting': {
        body: `
            <circle cx="12" cy="5.5" r="2" fill="currentColor" fill-opacity="0.16"/>
            <path d="M12 7.5L6.5 20.5M12 7.5l5.5 13M6.5 14.5a7.5 7.5 0 0 0 11 0"/>
        `
    },
    'quote-left': {
        body: `
            <path d="M10 11H6.5a2 2 0 0 1-2-2V8a3 3 0 0 1 3-3h1v3.5H10V11zm9.5 0H16a2 2 0 0 1-2-2V8a3 3 0 0 1 3-3h1v3.5h1.5V11z" fill="currentColor" fill-opacity="0.16"/>
            <path d="M10 11v2.5a3.5 3.5 0 0 1-3.5 3.5H5.5M19.5 11v2.5a3.5 3.5 0 0 1-3.5 3.5H15"/>
        `
    },
    'login': {
        body: `<path d="M10 17l5-5-5-5M15 12H3M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/>`
    },
    'arrows-left-right': {
        body: `<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>`
    },
    'brackets-curly': {
        body: `<path d="M8 4H6.5a2 2 0 0 0-2 2v3.5A2.5 2.5 0 0 1 2 12a2.5 2.5 0 0 1 2.5 2.5V18a2 2 0 0 0 2 2H8M16 4h1.5a2 2 0 0 1 2 2v3.5A2.5 2.5 0 0 0 22 12a2.5 2.5 0 0 0-2.5 2.5V18a2 2 0 0 1-2 2H16"/>`
    }
};

/**
 * Maps legacy Font Awesome icon classes (including DB-supplied module icons)
 * directly onto Lobey OS's modern contextual SVG system.
 */
const LEGACY_FA_MAP = {
    'fa-grip': 'app-launcher',
    'fa-chart-pie': 'analytics',
    'fa-chart-line': 'analytics',
    'fa-chart-bar': 'chart-bar',
    'fa-address-book': 'directory',
    'fa-user-graduate': 'students',
    'fa-book-open': 'academics',
    'fa-book': 'academics',
    'fa-diagram-project': 'sections',
    'fa-laptop-code': 'cbt',
    'fa-vault': 'bursary',
    'fa-credit-card': 'checkout',
    'fa-building-columns': 'direct-debit',
    'fa-paper-plane': 'mailer',
    'fa-bag-shopping': 'appstore',
    'fa-user-shield': 'staff-rbac',
    'fa-database': 'data-tools',
    'fa-stamp': 'branding',
    'fa-globe': 'globe',
    'fa-desktop': 'terminals',
    'fa-sliders': 'sliders',
    'fa-sliders-h': 'sliders',
    'fa-key': 'key',
    'fa-school': 'school',
    'fa-magnifying-glass': 'search',
    'fa-compass': 'compass',
    'fa-bars': 'menu',
    'fa-bars-staggered': 'menu',
    'fa-angles-left': 'sidebar-collapse',
    'fa-angles-right': 'sidebar-expand',
    'fa-ellipsis-vertical': 'more-vertical',
    'fa-ellipsis': 'more-horizontal',
    'fa-chevron-down': 'chevron-down',
    'fa-chevron-right': 'chevron-right',
    'fa-chevron-left': 'chevron-left',
    'fa-arrow-right': 'arrow-right',
    'fa-arrow-left': 'arrow-left',
    'fa-arrow-up-right-from-square': 'external-link',
    'fa-external-link': 'external-link',
    'fa-external-link-alt': 'external-link',
    'fa-plus': 'plus',
    'fa-xmark': 'x',
    'fa-circle-xmark': 'circle-x',
    'fa-check': 'check',
    'fa-circle-check': 'check-circle',
    'fa-triangle-exclamation': 'alert-triangle',
    'fa-circle-exclamation': 'alert-circle',
    'fa-circle-info': 'info',
    'fa-bell': 'bell',
    'fa-rotate': 'sync',
    'fa-rotate-right': 'refresh',
    'fa-arrow-rotate-right': 'refresh',
    'fa-rotate-left': 'undo',
    'fa-rotate-ccw': 'undo',
    'fa-arrows-rotate': 'sync',
    'fa-undo': 'undo',
    'fa-ticket': 'ticket',
    'fa-code': 'code',
    'fa-brackets-curly': 'brackets-curly',
    'fa-calculator': 'calculator',
    'fa-paperclip': 'paperclip',
    'fa-server': 'server',
    'fa-file-text': 'file-text',
    'fa-file-lines': 'file-text',
    'fa-file-alt': 'file-text',
    'fa-file-circle-check': 'clipboard-check',
    'fa-file-zipper': 'folder-open',
    'fa-file-code': 'code',
    'fa-clock-rotate-left': 'clock',
    'fa-broom': 'trash',
    'fa-ban': 'circle-minus',
    'fa-minus': 'circle-minus',
    'fa-unlock-keyhole': 'unlock',
    'fa-people-roof': 'school',
    'fa-chalkboard-user': 'academics',
    'fa-wifi': 'wifi',
    'fa-cloud-arrow-up': 'cloud-upload',
    'fa-cloud': 'cloud',
    'fa-palette': 'palette',
    'fa-circle-half-stroke': 'contrast',
    'fa-moon': 'moon',
    'fa-water': 'waves',
    'fa-tree': 'trees',
    'fa-sun': 'sun',
    'fa-heart': 'heart',
    'fa-circle-question': 'help-circle',
    'fa-lock': 'lock',
    'fa-lock-open': 'unlock',
    'fa-right-from-bracket': 'log-out',
    'fa-arrow-right-to-bracket': 'login',
    'fa-right-to-bracket': 'login',
    'fa-user-plus': 'user-plus',
    'fa-users-gear': 'users',
    'fa-users': 'users',
    'fa-clipboard-check': 'clipboard-check',
    'fa-clipboard-list': 'clipboard-list',
    'fa-receipt': 'receipt',
    'fa-file-invoice': 'file-invoice',
    'fa-file-invoice-dollar': 'file-invoice',
    'fa-filter': 'filter',
    'fa-eye': 'eye',
    'fa-eye-slash': 'eye-off',
    'fa-trash-can': 'trash',
    'fa-trash': 'trash',
    'fa-trash-2': 'trash',
    'fa-pen': 'edit',
    'fa-pen-fancy': 'pen-nib',
    'fa-print': 'printer',
    'fa-wand-magic-sparkles': 'sparkles',
    'fa-wand-sparkles': 'sparkles',
    'fa-sparkles': 'sparkles',
    'fa-layer-group': 'layers',
    'fa-table-cells': 'table',
    'fa-table-columns': 'columns',
    'fa-border-all': 'table',
    'fa-clock': 'clock',
    'fa-shield-halved': 'shield-check',
    'fa-building-shield': 'shield-check',
    'fa-folder-open': 'folder-open',
    'fa-chalkboard': 'layers',
    'fa-cube': 'cube',
    'fa-calendar': 'calendar',
    'fa-calendar-days': 'calendar',
    'fa-calendar-check': 'calendar-check',
    'fa-user': 'user',
    'fa-circle-user': 'user',
    'fa-id-card': 'directory',
    'fa-envelope': 'mail',
    'fa-phone': 'phone',
    'fa-download': 'download',
    'fa-file-export': 'download',
    'fa-upload': 'upload',
    'fa-file-import': 'upload',
    'fa-file-csv': 'table',
    'fa-file-pdf': 'report-cards',
    'fa-award': 'award',
    'fa-medal': 'award',
    'fa-graduation-cap': 'students',
    'fa-gear': 'settings',
    'fa-gears': 'settings',
    'fa-house': 'home',
    'fa-star': 'star',
    'fa-copy': 'copy',
    'fa-link': 'link',
    'fa-image': 'image',
    'fa-camera': 'image',
    'fa-shield': 'shield-check',
    'fa-bolt': 'zap',
    'fa-bolt-lightning': 'zap',
    'fa-pen-to-square': 'edit',
    'fa-pencil': 'edit',
    'fa-check-double': 'check-circle',
    'fa-check-circle': 'check-circle',
    'fa-shield-check': 'shield-check',
    'fa-arrow-up': 'arrow-up',
    'fa-arrow-down': 'arrow-down',
    'fa-arrow-right-arrow-left': 'arrow-left-right',
    'fa-arrows-left-right': 'arrows-left-right',
    'fa-chevron-up': 'chevron-up',
    'fa-circle': 'circle',
    'fa-circle-minus': 'circle-minus',
    'fa-coins': 'coins',
    'fa-dollar-sign': 'dollar-sign',
    'fa-percent': 'percent',
    'fa-hashtag': 'hash',
    'fa-hash': 'hash',
    'fa-envelope-open-text': 'mail',
    'fa-expand': 'expand',
    'fa-compress': 'minimize',
    'fa-flask': 'flask',
    'fa-floppy-disk': 'save',
    'fa-futbol': 'football',
    'fa-grip-vertical': 'grip-vertical',
    'fa-hourglass-half': 'hourglass',
    'fa-id-badge': 'id-badge',
    'fa-landmark': 'direct-debit',
    'fa-list-check': 'list-checks',
    'fa-location-dot': 'map-pin',
    'fa-microchip': 'cpu',
    'fa-microscope': 'microscope',
    'fa-mobile-screen': 'smartphone',
    'fa-music': 'music',
    'fa-pen-nib': 'pen-nib',
    'fa-play': 'play',
    'fa-pause': 'pause',
    'fa-rocket': 'rocket',
    'fa-scale-balanced': 'scale',
    'fa-seedling': 'sprout',
    'fa-signature': 'signature',
    'fa-sitemap': 'sections',
    'fa-swatchbook': 'palette',
    'fa-trophy': 'trophy',
    'fa-user-check': 'user-check',
    'fa-user-gear': 'staff-rbac',
    'fa-atom': 'atom',
    'fa-bullhorn': 'megaphone',
    'fa-bullseye': 'target',
    'fa-chart-simple': 'analytics',
    'fa-reply': 'reply',
    'fa-battery-full': 'battery-full',
    'fa-delete-left': 'delete-left',
    'fa-message': 'message',
    'fa-comments': 'messages',
    'fa-brain': 'brain',
    'fa-shapes': 'shapes',
    'fa-leaf': 'leaf',
    'fa-font': 'font',
    'fa-masks-theater': 'masks',
    'fa-code-compare': 'code-compare',
    'fa-hard-drive': 'hard-drive',
    'fa-inbox': 'inbox',
    'fa-cart-shopping': 'cart-shopping',
    'fa-window-maximize': 'window-maximize',
    'fa-compass-drafting': 'compass-drafting',
    'fa-quote-left': 'quote-left',
    'fa-mouse-pointer': 'mouse-pointer',
    'fa-layout-grid': 'layout-grid'
};

/**
 * Resolve either a semantic icon name ('bursary', 'academics') or a legacy FA class ('fa-solid fa-vault')
 */
export function resolveIconName(nameOrFa) {
    if (!nameOrFa) return 'cube';
    const raw = String(nameOrFa).trim();
    if (ICONS[raw]) return raw;
    if (LEGACY_FA_MAP[raw]) return LEGACY_FA_MAP[raw];
    if (LEGACY_FA_MAP[`fa-${raw}`]) return LEGACY_FA_MAP[`fa-${raw}`];
    const tokens = raw.split(/\s+/);
    for (const tok of tokens) {
        if (LEGACY_FA_MAP[tok]) return LEGACY_FA_MAP[tok];
        if (ICONS[tok]) return tok;
        const stripped = tok.replace(/^fa-/, '');
        if (ICONS[stripped]) return stripped;
        if (LEGACY_FA_MAP[stripped]) return LEGACY_FA_MAP[stripped];
        if (LEGACY_FA_MAP[`fa-${stripped}`]) return LEGACY_FA_MAP[`fa-${stripped}`];
    }
    return null;
}

/**
 * Render a crisp inline SVG icon.
 * @param {string} nameOrFa Semantic key or legacy Font Awesome class string
 * @param {object} opts { size?: number|string, className?: string, strokeWidth?: number, title?: string }
 */
export function renderIcon(nameOrFa, { size = 18, className = '', strokeWidth = 1.7, title = '' } = {}) {
    const escAttr = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const key = resolveIconName(nameOrFa);
    if (!key) {
        // Fallback safely to Font Awesome if an unmapped specialized icon class is passed
        const rawStr = String(nameOrFa || 'fa-solid fa-cube').trim();
        const safeClass = escAttr(/\bfa-/.test(rawStr) ? rawStr : `fa-solid fa-${rawStr}`);
        const extra = className ? ` ${escAttr(className)}` : '';
        return `<i class="${safeClass}${extra}" aria-hidden="true"></i>`;
    }
    const def = ICONS[key];
    const cls = ['lobey-icon', className ? escAttr(className) : ''].filter(Boolean).join(' ');
    const a11y = title
        ? `role="img" aria-label="${escAttr(title)}"`
        : 'aria-hidden="true"';

    return `<svg class="${cls}" data-lobey-icon="${key}" width="${escAttr(size)}" height="${escAttr(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${escAttr(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${def.body}</svg>`;
}

export { ICONS };

const FA_SIZE_TO_EM = {
    'fa-2xs': '0.625em',
    'fa-xs': '0.75em',
    'fa-sm': '0.875em',
    'fa-lg': '1.25em',
    'fa-xl': '1.5em',
    'fa-2xl': '2em',
    'fa-2x': '2em',
    'fa-3x': '3em',
    'fa-4x': '4em'
};

/**
 * Upgrade remaining legacy <i class="fa-..."> nodes inside a container to crisp
 * contextual inline SVG icons, preserving utility spacing/color/size classes and attributes.
 */
export function upgradeLegacyIcons(root = document.body) {
    if (!root || !root.querySelectorAll) return;
    const nodes = root.querySelectorAll('i[class*="fa-"]');
    for (const el of nodes) {
        if (
            el.classList.contains('fa-spin') ||
            el.classList.contains('fa-pulse') ||
            el.hasAttribute('data-no-icon-upgrade')
        ) {
            continue;
        }
        if (el.closest('.lobey-rte-toolbar')) continue;

        const key = resolveIconName(el.className);
        if (!key) continue;

        let resolvedSize = '1em';
        const extraClasses = [];
        for (const c of Array.from(el.classList)) {
            if (FA_SIZE_TO_EM[c]) {
                resolvedSize = FA_SIZE_TO_EM[c];
                continue;
            }
            if (!c.startsWith('fa-') && c !== 'fa' && c !== 'fas' && c !== 'far' && c !== 'fab') {
                extraClasses.push(c);
            }
        }

        const tpl = document.createElement('template');
        tpl.innerHTML = renderIcon(key, {
            size: resolvedSize,
            className: extraClasses.join(' ')
        }).trim();
        const svg = tpl.content.firstElementChild;
        if (svg) {
            for (const attr of Array.from(el.attributes)) {
                if (attr.name === 'class') continue;
                if (attr.name === 'aria-hidden' && svg.hasAttribute('aria-label')) continue;
                svg.setAttribute(attr.name, attr.value);
            }
            el.replaceWith(svg);
        }
    }
}

let iconObserverStarted = false;
export function initContextualIconObserver() {
    if (iconObserverStarted || typeof MutationObserver === 'undefined') return;
    iconObserverStarted = true;
    upgradeLegacyIcons(document.body);

    let scheduled = false;
    const observer = new MutationObserver((mutations) => {
        if (scheduled) return;
        let hasRelevant = false;
        for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length > 0) {
                for (const node of m.addedNodes) {
                    if (node.nodeType === 1) {
                        if (node.tagName === 'I' || node.querySelector?.('i[class*="fa-"]')) {
                            hasRelevant = true;
                            break;
                        }
                    }
                }
            }
            if (hasRelevant) break;
        }
        if (!hasRelevant) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            upgradeLegacyIcons(document.body);
        });
    });
    observer.observe(document.body, { childList: true, subtree: true });
}
