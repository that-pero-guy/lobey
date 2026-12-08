/**
 * Lobey OS - Reusable Drag-and-Drop Primitives
 * Supports both pointer drag-and-drop reordering (with visual insertion indicators),
 * keyboard/touch move controls, and drag-and-drop file upload dropzones.
 */

/**
 * Enable drag-and-drop reordering on a vertical list container.
 * Items must have `data-sort-index="<number>"` (or order is inferred from DOM children).
 */
export function bindSortableList(listEl, {
    itemSelector = '[data-sort-item]',
    onReorder = null
} = {}) {
    if (!listEl || listEl.dataset.sortableBound) return () => {};
    listEl.dataset.sortableBound = '1';

    let draggedEl = null;
    let draggedIndex = -1;
    const interactiveSel = 'input, textarea, select, [contenteditable="true"], .lobey-rte, button:not([data-drag-handle])';

    const getItems = () => Array.from(listEl.querySelectorAll(`:scope > ${itemSelector}`));

    const clearIndicators = () => {
        getItems().forEach((el) => {
            el.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging');
        });
    };

    const resetDraggable = () => {
        getItems().forEach((el) => el.setAttribute('draggable', 'true'));
    };

    const onWindowMouseUp = () => {
        if (!listEl.isConnected) {
            window.removeEventListener('mouseup', onWindowMouseUp);
            return;
        }
        resetDraggable();
    };
    window.addEventListener('mouseup', onWindowMouseUp);

    getItems().forEach((item, idx) => {
        item.setAttribute('draggable', 'true');
        item.dataset.sortIndex = String(idx);

        // Prevent accidental drag when interacting with inputs, buttons, or rich editors inside an item
        item.addEventListener('mousedown', (e) => {
            const interactive = e.target.closest(interactiveSel);
            item.setAttribute('draggable', interactive ? 'false' : 'true');
        });
        item.addEventListener('mouseup', () => {
            item.setAttribute('draggable', 'true');
        });

        item.addEventListener('dragstart', (e) => {
            const interactive = e.target.closest?.(interactiveSel);
            if (interactive) {
                e.preventDefault();
                return;
            }
            draggedEl = item;
            draggedIndex = getItems().indexOf(item);
            item.classList.add('is-dragging');
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                try {
                    e.dataTransfer.setData('text/plain', String(draggedIndex));
                } catch { /* noop */ }
            }
        });

        item.addEventListener('dragover', (e) => {
            if (!draggedEl || draggedEl === item) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

            const rect = item.getBoundingClientRect();
            const isAfter = (e.clientY - rect.top) > rect.height / 2;

            getItems().forEach((el) => el.classList.remove('is-drop-before', 'is-drop-after'));
            item.classList.add(isAfter ? 'is-drop-after' : 'is-drop-before');
        });

        item.addEventListener('dragleave', (e) => {
            if (e.relatedTarget && item.contains(e.relatedTarget)) return;
            item.classList.remove('is-drop-before', 'is-drop-after');
        });

        item.addEventListener('drop', (e) => {
            if (!draggedEl || draggedEl === item) return;
            e.preventDefault();
            e.stopPropagation();

            const items = getItems();
            const fromIndex = items.indexOf(draggedEl);
            let targetIndex = items.indexOf(item);
            const rect = item.getBoundingClientRect();
            const isAfter = (e.clientY - rect.top) > rect.height / 2;

            if (fromIndex === -1 || targetIndex === -1) {
                clearIndicators();
                return;
            }

            let toIndex = isAfter ? targetIndex + 1 : targetIndex;
            if (fromIndex < toIndex) toIndex -= 1;

            clearIndicators();
            draggedEl = null;
            draggedIndex = -1;

            if (fromIndex !== toIndex) {
                onReorder?.(fromIndex, toIndex);
            }
        });

        item.addEventListener('dragend', () => {
            clearIndicators();
            draggedEl = null;
            draggedIndex = -1;
        });

        // Accessible keyboard / touch reorder buttons
        item.querySelector('[data-move-up]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = getItems().indexOf(item);
            if (cur > 0) onReorder?.(cur, cur - 1);
        });
        item.querySelector('[data-move-down]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const items = getItems();
            const cur = items.indexOf(item);
            if (cur !== -1 && cur < items.length - 1) onReorder?.(cur, cur + 1);
        });
    });

    return () => {
        window.removeEventListener('mouseup', onWindowMouseUp);
        delete listEl.dataset.sortableBound;
    };
}

