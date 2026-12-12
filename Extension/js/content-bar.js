// Better Bookmarks Bar — Content Script
// Injects an isolated Shadow DOM bookmarks bar that reveals when hovering at the top of any webpage.
(function() {
    'use strict';

    if (window.top !== window) return;
    if (document.getElementById('better-bookmarks-bar-host')) return;
    if (!window.BBBSettings || !window.BBBFavicon) return;

    const isExtensionPage = window.location.protocol === 'chrome-extension:';
    const currentHostname = isExtensionPage ? '' : window.BBBSettings.normalizeHostname(window.location.hostname);
    const isSettingsPreview = !!(document.body && document.body.dataset.bbbSettingsPreview === 'true');
    function isAlwaysVisiblePreview() {
        return isSettingsPreview && window.scrollY <= 8;
    }

    let settings = Object.assign({}, window.BBBSettings.DEFAULT_SETTINGS);
    let bookmarksBarNodes = [];
    let bookmarksBarId = '1';
    let overflowNodes = [];
    let openMenus = [];
    let openRootTrigger = null;
    let activeContextMenu = null;
    let activeContextSubmenu = null;
    let activeDialog = null;
    let isBarVisible = false;
    let isPinnedOpen = false;
    let isDraggingBookmark = false;
    let suppressKeyHeld = false;
    let dwellTimer = null;
    let dwellAnchorX = null;
    let dwellAnchorY = null;
    let hideTimer = null;
    let reloadTimer = null;
    let resizeRaf = null;
    let hasLoadedBookmarks = false;
    let tabZoom = 1;

    // ── Background messaging helper ──────────────────────────────────────────
    function sendBg(payload) {
        return new Promise((resolve) => {
            try {
                chrome.runtime.sendMessage(payload, (response) => {
                    if (chrome.runtime.lastError) {
                        resolve({ ok: false, error: chrome.runtime.lastError.message });
                        return;
                    }
                    resolve(response || { ok: false });
                });
            } catch (e) {
                resolve({ ok: false, error: e.message });
            }
        });
    }

    // ── Mount Shadow DOM ─────────────────────────────────────────────────────
    const hostEl = document.createElement('div');
    hostEl.id = 'better-bookmarks-bar-host';
    hostEl.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;';

    const shadow = hostEl.attachShadow({ mode: 'open' });

    const styleLink = document.createElement('link');
    styleLink.rel = 'stylesheet';
    styleLink.href = chrome.runtime.getURL('css/bar.css');
    shadow.appendChild(styleLink);

    const rootEl = document.createElement('div');
    rootEl.id = 'bbbRoot';
    rootEl.className = 'no-chrome-bookmarks-bar';

    const triggerEl = document.createElement('div');
    triggerEl.id = 'bbbHoverTrigger';
    triggerEl.setAttribute('aria-hidden', 'true');

    const barEl = document.createElement('nav');
    barEl.id = 'chromeBookmarksBar';
    barEl.setAttribute('aria-label', 'Better Bookmarks Bar');

    const trackEl = document.createElement('div');
    trackEl.id = 'chromeBookmarksTrack';

    const overflowBtn = document.createElement('button');
    overflowBtn.type = 'button';
    overflowBtn.id = 'chromeBookmarksOverflowBtn';
    overflowBtn.className = 'chromeBookmarkItem chromeBookmarkOverflowBtn hidden';
    overflowBtn.title = 'More bookmarks';
    overflowBtn.setAttribute('aria-label', 'More bookmarks');
    overflowBtn.setAttribute('aria-expanded', 'false');
    overflowBtn.textContent = '»';

    barEl.appendChild(trackEl);
    barEl.appendChild(overflowBtn);
    rootEl.appendChild(triggerEl);
    rootEl.appendChild(barEl);
    shadow.appendChild(rootEl);

    (document.documentElement || document.body).appendChild(hostEl);

    // ── Sync browser dark/light theme to toolbar icon ────────────────────────
    if (window.matchMedia) {
        const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
        const notifyScheme = (isDark) => {
            sendBg({ type: 'SYNC_COLOR_SCHEME', isDark: !!isDark });
        };
        notifyScheme(darkQuery.matches);
        if (darkQuery.addEventListener) {
            darkQuery.addEventListener('change', (e) => notifyScheme(e.matches));
        }
    }

    // ── Eligibility & Visibility Control ─────────────────────────────────────
    function getTotalPageZoom() {
        let cssZoom = 1;
        try {
            const z = parseFloat(window.getComputedStyle(document.documentElement).zoom);
            if (Number.isFinite(z) && z > 0) cssZoom = z;
        } catch (e) {}
        return (tabZoom > 0 ? tabZoom : 1) * cssZoom;
    }

    function getInvZoom() {
        return 1 / getTotalPageZoom();
    }

    function getEffectiveBarScale() {
        return (settings.scale || 1) / getTotalPageZoom();
    }

    function getActiveTriggerHeight() {
        const physicalTrigger = settings.triggerMode === 'custom'
            ? (settings.triggerHeight || 10)
            : Math.max(4, Math.round(((settings.shape === 'island' ? 38 : 36) * (settings.scale || 1)) / 2));
        return Math.max(2, Math.round(physicalTrigger / getTotalPageZoom()));
    }

    function isSuppressKeyHeld(evt) {
        const key = settings.suppressKey;
        if (!key || key === 'none') return false;
        if (evt) {
            if (key === 'Shift') return !!evt.shiftKey;
            if (key === 'Control') return !!evt.ctrlKey;
            if (key === 'Alt') return !!evt.altKey;
        }
        return suppressKeyHeld;
    }

    function isBarAllowed() {
        if (!settings.enabled) return false;
        if (window.BBBSettings.isSiteDisabled(settings, currentHostname)) return false;
        if (settings.hideInFullscreen && document.fullscreenElement) return false;
        if (bookmarksBarNodes.length === 0 && !isSettingsPreview) return false;
        return true;
    }

    function cancelDwellTimer() {
        if (dwellTimer) {
            clearTimeout(dwellTimer);
            dwellTimer = null;
        }
        dwellAnchorX = null;
        dwellAnchorY = null;
    }

    function cancelHideTimer() {
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
    }

    function refreshTabZoom() {
        sendBg({ type: 'GET_TAB_ZOOM' }).then((zoomRes) => {
            if (zoomRes && zoomRes.ok && Number.isFinite(zoomRes.zoomFactor) && zoomRes.zoomFactor > 0) {
                if (Math.abs(zoomRes.zoomFactor - tabZoom) > 0.0001) {
                    tabZoom = zoomRes.zoomFactor;
                    syncBarSettingsClasses();
                    requestAnimationFrame(updateOverflowLayout);
                }
            }
        });
    }

    function showBar() {
        if (!isBarAllowed() || (!isAlwaysVisiblePreview() && isSuppressKeyHeld())) return;
        cancelDwellTimer();
        cancelHideTimer();
        refreshTabZoom();
        if (!isBarVisible) {
            isBarVisible = true;
            rootEl.classList.add('bbb-visible');
            requestAnimationFrame(updateOverflowLayout);
        }
    }

    function hideBarNow() {
        cancelDwellTimer();
        cancelHideTimer();
        isPinnedOpen = false;
        closeContextMenu();
        closeDropdowns(0);
        if (isBarVisible) {
            isBarVisible = false;
            rootEl.classList.remove('bbb-visible');
        }
    }

    function scheduleHideBar() {
        if (isAlwaysVisiblePreview() || isPinnedOpen || isDraggingBookmark || activeDialog || activeContextMenu) return;
        cancelHideTimer();
        hideTimer = setTimeout(() => {
            hideTimer = null;
            if (isAlwaysVisiblePreview() || isPinnedOpen || isDraggingBookmark || activeDialog || activeContextMenu) return;
            hideBarNow();
        }, settings.hideDelay);
    }

    function isPointOverBarUI(clientX, clientY) {
        if (clientY <= getActiveTriggerHeight()) return true;

        const barRect = barEl.getBoundingClientRect();
        if (
            clientX >= barRect.left - 8 &&
            clientX <= barRect.right + 8 &&
            clientY >= 0 &&
            clientY <= barRect.bottom + 8
        ) {
            return true;
        }

        for (let i = 0; i < openMenus.length; i++) {
            const r = openMenus[i].menuEl.getBoundingClientRect();
            if (clientX >= r.left - 8 && clientX <= r.right + 8 && clientY >= r.top - 8 && clientY <= r.bottom + 8) {
                return true;
            }
        }

        if (activeContextMenu) {
            const r = activeContextMenu.getBoundingClientRect();
            if (clientX >= r.left - 8 && clientX <= r.right + 8 && clientY >= r.top - 8 && clientY <= r.bottom + 8) {
                return true;
            }
        }

        if (activeContextSubmenu) {
            const r = activeContextSubmenu.getBoundingClientRect();
            if (clientX >= r.left - 8 && clientX <= r.right + 8 && clientY >= r.top - 8 && clientY <= r.bottom + 8) {
                return true;
            }
        }

        return false;
    }

    // ── Settings -> CSS Classes ──────────────────────────────────────────────
    function syncBarSettingsClasses() {
        const allowed = isBarAllowed();
        rootEl.classList.toggle('no-chrome-bookmarks-bar', !allowed);
        if (!allowed) {
            hideBarNow();
        }

        rootEl.classList.toggle('hide-chrome-bookmarks-bar-text', !!settings.hideText);

        const isLeftAligned = !settings.centerBar && settings.shape === 'bar';
        rootEl.classList.toggle('left-align-chrome-bookmarks-bar', isLeftAligned);

        window.BBBSettings.VALID_SHAPES.forEach(s => {
            rootEl.classList.toggle(`bookmarks-bar-shape-${s}`, s === settings.shape);
        });
        window.BBBSettings.VALID_THEMES.forEach(t => {
            rootEl.classList.toggle(`bookmarks-bar-theme-${t}`, t === settings.theme);
        });
        window.BBBSettings.VALID_MATERIALS.forEach(m => {
            rootEl.classList.toggle(`bookmarks-bar-material-${m}`, m === settings.material);
        });
        window.BBBSettings.VALID_BORDERS.forEach(b => {
            rootEl.classList.toggle(`bookmarks-bar-border-${b}`, b === settings.border);
        });

        hostEl.style.setProperty('--bookmarks-bar-scale', String(getEffectiveBarScale()));
        hostEl.style.setProperty('--bbb-inv-zoom', String(getInvZoom()));
        hostEl.style.setProperty('--bbb-trigger-height', `${getActiveTriggerHeight()}px`);

        if (allowed && isAlwaysVisiblePreview()) {
            showBar();
        }
    }

    // ── SVG & Favicon Helpers ────────────────────────────────────────────────
    function createFolderSvg() {
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('class', 'chromeBookmarkFolderIcon');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', 'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z');
        svg.appendChild(path);
        return svg;
    }

    function createChevronSvg() {
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('class', 'chromeBookmarkSubmenuArrow');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', 'M9 6l6 6-6 6z');
        svg.appendChild(path);
        return svg;
    }

    function createContextIconSvg(iconName) {
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('class', 'chromeBookmarkContextIcon');
        svg.setAttribute('aria-hidden', 'true');

        const paths = {
            'new-folder': 'M20 6h-8l-2-2H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2z',
            'add-page': 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm-2 8h-2v2h-2v-2H9V9h2V7h2v2h2v2z',
            'open-tab': 'M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
            'align-left': 'M3 4h18v2H3V4zm0 5h12v2H3V9zm0 5h18v2H3v-2zm0 5h12v2H3v-2z',
            'align-center': 'M3 4h18v2H3V4zm3 5h12v2H6V9zm-3 5h18v2H3v-2zm3 5h12v2H6v-2z',
            'text': 'M2.5 4v3h5v12h3V7h5V4h-13zm19 5h-9v3h3v7h3v-7h3V9z',
            'text-off': 'M3.27 5L2 6.27l6.97 6.97L6.5 19h3l1.57-3.66L16.73 21 18 19.73 3.27 5zM9.8 7l5.86 5.86L17.5 7h-7.7z',
            'settings': 'M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z',
            'bookmarks': 'M19 18l2 1V3c0-1.1-.9-2-2-2H8.99C7.89 1 7 1.9 7 3h10c1.1 0 2 .9 2 2v13zM15 5H5c-1.1 0-2 .9-2 2v16l7-3 7 3V7c0-1.1-.9-2-2-2z',
            'edit': 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
            'delete': 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
            'refresh': 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
            'hide': 'M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.8 11.8 0 0 0 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27z'
        };

        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', paths[iconName] || paths.settings);
        svg.appendChild(path);
        return svg;
    }

    function createFaviconImg(url) {
        const img = document.createElement('img');
        img.className = 'chromeBookmarkIcon';
        img.alt = '';

        const placeholder = window.BBBFavicon.getPlaceholderIconUrl();

        const clearMonochromeClasses = () => {
            img.classList.remove(
                'chromeBookmarkIconInvertDark',
                'chromeBookmarkIconInvertLight',
                'chromeBookmarkIconInvertHueDark',
                'chromeBookmarkIconInvertHueLight',
                'chromeBookmarkIconLiftDark'
            );
        };

        const applyMonochromeTone = () => {
            if (!img.complete || img.naturalWidth === 0 || (img.src && img.src.includes('globe-blue.svg'))) {
                clearMonochromeClasses();
                return;
            }
            const tone = window.BBBFavicon.detectMonochromeFaviconTone(img, url);
            img.classList.toggle('chromeBookmarkIconInvertDark', tone === 'dark');
            img.classList.toggle('chromeBookmarkIconInvertLight', tone === 'light');
            img.classList.toggle('chromeBookmarkIconInvertHueDark', tone === 'dark-color');
            img.classList.toggle('chromeBookmarkIconInvertHueLight', tone === 'light-color');
            img.classList.toggle('chromeBookmarkIconLiftDark', tone === 'dark-tile');
        };

        img.addEventListener('load', applyMonochromeTone);

        // Show placeholder immediately so there's never a broken icon or Chrome's generic grey globe
        img.src = placeholder;

        sendBg({ type: 'RESOLVE_CHROME_FAVICON', pageUrl: url }).then((res) => {
            if (res && res.ok && !res.isDefaultGlobe && res.dataUrl) {
                img.onerror = () => {
                    img.onerror = null;
                    window.BBBFavicon.loadFaviconWithFallback(img, url, 32, placeholder);
                };
                img.src = res.dataUrl;
            } else {
                clearMonochromeClasses();
                window.BBBFavicon.loadFaviconWithFallback(img, url, 32, placeholder);
            }
        });

        return img;
    }

    // ── Modal Dialogs (Prompt & Confirm) ─────────────────────────────────────
    function closeActiveDialog() {
        if (activeDialog) {
            try { activeDialog.close(); } catch (e) {}
            if (activeDialog.parentNode) activeDialog.remove();
            activeDialog = null;
        }
    }

    function showBookmarkPromptDialog({ title, fields, confirmLabel = 'Save', onConfirm }) {
        closeActiveDialog();
        cancelHideTimer();

        const dialog = document.createElement('dialog');
        dialog.className = 'nativeSystemDialog';

        const heading = document.createElement('h3');
        heading.className = 'nativeDialogTitle';
        heading.textContent = title;
        dialog.appendChild(heading);

        const inputs = [];
        fields.forEach((field) => {
            if (field.label) {
                const label = document.createElement('label');
                label.className = 'nativeDialogLabel';
                label.textContent = field.label;
                dialog.appendChild(label);
            }
            const input = document.createElement('input');
            input.type = field.type || 'text';
            input.className = 'nativeDialogInput';
            input.value = field.value || '';
            input.placeholder = field.placeholder || '';
            dialog.appendChild(input);
            inputs.push(input);
        });

        const actions = document.createElement('div');
        actions.className = 'nativeDialogActions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'nativeDialogBtn nativeDialogBtnCancel';
        cancelBtn.textContent = 'Cancel';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'nativeDialogBtn nativeDialogBtnConfirm';
        confirmBtn.textContent = confirmLabel;

        actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        dialog.appendChild(actions);

        const finish = (confirmed) => {
            if (confirmed) {
                const values = inputs.map(inp => inp.value.trim());
                const result = onConfirm(values);
                if (result === false) return;
            }
            closeActiveDialog();
        };

        cancelBtn.addEventListener('click', () => finish(false));
        confirmBtn.addEventListener('click', () => finish(true));
        dialog.addEventListener('cancel', (e) => {
            e.preventDefault();
            finish(false);
        });
        dialog.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                finish(true);
            }
            e.stopPropagation();
        });

        rootEl.appendChild(dialog);
        activeDialog = dialog;
        dialog.showModal();
        if (inputs[0]) {
            inputs[0].focus();
            inputs[0].select();
        }
    }

    function showConfirmDialog({ title, body, confirmLabel = 'Delete', danger = true, onConfirm }) {
        closeActiveDialog();
        cancelHideTimer();

        const dialog = document.createElement('dialog');
        dialog.className = 'nativeSystemDialog';

        const heading = document.createElement('h3');
        heading.className = 'nativeDialogTitle';
        heading.textContent = title;
        dialog.appendChild(heading);

        const bodyEl = document.createElement('p');
        bodyEl.className = 'nativeDialogBody';
        bodyEl.textContent = body;
        dialog.appendChild(bodyEl);

        const actions = document.createElement('div');
        actions.className = 'nativeDialogActions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'nativeDialogBtn nativeDialogBtnCancel';
        cancelBtn.textContent = 'Cancel';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = `nativeDialogBtn ${danger ? 'nativeDialogBtnDanger' : 'nativeDialogBtnConfirm'}`;
        confirmBtn.textContent = confirmLabel;

        actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        dialog.appendChild(actions);

        cancelBtn.addEventListener('click', () => closeActiveDialog());
        confirmBtn.addEventListener('click', () => {
            closeActiveDialog();
            onConfirm();
        });
        dialog.addEventListener('cancel', (e) => {
            e.preventDefault();
            closeActiveDialog();
        });

        rootEl.appendChild(dialog);
        activeDialog = dialog;
        dialog.showModal();
        confirmBtn.focus();
    }

    // ── Context Menus ────────────────────────────────────────────────────────
    function closeContextSubmenu() {
        if (activeContextSubmenu) {
            activeContextSubmenu.remove();
            activeContextSubmenu = null;
        }
        if (activeContextMenu) {
            activeContextMenu.querySelectorAll('.chromeBookmarkDropdownItem.active').forEach(el => el.classList.remove('active'));
        }
    }

    function closeContextMenu() {
        closeContextSubmenu();
        if (activeContextMenu) {
            activeContextMenu.remove();
            activeContextMenu = null;
        }
    }

    function openContextSubmenu(anchorBtn, subItems) {
        closeContextSubmenu();
        cancelHideTimer();

        const submenu = document.createElement('div');
        submenu.className = 'chromeBookmarkDropdown chromeBookmarkContextMenu';
        submenu.setAttribute('role', 'menu');

        subItems.forEach((item) => {
            if (item.separator) {
                const sep = document.createElement('div');
                sep.className = 'chromeBookmarkContextSeparator';
                submenu.appendChild(sep);
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'chromeBookmarkDropdownItem' + (item.danger ? ' chromeBookmarkContextDanger' : '');
            btn.setAttribute('role', 'menuitem');

            if (item.icon) {
                btn.appendChild(createContextIconSvg(item.icon));
            }
            const label = document.createElement('span');
            label.className = 'chromeBookmarkDropdownTitle';
            label.textContent = item.label;
            btn.appendChild(label);

            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                closeContextMenu();
                item.onClick();
            });
            submenu.appendChild(btn);
        });

        submenu.addEventListener('mouseenter', cancelHideTimer);
        submenu.addEventListener('contextmenu', (e) => e.preventDefault());

        rootEl.appendChild(submenu);
        activeContextSubmenu = submenu;
        anchorBtn.classList.add('active');

        const anchorRect = anchorBtn.getBoundingClientRect();
        const subRect = submenu.getBoundingClientRect();
        const pad = 8;
        let left = anchorRect.right + 4;
        let top = anchorRect.top - 6;
        if (left + subRect.width > window.innerWidth - pad) {
            left = Math.max(pad, anchorRect.left - subRect.width - 4);
        }
        if (top + subRect.height > window.innerHeight - pad) {
            top = Math.max(pad, window.innerHeight - subRect.height - pad);
        }
        submenu.style.left = `${left}px`;
        submenu.style.top = `${top}px`;
    }

    function openContextMenu(clientX, clientY, items) {
        closeContextMenu();
        cancelHideTimer();

        const menu = document.createElement('div');
        menu.className = 'chromeBookmarkDropdown chromeBookmarkContextMenu';
        menu.setAttribute('role', 'menu');

        items.forEach((item) => {
            if (item.separator) {
                const sep = document.createElement('div');
                sep.className = 'chromeBookmarkContextSeparator';
                menu.appendChild(sep);
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'chromeBookmarkDropdownItem' + (item.danger ? ' chromeBookmarkContextDanger' : '');
            btn.setAttribute('role', 'menuitem');

            if (item.icon) {
                btn.appendChild(createContextIconSvg(item.icon));
            }
            const label = document.createElement('span');
            label.className = 'chromeBookmarkDropdownTitle';
            label.textContent = item.label;
            btn.appendChild(label);

            if (Array.isArray(item.submenu)) {
                btn.setAttribute('aria-haspopup', 'true');
                btn.appendChild(createChevronSvg());
                btn.addEventListener('mouseenter', () => openContextSubmenu(btn, item.submenu));
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openContextSubmenu(btn, item.submenu);
                });
            } else {
                btn.addEventListener('mouseenter', closeContextSubmenu);
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeContextMenu();
                    item.onClick();
                });
            }
            menu.appendChild(btn);
        });

        menu.addEventListener('mouseenter', cancelHideTimer);
        menu.addEventListener('contextmenu', (e) => e.preventDefault());

        rootEl.appendChild(menu);
        activeContextMenu = menu;

        const rect = menu.getBoundingClientRect();
        const pad = 8;
        let left = clientX;
        let top = clientY;
        if (left + rect.width > window.innerWidth - pad) {
            left = Math.max(pad, window.innerWidth - rect.width - pad);
        }
        if (top + rect.height > window.innerHeight - pad) {
            top = Math.max(pad, window.innerHeight - rect.height - pad);
        }
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
    }

    function buildBarMenuItems() {
        const isBarShape = settings.shape === 'bar';
        const items = [];

        if (!isExtensionPage) {
            items.push({
                label: 'Bookmark this page',
                icon: 'add-page',
                onClick: () => {
                    showBookmarkPromptDialog({
                        title: 'Bookmark this page',
                        fields: [
                            { label: 'Name', value: document.title || currentHostname, placeholder: 'Bookmark name' },
                            { label: 'URL', type: 'url', value: window.location.href, placeholder: 'https://...' }
                        ],
                        confirmLabel: 'Add',
                        onConfirm: ([title, rawUrl]) => {
                            if (!rawUrl) return false;
                            let finalUrl = rawUrl;
                            if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(finalUrl)) finalUrl = 'https://' + finalUrl;
                            try { new URL(finalUrl); } catch (err) { return false; }
                            sendBg({ type: 'CREATE_BOOKMARK', parentId: bookmarksBarId, title, url: finalUrl }).then(scheduleBookmarksReload);
                        }
                    });
                }
            });
        }

        items.push(
            {
                label: 'New folder',
                icon: 'new-folder',
                onClick: () => {
                    showBookmarkPromptDialog({
                        title: 'New folder',
                        fields: [{ label: 'Name', value: 'New folder', placeholder: 'Folder name' }],
                        confirmLabel: 'Create',
                        onConfirm: ([name]) => {
                            if (!name) return false;
                            sendBg({ type: 'CREATE_BOOKMARK', parentId: bookmarksBarId, title: name }).then(scheduleBookmarksReload);
                        }
                    });
                }
            },
            { separator: true }
        );

        if (isBarShape) {
            items.push({
                label: settings.centerBar ? 'Justify left' : 'Center justify',
                icon: settings.centerBar ? 'align-left' : 'align-center',
                onClick: () => {
                    window.BBBSettings.saveSettings({ centerBar: !settings.centerBar });
                }
            });
        }

        items.push(
            {
                label: settings.hideText ? 'Show bookmark names' : 'Hide bookmark names',
                icon: settings.hideText ? 'text' : 'text-off',
                onClick: () => {
                    window.BBBSettings.saveSettings({ hideText: !settings.hideText });
                }
            },
            {
                label: 'Bookmarks Bar Settings',
                icon: 'settings',
                onClick: () => sendBg({ type: 'OPEN_OPTIONS_PAGE' })
            },
            {
                label: 'Bookmarks manager',
                icon: 'bookmarks',
                onClick: () => sendBg({ type: 'OPEN_TAB', url: 'chrome://bookmarks/' })
            },
            {
                label: 'Reload extension',
                icon: 'refresh',
                onClick: () => {
                    sendBg({ type: 'RELOAD_EXTENSION' });
                    setTimeout(() => window.location.reload(), 200);
                }
            }
        );

        if (!isExtensionPage && currentHostname) {
            items.push(
                { separator: true },
                {
                    label: `Disable on ${currentHostname}`,
                    icon: 'hide',
                    danger: true,
                    onClick: () => {
                        window.BBBSettings.toggleSiteDisabled(currentHostname);
                    }
                }
            );
        }

        return items;
    }

    function openEmptyBarContextMenu(e) {
        openContextMenu(e.clientX, e.clientY, buildBarMenuItems());
    }

    function openNodeContextMenu(e, node, isRootLevel = false) {
        const isFolder = !node.url;
        const barSubmenuItem = {
            label: 'Bookmarks bar',
            icon: 'settings',
            submenu: buildBarMenuItems()
        };

        if (isFolder) {
            const folderItems = [];
            if (!isExtensionPage) {
                folderItems.push({
                    label: 'Bookmark this page here',
                    icon: 'add-page',
                    onClick: () => {
                        showBookmarkPromptDialog({
                            title: `Add to "${node.title || 'Folder'}"`,
                            fields: [
                                { label: 'Name', value: document.title || currentHostname, placeholder: 'Bookmark name' },
                                { label: 'URL', type: 'url', value: window.location.href, placeholder: 'https://...' }
                            ],
                            confirmLabel: 'Add',
                            onConfirm: ([title, rawUrl]) => {
                                if (!rawUrl) return false;
                                let finalUrl = rawUrl;
                                if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(finalUrl)) finalUrl = 'https://' + finalUrl;
                                try { new URL(finalUrl); } catch (err) { return false; }
                                sendBg({ type: 'CREATE_BOOKMARK', parentId: node.id, title, url: finalUrl }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                });
            }
            folderItems.push(
                {
                    label: 'New subfolder',
                    icon: 'new-folder',
                    onClick: () => {
                        showBookmarkPromptDialog({
                            title: 'New folder',
                            fields: [{ label: 'Name', value: 'New folder', placeholder: 'Folder name' }],
                            confirmLabel: 'Create',
                            onConfirm: ([name]) => {
                                if (!name) return false;
                                sendBg({ type: 'CREATE_BOOKMARK', parentId: node.id, title: name }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                },
                { separator: true },
                {
                    label: 'Rename',
                    icon: 'edit',
                    onClick: () => {
                        showBookmarkPromptDialog({
                            title: 'Rename folder',
                            fields: [{ label: 'Name', value: node.title || '', placeholder: 'Folder name' }],
                            onConfirm: ([newTitle]) => {
                                if (!newTitle) return false;
                                sendBg({ type: 'UPDATE_BOOKMARK', id: node.id, title: newTitle }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                },
                {
                    label: 'Delete',
                    icon: 'delete',
                    danger: true,
                    onClick: () => {
                        showConfirmDialog({
                            title: 'Delete folder?',
                            body: `Delete "${node.title || 'Folder'}" and all bookmarks inside it?`,
                            onConfirm: () => {
                                sendBg({ type: 'REMOVE_TREE', id: node.id }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                }
            );
            if (isRootLevel) {
                folderItems.push({ separator: true }, barSubmenuItem);
            }
            openContextMenu(e.clientX, e.clientY, folderItems);
        } else {
            const bookmarkItems = [
                {
                    label: 'Open in new tab',
                    icon: 'open-tab',
                    onClick: () => {
                        sendBg({ type: 'OPEN_TAB', url: node.url, active: true });
                        hideBarNow();
                    }
                },
                {
                    label: 'Edit',
                    icon: 'edit',
                    onClick: () => {
                        showBookmarkPromptDialog({
                            title: 'Edit bookmark',
                            fields: [
                                { label: 'Name', value: node.title || '', placeholder: 'Bookmark name' },
                                { label: 'URL', type: 'url', value: node.url || '', placeholder: 'https://...' }
                            ],
                            onConfirm: ([newTitle, rawUrl]) => {
                                if (!rawUrl) return false;
                                let finalUrl = rawUrl;
                                if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(finalUrl)) finalUrl = 'https://' + finalUrl;
                                try { new URL(finalUrl); } catch (err) { return false; }
                                sendBg({ type: 'UPDATE_BOOKMARK', id: node.id, title: newTitle, url: finalUrl }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                },
                { separator: true },
                {
                    label: 'Delete',
                    icon: 'delete',
                    danger: true,
                    onClick: () => {
                        showConfirmDialog({
                            title: 'Delete bookmark?',
                            body: `Remove "${node.title || node.url}" from your bookmarks?`,
                            onConfirm: () => {
                                sendBg({ type: 'REMOVE_BOOKMARK', id: node.id }).then(scheduleBookmarksReload);
                            }
                        });
                    }
                }
            ];
            if (isRootLevel) {
                bookmarkItems.push({ separator: true }, barSubmenuItem);
            }
            openContextMenu(e.clientX, e.clientY, bookmarkItems);
        }
    }

    // ── Dropdowns ────────────────────────────────────────────────────────────
    function closeDropdowns(fromLevel = 0) {
        for (let i = openMenus.length - 1; i >= fromLevel; i--) {
            const entry = openMenus[i];
            if (entry.menuEl && entry.menuEl.parentNode) {
                entry.menuEl.remove();
            }
            if (entry.triggerEl) {
                entry.triggerEl.classList.remove('active');
                entry.triggerEl.setAttribute('aria-expanded', 'false');
            }
            openMenus.pop();
        }
        if (fromLevel === 0) {
            openRootTrigger = null;
        }
    }

    function positionDropdown(menuEl, anchorRect, isSubmenu) {
        const menuRect = menuEl.getBoundingClientRect();
        const pad = 8;
        let left;
        let top;

        if (isSubmenu) {
            left = anchorRect.right + 4;
            top = anchorRect.top - 6;
            if (left + menuRect.width > window.innerWidth - pad) {
                left = Math.max(pad, anchorRect.left - menuRect.width - 4);
            }
        } else {
            left = anchorRect.left;
            top = anchorRect.bottom + 4;
            if (left + menuRect.width > window.innerWidth - pad) {
                left = Math.max(pad, window.innerWidth - menuRect.width - pad);
            }
        }

        if (top + menuRect.height > window.innerHeight - pad) {
            top = Math.max(pad, window.innerHeight - menuRect.height - pad);
        }

        menuEl.style.left = `${left}px`;
        menuEl.style.top = `${top}px`;
    }

    function isDescendantOrSelf(targetId, draggedNode) {
        if (!draggedNode || !targetId) return false;
        if (draggedNode.id === targetId) return true;
        if (!Array.isArray(draggedNode.children)) return false;
        return draggedNode.children.some(child => isDescendantOrSelf(targetId, child));
    }

    // ── Pointer-based Drag & Drop Reordering ─────────────────────────────────
    function attachBookmarkDragSupport(el, node) {
        el.addEventListener('mousedown', (downEvent) => {
            if (downEvent.button !== 0) return;

            const startX = downEvent.clientX;
            const startY = downEvent.clientY;
            let dragStarted = false;
            let floatingEl = null;
            let placeholderEl = null;
            let dropAction = null;
            let highlightedFolderEl = null;
            let hoverOpenTimer = null;
            let originParent = null;
            let originNextSibling = null;
            let grabOffsetX = 0;
            let grabOffsetY = 0;

            function clearHighlight() {
                if (highlightedFolderEl) {
                    highlightedFolderEl.classList.remove('chromeBookmarkDropTarget');
                    highlightedFolderEl = null;
                }
            }

            function cancelHoverOpen() {
                if (hoverOpenTimer) {
                    clearTimeout(hoverOpenTimer);
                    hoverOpenTimer = null;
                }
            }

            function isPointInRect(x, y, r, pad = 0) {
                return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
            }

            function onMouseMove(moveEvent) {
                const mx = moveEvent.clientX;
                const my = moveEvent.clientY;

                if (!dragStarted) {
                    if (Math.hypot(mx - startX, my - startY) < 6) return;
                    dragStarted = true;
                    isDraggingBookmark = true;
                    cancelHideTimer();
                    rootEl.classList.add('is-bookmark-dragging');

                    const rect = el.getBoundingClientRect();
                    grabOffsetX = startX - rect.left;
                    grabOffsetY = startY - rect.top;

                    originParent = el.parentNode;
                    originNextSibling = el.nextSibling;

                    const isHorizontal = originParent === trackEl;
                    placeholderEl = document.createElement('div');
                    placeholderEl.className = (isHorizontal ? 'chromeBookmarkItem' : 'chromeBookmarkDropdownItem') + ' drag-placeholder';
                    placeholderEl.style.width = isHorizontal ? `${rect.width}px` : '100%';
                    placeholderEl.style.height = `${rect.height}px`;

                    floatingEl = el.cloneNode(true);
                    floatingEl.classList.add('chromeBookmarkFloatingItem');
                    floatingEl.style.position = 'fixed';
                    floatingEl.style.margin = '0';
                    floatingEl.style.zIndex = '2147483647';
                    floatingEl.style.pointerEvents = 'none';
                    floatingEl.style.width = `${rect.width}px`;
                    floatingEl.style.height = `${rect.height}px`;

                    el.style.display = 'none';
                    originParent.insertBefore(placeholderEl, originNextSibling);
                    rootEl.appendChild(floatingEl);
                }

                floatingEl.style.left = `${mx - grabOffsetX}px`;
                floatingEl.style.top = `${my - grabOffsetY}px`;

                clearHighlight();
                dropAction = null;

                // 1. Check open dropdown menus (topmost first)
                for (let level = openMenus.length - 1; level >= 0; level--) {
                    const menuEntry = openMenus[level];
                    const menuEl = menuEntry.menuEl;
                    const menuRect = menuEl.getBoundingClientRect();
                    if (!isPointInRect(mx, my, menuRect, 12)) continue;

                    const items = [...menuEl.querySelectorAll('.chromeBookmarkDropdownItem')].filter(item => item !== el && item !== placeholderEl);
                    let hoveredFolder = null;
                    for (const item of items) {
                        const r = item.getBoundingClientRect();
                        if (item._bookmarkNode && !item._bookmarkNode.url && !isDescendantOrSelf(item._bookmarkNode.id, node)) {
                            const midTop = r.top + r.height * 0.2;
                            const midBot = r.bottom - r.height * 0.2;
                            if (my >= midTop && my <= midBot) {
                                hoveredFolder = item;
                                break;
                            }
                        }
                    }

                    if (hoveredFolder) {
                        if (placeholderEl.parentNode) placeholderEl.remove();
                        hoveredFolder.classList.add('chromeBookmarkDropTarget');
                        highlightedFolderEl = hoveredFolder;
                        dropAction = { type: 'into-folder', parentId: hoveredFolder._bookmarkNode.id };
                        if (!hoverOpenTimer) {
                            hoverOpenTimer = setTimeout(() => {
                                hoverOpenTimer = null;
                                if (isDraggingBookmark && highlightedFolderEl === hoveredFolder) {
                                    openDropdown(hoveredFolder._bookmarkNode.children || [], hoveredFolder, level + 1, hoveredFolder._bookmarkNode.id);
                                }
                            }, 420);
                        }
                        return;
                    }

                    cancelHoverOpen();
                    let insertBeforeEl = null;
                    let targetIndex = items.length;
                    for (let i = 0; i < items.length; i++) {
                        const r = items[i].getBoundingClientRect();
                        if (my < r.top + r.height / 2) {
                            insertBeforeEl = items[i];
                            targetIndex = i;
                            break;
                        }
                    }

                    placeholderEl.className = 'chromeBookmarkDropdownItem drag-placeholder';
                    placeholderEl.style.width = '100%';
                    placeholderEl.style.height = '28px';
                    menuEl.insertBefore(placeholderEl, insertBeforeEl);
                    dropAction = { type: 'reorder', parentId: menuEntry.folderId || bookmarksBarId, index: targetIndex };
                    return;
                }

                // 2. Check root bookmarks bar
                const barRect = barEl.getBoundingClientRect();
                if (isPointInRect(mx, my, barRect, 20)) {
                    const items = [...trackEl.children].filter(item =>
                        item !== el &&
                        item !== placeholderEl &&
                        !item.classList.contains('chromeBookmarkOverflowed')
                    );

                    let hoveredFolder = null;
                    for (const item of items) {
                        const r = item.getBoundingClientRect();
                        if (item._bookmarkNode && !item._bookmarkNode.url && !isDescendantOrSelf(item._bookmarkNode.id, node)) {
                            const inset = Math.min(8, r.width * 0.22);
                            if (mx >= r.left + inset && mx <= r.right - inset) {
                                hoveredFolder = item;
                                break;
                            }
                        }
                    }

                    if (hoveredFolder) {
                        if (placeholderEl.parentNode) placeholderEl.remove();
                        hoveredFolder.classList.add('chromeBookmarkDropTarget');
                        highlightedFolderEl = hoveredFolder;
                        dropAction = { type: 'into-folder', parentId: hoveredFolder._bookmarkNode.id };
                        if (!hoverOpenTimer) {
                            hoverOpenTimer = setTimeout(() => {
                                hoverOpenTimer = null;
                                if (isDraggingBookmark && highlightedFolderEl === hoveredFolder) {
                                    openDropdown(hoveredFolder._bookmarkNode.children || [], hoveredFolder, 0, hoveredFolder._bookmarkNode.id);
                                }
                            }, 420);
                        }
                        return;
                    }

                    cancelHoverOpen();
                    let insertBeforeEl = null;
                    let targetIndex = items.length;
                    for (let i = 0; i < items.length; i++) {
                        const r = items[i].getBoundingClientRect();
                        if (mx < r.left + r.width / 2) {
                            insertBeforeEl = items[i];
                            targetIndex = i;
                            break;
                        }
                    }

                    placeholderEl.className = 'chromeBookmarkItem drag-placeholder';
                    placeholderEl.style.width = `${floatingEl.getBoundingClientRect().width}px`;
                    placeholderEl.style.height = '26px';
                    trackEl.insertBefore(placeholderEl, insertBeforeEl);
                    dropAction = { type: 'reorder', parentId: bookmarksBarId, index: targetIndex };
                    return;
                }

                cancelHoverOpen();
            }

            function onMouseUp() {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);

                if (!dragStarted) return;

                cancelHoverOpen();
                clearHighlight();
                if (floatingEl && floatingEl.parentNode) floatingEl.remove();
                if (placeholderEl && placeholderEl.parentNode) placeholderEl.remove();
                el.style.display = '';
                rootEl.classList.remove('is-bookmark-dragging');
                isDraggingBookmark = false;

                el._justDragged = true;
                setTimeout(() => { el._justDragged = false; }, 120);

                if (dropAction && dropAction.parentId) {
                    const msg = { type: 'MOVE_BOOKMARK', id: node.id, parentId: dropAction.parentId };
                    if (dropAction.type === 'reorder' && typeof dropAction.index === 'number') {
                        const sameParent = node.parentId === dropAction.parentId;
                        let idx = dropAction.index;
                        if (sameParent && typeof node.index === 'number') {
                            if (idx === node.index) return;
                            if (idx > node.index) idx += 1;
                        }
                        msg.index = idx;
                    }
                    sendBg(msg).then(scheduleBookmarksReload);
                }
            }

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        });
    }

    // ── Render Dropdowns & Root Items ────────────────────────────────────────
    function configureLinkBehavior(link, node) {
        link.href = node.url;
        link.title = node.title ? `${node.title}\n${node.url}` : node.url;
        if (settings.openInNewTab) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        link.addEventListener('click', (e) => {
            if (link._justDragged) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (settings.openInNewTab) {
                hideBarNow();
            }
        });
    }

    function openDropdown(nodes, triggerElBtn, level, folderId = null) {
        closeContextMenu();
        closeDropdowns(level);
        cancelHideTimer();

        const menuEl = document.createElement('div');
        menuEl.className = 'chromeBookmarkDropdown';
        menuEl.setAttribute('role', 'menu');
        menuEl.dataset.folderId = folderId || '';

        if (!nodes || nodes.length === 0) {
            const emptyEl = document.createElement('div');
            emptyEl.className = 'chromeBookmarkDropdownEmpty';
            emptyEl.textContent = '(Empty)';
            menuEl.appendChild(emptyEl);
        } else {
            nodes.forEach((node) => {
                if (node.url) {
                    const link = document.createElement('a');
                    link.className = 'chromeBookmarkDropdownItem';
                    link.setAttribute('role', 'menuitem');
                    link._bookmarkNode = node;
                    configureLinkBehavior(link, node);

                    link.appendChild(createFaviconImg(node.url));
                    const titleSpan = document.createElement('span');
                    titleSpan.className = 'chromeBookmarkDropdownTitle';
                    titleSpan.textContent = node.title || node.url;
                    link.appendChild(titleSpan);

                    link.addEventListener('mouseenter', () => {
                        if (!isDraggingBookmark) closeDropdowns(level + 1);
                    });
                    link.addEventListener('contextmenu', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openNodeContextMenu(e, node);
                    });
                    attachBookmarkDragSupport(link, node);
                    menuEl.appendChild(link);
                } else {
                    const folderBtn = document.createElement('button');
                    folderBtn.type = 'button';
                    folderBtn.className = 'chromeBookmarkDropdownItem chromeBookmarkDropdownFolder';
                    folderBtn.title = node.title || 'Folder';
                    folderBtn.setAttribute('role', 'menuitem');
                    folderBtn.setAttribute('aria-haspopup', 'true');
                    folderBtn.setAttribute('aria-expanded', 'false');
                    folderBtn._bookmarkNode = node;

                    folderBtn.appendChild(createFolderSvg());
                    const titleSpan = document.createElement('span');
                    titleSpan.className = 'chromeBookmarkDropdownTitle';
                    titleSpan.textContent = node.title || 'Folder';
                    folderBtn.appendChild(titleSpan);
                    folderBtn.appendChild(createChevronSvg());

                    folderBtn.addEventListener('mouseenter', () => {
                        if (!isDraggingBookmark) {
                            openDropdown(node.children || [], folderBtn, level + 1, node.id);
                        }
                    });
                    folderBtn.addEventListener('click', (e) => {
                        if (folderBtn._justDragged) return;
                        e.stopPropagation();
                        openDropdown(node.children || [], folderBtn, level + 1, node.id);
                    });
                    folderBtn.addEventListener('contextmenu', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openNodeContextMenu(e, node);
                    });
                    attachBookmarkDragSupport(folderBtn, node);
                    menuEl.appendChild(folderBtn);
                }
            });
        }

        menuEl.addEventListener('mouseenter', cancelHideTimer);
        menuEl.addEventListener('mouseleave', (e) => {
            if (!isPointOverBarUI(e.clientX, e.clientY)) {
                scheduleHideBar();
            }
        });

        rootEl.appendChild(menuEl);
        triggerElBtn.classList.add('active');
        triggerElBtn.setAttribute('aria-expanded', 'true');
        openMenus.push({ menuEl, triggerEl: triggerElBtn, folderId });

        if (level === 0) {
            openRootTrigger = triggerElBtn;
        }

        positionDropdown(menuEl, triggerElBtn.getBoundingClientRect(), level > 0);
    }

    function createRootItemElement(node) {
        if (node.url) {
            const link = document.createElement('a');
            link.className = 'chromeBookmarkItem';
            link._bookmarkNode = node;
            configureLinkBehavior(link, node);

            link.appendChild(createFaviconImg(node.url));
            const titleSpan = document.createElement('span');
            titleSpan.className = 'chromeBookmarkTitle';
            titleSpan.textContent = node.title || '';
            link.appendChild(titleSpan);

            link.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openNodeContextMenu(e, node, true);
            });
            attachBookmarkDragSupport(link, node);
            return link;
        }

        const folderBtn = document.createElement('button');
        folderBtn.type = 'button';
        folderBtn.className = 'chromeBookmarkItem chromeBookmarkFolderBtn';
        folderBtn.title = node.title || 'Folder';
        folderBtn.setAttribute('aria-haspopup', 'true');
        folderBtn.setAttribute('aria-expanded', 'false');
        folderBtn._bookmarkNode = node;

        const titleSpan = document.createElement('span');
        titleSpan.className = 'chromeBookmarkTitle';
        titleSpan.textContent = node.title || 'Folder';
        folderBtn.appendChild(titleSpan);

        folderBtn.addEventListener('click', (e) => {
            if (folderBtn._justDragged) return;
            e.stopPropagation();
            if (openRootTrigger === folderBtn) {
                closeDropdowns(0);
            } else {
                openDropdown(node.children || [], folderBtn, 0, node.id);
            }
        });
        folderBtn.addEventListener('mouseenter', () => {
            if (openRootTrigger && openRootTrigger !== folderBtn && !isDraggingBookmark) {
                openDropdown(node.children || [], folderBtn, 0, node.id);
            }
        });
        folderBtn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openNodeContextMenu(e, node, true);
        });
        attachBookmarkDragSupport(folderBtn, node);
        return folderBtn;
    }

    function updateOverflowLayout() {
        closeDropdowns(0);
        const items = [...trackEl.children];
        overflowNodes = [];

        items.forEach(el => el.classList.remove('chromeBookmarkOverflowed'));
        overflowBtn.classList.add('hidden');

        if (!isBarAllowed() || items.length === 0) return;

        const barScale = getEffectiveBarScale();
        const barStyle = window.getComputedStyle(barEl);
        const padLeft = (parseFloat(barStyle.paddingLeft) || 0) * barScale;
        const padRight = (parseFloat(barStyle.paddingRight) || 0) * barScale;
        const isBarShape = settings.shape === 'bar';
        const maxBarWidth = window.innerWidth - (isBarShape ? 0 : 32 * getInvZoom());
        const totalAvailable = maxBarWidth - padLeft - padRight - 4;
        if (totalAvailable <= 0) return;

        const gap = 4 * barScale;
        let usedWidth = 0;
        let overflowStartIndex = -1;

        for (let i = 0; i < items.length; i++) {
            const itemWidth = items[i].getBoundingClientRect().width;
            const nextWidth = usedWidth + (i > 0 ? gap : 0) + itemWidth;
            if (nextWidth > totalAvailable) {
                overflowStartIndex = i;
                break;
            }
            usedWidth = nextWidth;
        }

        if (overflowStartIndex === -1) return;

        const overflowBtnWidth = 34 * barScale;
        const availableWithOverflow = Math.max(0, totalAvailable - overflowBtnWidth);
        usedWidth = 0;
        overflowStartIndex = items.length;

        for (let i = 0; i < items.length; i++) {
            const itemWidth = items[i].getBoundingClientRect().width;
            const nextWidth = usedWidth + (i > 0 ? gap : 0) + itemWidth;
            if (nextWidth > availableWithOverflow) {
                overflowStartIndex = i;
                break;
            }
            usedWidth = nextWidth;
        }

        for (let i = overflowStartIndex; i < items.length; i++) {
            items[i].classList.add('chromeBookmarkOverflowed');
            overflowNodes.push(bookmarksBarNodes[i]);
        }

        if (overflowNodes.length > 0) {
            overflowBtn.classList.remove('hidden');
        }
    }

    function renderBookmarksBar() {
        closeDropdowns(0);
        trackEl.innerHTML = '';
        bookmarksBarNodes.forEach(node => {
            trackEl.appendChild(createRootItemElement(node));
        });
        syncBarSettingsClasses();
        requestAnimationFrame(updateOverflowLayout);
    }

    function loadBookmarksBar() {
        sendBg({ type: 'GET_BOOKMARKS_BAR' }).then((res) => {
            hasLoadedBookmarks = true;
            if (res && res.ok) {
                bookmarksBarId = res.barId || '1';
                bookmarksBarNodes = Array.isArray(res.nodes) ? res.nodes : [];
            } else {
                bookmarksBarNodes = [];
            }
            renderBookmarksBar();
        });
    }

    function scheduleBookmarksReload() {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(loadBookmarksBar, 80);
    }

    // ── Event Listeners ──────────────────────────────────────────────────────
    barEl.addEventListener('mouseenter', cancelHideTimer);
    barEl.addEventListener('mouseleave', (e) => {
        if (!isPointOverBarUI(e.clientX, e.clientY)) {
            scheduleHideBar();
        }
    });

    window.addEventListener('mousemove', (e) => {
        if (!isBarAllowed()) {
            cancelDwellTimer();
            return;
        }

        const suppressed = isSuppressKeyHeld(e);
        suppressKeyHeld = suppressed;

        if (suppressed) {
            cancelDwellTimer();
            if (isBarVisible && !isAlwaysVisiblePreview() && !isDraggingBookmark && !activeDialog) {
                hideBarNow();
            }
            return;
        }

        if (!isBarVisible) {
            const triggerLimit = getActiveTriggerHeight();
            if (e.clientY >= 0 && e.clientY <= triggerLimit) {
                const delay = Number.isFinite(settings.revealDelay) ? settings.revealDelay : 250;
                if (delay <= 0) {
                    showBar();
                } else {
                    // Only reveal once the mouse stops moving (within 3px tolerance) for `delay` ms
                    if (dwellTimer && dwellAnchorX !== null && Math.hypot(e.clientX - dwellAnchorX, e.clientY - dwellAnchorY) <= 3) {
                        return;
                    }
                    cancelDwellTimer();
                    dwellAnchorX = e.clientX;
                    dwellAnchorY = e.clientY;
                    dwellTimer = setTimeout(() => {
                        dwellTimer = null;
                        if (!isBarVisible && isBarAllowed() && !isSuppressKeyHeld()) {
                            showBar();
                        }
                    }, delay);
                }
            } else {
                cancelDwellTimer();
            }
        } else if (!isAlwaysVisiblePreview() && !isDraggingBookmark && !activeDialog && !activeContextMenu && !isPinnedOpen) {
            if (isPointOverBarUI(e.clientX, e.clientY)) {
                cancelHideTimer();
            } else if (!hideTimer) {
                scheduleHideBar();
            }
        }
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
        cancelDwellTimer();
        if (isBarVisible && !isAlwaysVisiblePreview() && !isDraggingBookmark && !activeDialog && !activeContextMenu && !isPinnedOpen) {
            scheduleHideBar();
        }
    });

    window.addEventListener('blur', () => {
        suppressKeyHeld = false;
        cancelDwellTimer();
    });

    overflowBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (openRootTrigger === overflowBtn) {
            closeDropdowns(0);
        } else {
            openDropdown(overflowNodes, overflowBtn, 0, bookmarksBarId);
        }
    });
    overflowBtn.addEventListener('mouseenter', () => {
        if (openRootTrigger && openRootTrigger !== overflowBtn && !isDraggingBookmark) {
            openDropdown(overflowNodes, overflowBtn, 0, bookmarksBarId);
        }
    });

    barEl.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.chromeBookmarkItem, #chromeBookmarksOverflowBtn')) return;
        e.preventDefault();
        e.stopPropagation();
        closeDropdowns(0);
        openEmptyBarContextMenu(e);
    });

    // Click outside Shadow DOM closes menus / unpins bar / cancels pending dwell
    document.addEventListener('mousedown', (e) => {
        cancelDwellTimer();
        const path = e.composedPath ? e.composedPath() : [];
        if (path.includes(hostEl)) return;
        if (activeContextMenu) closeContextMenu();
        if (openMenus.length > 0) closeDropdowns(0);
        if (isPinnedOpen && !isAlwaysVisiblePreview()) {
            isPinnedOpen = false;
            hideBarNow();
        }
    });

    shadow.addEventListener('mousedown', (e) => {
        const insideContext = (activeContextMenu && activeContextMenu.contains(e.target)) ||
            (activeContextSubmenu && activeContextSubmenu.contains(e.target));
        if (activeContextMenu && !insideContext) {
            closeContextMenu();
        }
    });

    shadow.addEventListener('click', (e) => {
        const insideContext = (activeContextMenu && activeContextMenu.contains(e.target)) ||
            (activeContextSubmenu && activeContextSubmenu.contains(e.target));
        if (activeContextMenu && !insideContext) {
            closeContextMenu();
        }
        if (openMenus.length > 0) {
            const clickedInsideMenu = openMenus.some(entry => entry.menuEl.contains(e.target));
            const clickedTrigger = openRootTrigger && openRootTrigger.contains(e.target);
            if (!clickedInsideMenu && !clickedTrigger) {
                closeDropdowns(0);
            }
        }
    });

    document.addEventListener('keydown', (e) => {
        if (settings.suppressKey && settings.suppressKey !== 'none' && e.key === settings.suppressKey) {
            suppressKeyHeld = true;
            cancelDwellTimer();
            if (isBarVisible && !isAlwaysVisiblePreview() && !isDraggingBookmark && !activeDialog) {
                hideBarNow();
            }
        }
        if (e.key === 'Escape') {
            if (activeContextMenu) {
                closeContextMenu();
                return;
            }
            if (openMenus.length > 0) {
                closeDropdowns(0);
                return;
            }
            if (isBarVisible && !isAlwaysVisiblePreview()) {
                hideBarNow();
                return;
            }
        }
        // Alt+B toggles the hover bookmarks bar open/pinned on demand
        if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'b') {
            if (!isBarAllowed()) return;
            e.preventDefault();
            if (isBarVisible) {
                hideBarNow();
            } else {
                isPinnedOpen = true;
                showBar();
            }
        }
    });

    if (isSettingsPreview) {
        let wasAlwaysVisible = isAlwaysVisiblePreview();
        window.addEventListener('scroll', () => {
            const nowAlwaysVisible = isAlwaysVisiblePreview();
            if (nowAlwaysVisible === wasAlwaysVisible) return;
            wasAlwaysVisible = nowAlwaysVisible;
            if (nowAlwaysVisible) {
                if (isBarAllowed()) showBar();
            } else if (isBarVisible && !isPinnedOpen && !isDraggingBookmark && !activeDialog && !activeContextMenu && openMenus.length === 0) {
                hideBarNow();
            }
        }, { passive: true });
    }

    document.addEventListener('keyup', (e) => {
        if (settings.suppressKey && settings.suppressKey !== 'none' && e.key === settings.suppressKey) {
            suppressKeyHeld = false;
        }
    });

    document.addEventListener('fullscreenchange', () => {
        syncBarSettingsClasses();
    });

    window.addEventListener('resize', () => {
        refreshTabZoom();
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(updateOverflowLayout);
    });

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            refreshTabZoom();
        }
    });

    // Live updates from background service worker
    chrome.runtime.onMessage.addListener((message) => {
        if (!message) return;
        if (message.type === 'BOOKMARKS_UPDATED') {
            scheduleBookmarksReload();
        } else if (message.type === 'ZOOM_CHANGED' && Number.isFinite(message.zoomFactor) && message.zoomFactor > 0) {
            tabZoom = message.zoomFactor;
            syncBarSettingsClasses();
            requestAnimationFrame(updateOverflowLayout);
        }
    });

    // Live updates from chrome.storage.sync
    window.BBBSettings.subscribeSettings((nextSettings) => {
        const openInNewTabChanged = nextSettings.openInNewTab !== settings.openInNewTab;
        settings = nextSettings;
        if (openInNewTabChanged && hasLoadedBookmarks) {
            renderBookmarksBar();
        } else {
            syncBarSettingsClasses();
            requestAnimationFrame(updateOverflowLayout);
        }
    });

    // Initialize
    Promise.all([
        window.BBBSettings.getSettings(),
        sendBg({ type: 'GET_TAB_ZOOM' })
    ]).then(([loaded, zoomRes]) => {
        settings = loaded;
        if (zoomRes && zoomRes.ok && Number.isFinite(zoomRes.zoomFactor) && zoomRes.zoomFactor > 0) {
            tabZoom = zoomRes.zoomFactor;
        }
        syncBarSettingsClasses();
        loadBookmarksBar();
    });
})();
