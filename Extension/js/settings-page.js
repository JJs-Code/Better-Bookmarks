// Full Settings Page & Live Preview Controller for Better Bookmarks Bar
(function() {
    'use strict';

    const previewStage = document.getElementById('bookmarksBarPreviewStage');
    const previewTrack = document.getElementById('bookmarksBarPreviewTrack');
    const showCheckbox = document.getElementById('showChromeBookmarksBarCheckbox');
    const hideTextCheckbox = document.getElementById('hideChromeBookmarksBarTextCheckbox');
    const centerCheckbox = document.getElementById('centerChromeBookmarksBarCheckbox');
    const centerRow = document.getElementById('centerBookmarksBarToggleRow');
    const alignNotice = document.getElementById('bookmarksBarAlignNotice');

    const scaleSlider = document.getElementById('bookmarksBarScaleSlider');
    const scaleValue = document.getElementById('bookmarksBarScaleValue');
    const revealDelaySlider = document.getElementById('revealDelaySlider');
    const revealDelayValue = document.getElementById('revealDelayValue');
    const triggerSlider = document.getElementById('triggerHeightSlider');
    const triggerValue = document.getElementById('triggerHeightValue');
    const suppressKeyHint = document.getElementById('suppressKeyHint');
    const delaySlider = document.getElementById('hideDelaySlider');
    const delayValue = document.getElementById('hideDelayValue');

    const fullscreenCheckbox = document.getElementById('hideInFullscreenCheckbox');
    const newTabCheckbox = document.getElementById('openInNewTabCheckbox');

    const addSiteForm = document.getElementById('addDisabledSiteForm');
    const siteInput = document.getElementById('disabledSiteInput');
    const disabledSitesList = document.getElementById('disabledSitesList');

    const jsonField = document.getElementById('settingsJsonField');
    const copyJsonBtn = document.getElementById('copyJsonBtn');
    const importJsonBtn = document.getElementById('importJsonBtn');
    const resetDefaultsBtn = document.getElementById('resetDefaultsBtn');
    const backupStatusMsg = document.getElementById('backupStatusMsg');

    let settings = Object.assign({}, window.BBBSettings.DEFAULT_SETTINGS);

    function showStatus(msg, isError = false) {
        backupStatusMsg.textContent = msg;
        backupStatusMsg.classList.remove('hidden');
        backupStatusMsg.classList.toggle('is-error', isError);
        clearTimeout(showStatus._timer);
        showStatus._timer = setTimeout(() => backupStatusMsg.classList.add('hidden'), 3000);
    }

    function updateOptionGroup(groupId, activeVal) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.optionBtn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.value === activeVal);
        });
    }

    function bindOptionGroup(groupId, settingKey) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.optionBtn').forEach((btn) => {
            btn.addEventListener('click', () => {
                window.BBBSettings.saveSettings({ [settingKey]: btn.dataset.value });
            });
        });
    }

    function syncUI() {
        const isBarShape = settings.shape === 'bar';

        showCheckbox.checked = !!settings.enabled;
        hideTextCheckbox.checked = !!settings.hideText;
        centerCheckbox.checked = isBarShape ? !!settings.centerBar : true;

        centerRow.classList.toggle('is-disabled', settings.enabled && !isBarShape);
        if (isBarShape || !settings.enabled) {
            alignNotice.classList.add('hidden');
            alignNotice.textContent = '';
        }

        document.querySelectorAll('.bookmarksBarSubControl').forEach((el) => {
            if (el === centerRow) {
                el.style.opacity = !settings.enabled ? '0.45' : '';
                el.style.pointerEvents = settings.enabled ? 'auto' : 'none';
            } else {
                el.style.opacity = settings.enabled ? '1' : '0.45';
                el.style.pointerEvents = settings.enabled ? 'auto' : 'none';
            }
        });

        const pct = Math.round((settings.scale || 1) * 100);
        scaleSlider.value = String(pct);
        scaleValue.textContent = `Current: ${pct}%`;

        revealDelaySlider.value = String(settings.revealDelay);
        revealDelayValue.textContent = settings.revealDelay === 0 ? 'Instant (0 ms)' : `${settings.revealDelay} ms`;

        const halfBarPx = Math.max(4, Math.round(((settings.shape === 'island' ? 38 : 36) * (settings.scale || 1)) / 2));
        const isCustomTrigger = settings.triggerMode === 'custom';
        triggerSlider.classList.toggle('hidden', !isCustomTrigger);
        triggerSlider.value = String(settings.triggerHeight);
        triggerValue.textContent = isCustomTrigger
            ? `${settings.triggerHeight} px`
            : `${halfBarPx} px (half of bar)`;

        const suppressLabels = { Shift: 'Shift', Control: 'Ctrl', Alt: 'Alt', none: '' };
        suppressKeyHint.textContent = settings.suppressKey === 'none'
            ? 'Disabled'
            : `Hold ${suppressLabels[settings.suppressKey]} while hovering top edge`;

        delaySlider.value = String(settings.hideDelay);
        delayValue.textContent = `${settings.hideDelay} ms`;

        fullscreenCheckbox.checked = !!settings.hideInFullscreen;
        newTabCheckbox.checked = !!settings.openInNewTab;

        updateOptionGroup('bookmarksBarShapeGroup', settings.shape);
        updateOptionGroup('bookmarksBarThemeGroup', settings.theme);
        updateOptionGroup('bookmarksBarStyleGroup', settings.material);
        updateOptionGroup('bookmarksBarBorderGroup', settings.border);
        updateOptionGroup('triggerModeGroup', settings.triggerMode);
        updateOptionGroup('suppressKeyGroup', settings.suppressKey);

        // Preview classes
        previewStage.style.setProperty('--bookmarks-bar-scale', String(settings.scale));
        previewStage.classList.toggle('no-chrome-bookmarks-bar', !settings.enabled);
        previewStage.classList.toggle('left-align-chrome-bookmarks-bar', !settings.centerBar && isBarShape);
        previewStage.classList.toggle('hide-chrome-bookmarks-bar-text', !!settings.hideText);

        window.BBBSettings.VALID_SHAPES.forEach(s => previewStage.classList.toggle(`bookmarks-bar-shape-${s}`, s === settings.shape));
        window.BBBSettings.VALID_THEMES.forEach(t => previewStage.classList.toggle(`bookmarks-bar-theme-${t}`, t === settings.theme));
        window.BBBSettings.VALID_MATERIALS.forEach(m => previewStage.classList.toggle(`bookmarks-bar-material-${m}`, m === settings.material));
        window.BBBSettings.VALID_BORDERS.forEach(b => previewStage.classList.toggle(`bookmarks-bar-border-${b}`, b === settings.border));

        renderDisabledSites();
        jsonField.value = JSON.stringify(settings, null, 2);
    }

    function renderDisabledSites() {
        disabledSitesList.innerHTML = '';
        if (!settings.disabledSites || settings.disabledSites.length === 0) {
            const empty = document.createElement('span');
            empty.className = 'emptySitesText';
            empty.textContent = 'No disabled sites — enabled on all websites.';
            disabledSitesList.appendChild(empty);
            return;
        }

        settings.disabledSites.forEach((host) => {
            const chip = document.createElement('span');
            chip.className = 'siteChip';
            const text = document.createElement('span');
            text.textContent = host;
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'siteChipRemove';
            removeBtn.title = `Re-enable on ${host}`;
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', () => {
                window.BBBSettings.toggleSiteDisabled(host);
            });
            chip.appendChild(text);
            chip.appendChild(removeBtn);
            disabledSitesList.appendChild(chip);
        });
    }

    function renderPreviewItems(nodes) {
        previewTrack.innerHTML = '';
        const hasReal = Array.isArray(nodes) && nodes.length > 0;
        let list;

        if (!hasReal) {
            list = [
                { title: 'Folder', children: [] },
                { title: 'Work', children: [] },
                { title: 'Google', url: 'https://www.google.com' },
                { title: 'YouTube', url: 'https://www.youtube.com' },
                { title: 'GitHub', url: 'https://github.com' }
            ];
        } else {
            const folders = nodes.filter(n => !n.url);
            const links = nodes.filter(n => Boolean(n.url));
            if (folders.length === 0) {
                list = [{ title: 'Folder', children: [] }, ...links.slice(0, 4)];
            } else if (links.length === 0) {
                list = folders.slice(0, 4);
            } else {
                const pairCount = Math.min(3, Math.max(1, Math.min(folders.length, links.length)));
                list = [...folders.slice(0, pairCount), ...links.slice(0, Math.min(links.length, 4))];
            }
        }

        const placeholder = window.BBBFavicon.getPlaceholderIconUrl();

        list.forEach((node) => {
            if (node.url) {
                const a = document.createElement('a');
                a.className = 'chromeBookmarkItem';
                a.href = '#';
                a.addEventListener('click', (e) => e.preventDefault());

                const img = document.createElement('img');
                img.className = 'chromeBookmarkFavicon';
                img.alt = '';
                const clearTone = () => {
                    img.classList.remove(
                        'chromeBookmarkIconInvertDark',
                        'chromeBookmarkIconInvertLight',
                        'chromeBookmarkIconInvertHueDark',
                        'chromeBookmarkIconInvertHueLight',
                        'chromeBookmarkIconLiftDark'
                    );
                };
                img.addEventListener('load', () => {
                    if (!img.complete || img.naturalWidth === 0 || (img.src && img.src.includes('globe-blue.svg'))) {
                        clearTone();
                        return;
                    }
                    const tone = window.BBBFavicon.detectMonochromeFaviconTone(img, node.url);
                    img.classList.toggle('chromeBookmarkIconInvertDark', tone === 'dark');
                    img.classList.toggle('chromeBookmarkIconInvertLight', tone === 'light');
                    img.classList.toggle('chromeBookmarkIconInvertHueDark', tone === 'dark-color');
                    img.classList.toggle('chromeBookmarkIconInvertHueLight', tone === 'light-color');
                    img.classList.toggle('chromeBookmarkIconLiftDark', tone === 'dark-tile');
                });
                img.src = placeholder;
                if (hasReal && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
                    chrome.runtime.sendMessage({ type: 'RESOLVE_CHROME_FAVICON', pageUrl: node.url }, (res) => {
                        if (!chrome.runtime.lastError && res && res.ok && !res.isDefaultGlobe && res.dataUrl) {
                            img.src = res.dataUrl;
                        } else {
                            clearTone();
                            window.BBBFavicon.loadFaviconWithFallback(img, node.url, 32, placeholder);
                        }
                    });
                } else {
                    window.BBBFavicon.loadFaviconWithFallback(img, node.url, 32, placeholder);
                }
                a.appendChild(img);

                if (node.title) {
                    const span = document.createElement('span');
                    span.className = 'chromeBookmarkTitle';
                    span.textContent = node.title;
                    a.appendChild(span);
                }
                previewTrack.appendChild(a);
            } else {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'chromeBookmarkItem chromeBookmarkFolderBtn';
                const span = document.createElement('span');
                span.className = 'chromeBookmarkTitle';
                span.textContent = node.title || 'Folder';
                btn.appendChild(span);
                previewTrack.appendChild(btn);
            }
        });
    }

    function loadPreviewBookmarks() {
        if (typeof chrome !== 'undefined' && chrome.bookmarks && chrome.bookmarks.getTree) {
            chrome.bookmarks.getTree((tree) => {
                if (chrome.runtime && chrome.runtime.lastError) {
                    renderPreviewItems([]);
                    return;
                }
                const rootChildren = (tree && tree[0] && tree[0].children) ? tree[0].children : [];
                const barNode =
                    rootChildren.find(n => n.folderType === 'bookmarks-bar') ||
                    rootChildren.find(n => n.id === '1') ||
                    rootChildren.find(n => /^bookmarks?\s*bar$/i.test((n.title || '').trim())) ||
                    rootChildren[0];
                renderPreviewItems((barNode && barNode.children) ? barNode.children : []);
            });
        } else {
            renderPreviewItems([]);
        }
    }

    // Preview backdrop switcher
    document.querySelectorAll('#previewBackdropGroup .backdropBtn').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#previewBackdropGroup .backdropBtn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            previewStage.classList.remove('backdrop-gradient', 'backdrop-light', 'backdrop-dark');
            previewStage.classList.add(`backdrop-${btn.dataset.backdrop}`);
        });
    });

    // Bind settings controls
    bindOptionGroup('bookmarksBarShapeGroup', 'shape');
    bindOptionGroup('bookmarksBarThemeGroup', 'theme');
    bindOptionGroup('bookmarksBarStyleGroup', 'material');
    bindOptionGroup('bookmarksBarBorderGroup', 'border');
    bindOptionGroup('triggerModeGroup', 'triggerMode');
    bindOptionGroup('suppressKeyGroup', 'suppressKey');

    showCheckbox.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ enabled: showCheckbox.checked });
    });

    hideTextCheckbox.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ hideText: hideTextCheckbox.checked });
    });

    centerCheckbox.addEventListener('change', () => {
        if (settings.shape !== 'bar') {
            centerCheckbox.checked = true;
            return;
        }
        window.BBBSettings.saveSettings({ centerBar: centerCheckbox.checked });
    });

    centerRow.addEventListener('click', (e) => {
        if (settings.shape !== 'bar' && settings.enabled) {
            e.preventDefault();
            alignNotice.textContent = 'Alignment can only be changed in Bar mode — Notch and Island are always centered.';
            alignNotice.classList.remove('hidden');
        }
    });

    scaleSlider.addEventListener('input', () => {
        const pct = parseInt(scaleSlider.value, 10) || 100;
        scaleValue.textContent = `Current: ${pct}%`;
        window.BBBSettings.saveSettings({ scale: pct / 100 });
    });

    revealDelaySlider.addEventListener('input', () => {
        const ms = parseInt(revealDelaySlider.value, 10);
        const safeMs = Number.isFinite(ms) ? ms : 250;
        revealDelayValue.textContent = safeMs === 0 ? 'Instant (0 ms)' : `${safeMs} ms`;
        window.BBBSettings.saveSettings({ revealDelay: safeMs });
    });

    triggerSlider.addEventListener('input', () => {
        const px = parseInt(triggerSlider.value, 10) || 10;
        triggerValue.textContent = `${px} px`;
        window.BBBSettings.saveSettings({ triggerHeight: px });
    });

    delaySlider.addEventListener('input', () => {
        const ms = parseInt(delaySlider.value, 10);
        const safeMs = Number.isFinite(ms) ? ms : 300;
        delayValue.textContent = `${safeMs} ms`;
        window.BBBSettings.saveSettings({ hideDelay: safeMs });
    });

    fullscreenCheckbox.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ hideInFullscreen: fullscreenCheckbox.checked });
    });

    newTabCheckbox.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ openInNewTab: newTabCheckbox.checked });
    });

    addSiteForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const host = window.BBBSettings.normalizeHostname(siteInput.value);
        if (!host) return;
        if (!settings.disabledSites.includes(host)) {
            window.BBBSettings.saveSettings({ disabledSites: [...settings.disabledSites, host] });
        }
        siteInput.value = '';
    });

    copyJsonBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(jsonField.value).then(() => {
            showStatus('Settings JSON copied to clipboard.');
        }).catch(() => {
            showStatus('Could not copy to clipboard.', true);
        });
    });

    importJsonBtn.addEventListener('click', () => {
        try {
            const parsed = JSON.parse(jsonField.value);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new Error('Invalid JSON object');
            }
            window.BBBSettings.replaceSettings(parsed).then(() => {
                showStatus('Settings imported and synced across open tabs.');
            });
        } catch (err) {
            showStatus('Invalid JSON — please check the format and try again.', true);
        }
    });

    resetDefaultsBtn.addEventListener('click', () => {
        window.BBBSettings.replaceSettings(window.BBBSettings.DEFAULT_SETTINGS).then(() => {
            showStatus('Settings reset to defaults.');
        });
    });

    window.BBBSettings.subscribeSettings((next) => {
        settings = next;
        syncUI();
    });

    window.BBBSettings.getSettings().then((loaded) => {
        settings = loaded;
        syncUI();
        loadPreviewBookmarks();
    });
})();