/**
 * Helper to move an element inside an array immutably / cleanly in-place
 */
export function arrayMove(arr, fromIndex, toIndex) {
    if (!Array.isArray(arr)) return arr;
    if (fromIndex < 0 || fromIndex >= arr.length) return arr;
    const clampedTo = Math.max(0, Math.min(arr.length - 1, toIndex));
    if (fromIndex === clampedTo) return arr;
    const [moved] = arr.splice(fromIndex, 1);
    arr.splice(clampedTo, 0, moved);
    return arr;
}

/**
 * Bind drag-and-drop + click-to-browse file handling on a dropzone element.
 * Supports MIME prefix filtering, extension whitelisting (e.g. ['.csv'] for Windows CSVs),
 * optional max file size validation, keyboard activation, and clear buttons.
 */
export function bindFileDropzone(zoneEl, {
    inputEl = null,
    acceptMimePrefix = 'image/',
    acceptExtensions = null,
    maxBytes = null,
    invalidTypeMessage = null,
    onFile = null,
    onError = null
} = {}) {
    if (!zoneEl || zoneEl.dataset.dropzoneBound) return;
    zoneEl.dataset.dropzoneBound = '1';
    const fileInput = inputEl || zoneEl.querySelector('input[type="file"]');

    const isFileTypeAllowed = (file) => {
        const mime = String(file.type || '').toLowerCase();
        const name = String(file.name || '').toLowerCase();

        const hasExtRule = Array.isArray(acceptExtensions) && acceptExtensions.length > 0;
        const extMatched = hasExtRule && acceptExtensions.some((ext) => name.endsWith(String(ext).toLowerCase()));

        let mimeMatched = false;
        if (acceptMimePrefix) {
            const prefixes = Array.isArray(acceptMimePrefix) ? acceptMimePrefix : [acceptMimePrefix];
            mimeMatched = Boolean(mime) && prefixes.some((p) => mime.startsWith(String(p).toLowerCase()));
        }

        if (hasExtRule && acceptMimePrefix) return extMatched || mimeMatched;
        if (hasExtRule) return extMatched;
        if (acceptMimePrefix) {
            if (mimeMatched) return true;
            // Fallback only for common image extensions when OS omits file.type
            if (acceptMimePrefix === 'image/' && !mime) {
                return /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(name);
            }
            return false;
        }
        return true;
    };

    const processFile = (file) => {
        if (!file) return;
        if (!isFileTypeAllowed(file)) {
            const fallbackMsg = Array.isArray(acceptExtensions) && acceptExtensions.length > 0
                ? `Please drop a supported file (${acceptExtensions.join(', ')}).`
                : 'Please drop a valid image file (PNG, JPG, or WebP).';
            onError?.(invalidTypeMessage || fallbackMsg);
            return;
        }
        if (maxBytes && file.size > maxBytes) {
            const mb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
            onError?.(`File is too large. Maximum allowed size is ${mb} MB.`);
            return;
        }
        onFile?.(file);
    };

    let dragDepth = 0;

    zoneEl.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth += 1;
        zoneEl.classList.add('is-dragover');
    });

    zoneEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        zoneEl.classList.add('is-dragover');
    });

    zoneEl.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) zoneEl.classList.remove('is-dragover');
    });

    zoneEl.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth = 0;
        zoneEl.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) processFile(file);
    });

    zoneEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-dropzone-clear], label, a, button:not([data-dropzone-browse])') || e.target === fileInput) return;
        fileInput?.click();
    });

    zoneEl.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, a, input, textarea, select')) {
            e.preventDefault();
            fileInput?.click();
        }
    });

    fileInput?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) processFile(file);
        e.target.value = '';
    });
}
