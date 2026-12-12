// Full Settings Page & Live Preview Controller for Better Bookmarks Bar
(function() {
    'use strict';

    const previewStage = document.getElementById('bookmarksBarPreviewStage');
    const showCheckbox = document.getElementById('showChromeBookmarksBarCheckbox');
    const showTextCheckbox = document.getElementById('showChromeBookmarksBarTextCheckbox');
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

    const importExportBox = document.getElementById('importExportTextarea');
    const buttonExportClipboard = document.getElementById('buttonExportClipboard');
    const buttonExportFile = document.getElementById('buttonExportFile');
    const buttonImportSave = document.getElementById('buttonImportSave');
    const buttonImportFile = document.getElementById('buttonImportFile');
    const importFileInput = document.getElementById('importFileInput');
    const buttonResetAll = document.getElementById('buttonResetAll');

    let settings = Object.assign({}, window.BBBSettings.DEFAULT_SETTINGS);

    function showBrowserAlert(messageText, onOk) {
        const existing = document.getElementById('nativeAlertDialog');
        if (existing) existing.remove();

        const dialog = document.createElement('dialog');
        dialog.id = 'nativeAlertDialog';
        dialog.className = 'nativeSystemDialog';
        dialog.innerHTML = `
            <p class="nativeDialogTitle"></p>
            <div class="nativeDialogActions">
                <button type="button" class="nativeDialogBtn nativeDialogBtnConfirm" id="nativeAlertOkBtn">OK</button>
            </div>
        `;
        const titleEl = dialog.querySelector('.nativeDialogTitle');
        if (titleEl) titleEl.textContent = messageText;
        document.body.appendChild(dialog);

        const okBtn = dialog.querySelector('#nativeAlertOkBtn');
        let handled = false;

        const cleanup = () => {
            if (dialog.open) dialog.close();
            dialog.remove();
        };

        okBtn.addEventListener('click', () => {
            handled = true;
            cleanup();
            if (typeof onOk === 'function') onOk();
        });

        dialog.addEventListener('cancel', (e) => {
            e.preventDefault();
            if (!handled) {
                handled = true;
                cleanup();
                if (typeof onOk === 'function') onOk();
            }
        });

        dialog.showModal();
        okBtn.focus();
    }

    function showBrowserResetConfirm(onConfirm) {
        const existing = document.getElementById('nativeResetDialog');
        if (existing) existing.remove();

        const dialog = document.createElement('dialog');
        dialog.id = 'nativeResetDialog';
        dialog.className = 'nativeSystemDialog';
        dialog.innerHTML = `
            <p class="nativeDialogTitle scaryResetTitle">Reset All Settings</p>
            <p class="nativeDialogBody">This will delete all your current settings and cannot be undone. It is recommended to back up your settings first. Are you sure you want to proceed?</p>
            <p class="nativeDialogBody" style="margin-bottom: 8px;">Type <b>RESET</b> below to confirm:</p>
            <input type="text" class="nativeDialogInput" id="nativeResetConfirmInput" placeholder="Type RESET" autocomplete="off">
            <div class="nativeDialogActions">
                <button type="button" class="nativeDialogBtn nativeDialogBtnDanger" id="nativeResetConfirmBtn" disabled>RESET ALL</button>
                <button type="button" class="nativeDialogBtn nativeDialogBtnCancel" id="nativeResetCancelBtn">Cancel</button>
            </div>
        `;
        document.body.appendChild(dialog);

        const input = dialog.querySelector('#nativeResetConfirmInput');
        const cancelBtn = dialog.querySelector('#nativeResetCancelBtn');
        const confirmBtn = dialog.querySelector('#nativeResetConfirmBtn');

        const cleanup = () => {
            if (dialog.open) dialog.close();
            dialog.remove();
        };

        input.addEventListener('input', () => {
            confirmBtn.disabled = input.value.trim() !== 'RESET';
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && input.value.trim() === 'RESET') {
                e.preventDefault();
                confirmBtn.click();
            }
        });

        cancelBtn.addEventListener('click', cleanup);

        confirmBtn.addEventListener('click', () => {
            if (input.value.trim() !== 'RESET') return;
            cleanup();
            if (typeof onConfirm === 'function') onConfirm();
        });

        dialog.addEventListener('cancel', (e) => {
            e.preventDefault();
            cleanup();
        });

        dialog.showModal();
        input.focus();
    }

    function populateImportExportField() {
        if (!importExportBox) return;
        importExportBox.textContent = JSON.stringify(settings);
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
        showTextCheckbox.checked = !settings.hideText;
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

        // Preview banner height & disabled hint
        previewStage.style.setProperty('--bookmarks-bar-scale', String(settings.scale));
        previewStage.classList.toggle('no-chrome-bookmarks-bar', !settings.enabled);

        renderDisabledSites();
        populateImportExportField();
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

    showTextCheckbox.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ hideText: !showTextCheckbox.checked });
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

    function processImport(rawInput) {
        if (!rawInput || !rawInput.trim()) {
            showBrowserAlert('No data to import. Please copy your export data first.');
            return;
        }

        let parsed;
        try {
            parsed = JSON.parse(rawInput.trim());
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new Error('Invalid settings object');
            }
            const validKeys = Object.keys(window.BBBSettings.DEFAULT_SETTINGS);
            const hasKnownKey = validKeys.some((k) => Object.prototype.hasOwnProperty.call(parsed, k));
            if (!hasKnownKey) {
                throw new Error('No recognized Better Bookmarks Bar settings keys');
            }
        } catch (err) {
            showBrowserAlert('Invalid settings JSON format. Please verify your exported configuration text or file.');
            return;
        }

        window.BBBSettings.replaceSettings(parsed).then((saved) => {
            settings = saved;
            syncUI();
            showBrowserAlert('Settings successfully imported!');
        });
    }

    if (buttonExportClipboard) {
        buttonExportClipboard.addEventListener('click', () => {
            populateImportExportField();
            const exportText = importExportBox ? (importExportBox.textContent || '') : JSON.stringify(settings);
            const setFeedback = () => {
                showBrowserAlert('Settings successfully exported to clipboard!');
            };

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(exportText).then(setFeedback).catch(() => {
                    const tempInput = document.createElement('textarea');
                    tempInput.value = exportText;
                    document.body.appendChild(tempInput);
                    tempInput.select();
                    document.execCommand('copy');
                    tempInput.remove();
                    setFeedback();
                });
            } else {
                const tempInput = document.createElement('textarea');
                tempInput.value = exportText;
                document.body.appendChild(tempInput);
                tempInput.select();
                document.execCommand('copy');
                tempInput.remove();
                setFeedback();
            }
        });
    }

    if (buttonExportFile) {
        buttonExportFile.addEventListener('click', () => {
            populateImportExportField();
            const exportText = importExportBox ? (importExportBox.textContent || '') : JSON.stringify(settings);
            const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const dateStamp = new Date().toISOString().slice(2, 10);
            link.href = url;
            link.download = `BetterBookmarksBar-UserConfig-${dateStamp}.txt`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
    }

    if (buttonImportFile && importFileInput) {
        buttonImportFile.addEventListener('click', () => {
            importFileInput.value = '';
            importFileInput.click();
        });

        importFileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                const content = evt.target && typeof evt.target.result === 'string' ? evt.target.result : '';
                processImport(content);
            };
            reader.onerror = () => {
                showBrowserAlert('Failed to read the selected file. Please try again.');
            };
            reader.readAsText(file);
        });
    }

    if (buttonImportSave) {
        buttonImportSave.addEventListener('click', async () => {
            let clipText = '';
            let clipboardReadSuccess = false;

            if (navigator.clipboard && navigator.clipboard.readText) {
                try {
                    clipText = await navigator.clipboard.readText();
                    clipboardReadSuccess = true;
                } catch (err) {
                    clipboardReadSuccess = false;
                }
            }

            if (clipboardReadSuccess && (!clipText || !clipText.trim())) {
                showBrowserAlert('Your clipboard is empty. Please copy valid export settings data to your clipboard first.');
                return;
            }

            let textToImport = '';
            if (clipText && clipText.trim()) {
                textToImport = clipText.trim();
            } else if (importExportBox && importExportBox.textContent) {
                textToImport = importExportBox.textContent.trim();
            }

            processImport(textToImport);
        });
    }

    if (buttonResetAll) {
        buttonResetAll.addEventListener('click', () => {
            showBrowserResetConfirm(() => {
                window.BBBSettings.replaceSettings(window.BBBSettings.DEFAULT_SETTINGS).then((reset) => {
                    settings = reset;
                    syncUI();
                    showBrowserAlert('All settings have been reset to default.');
                });
            });
        });
    }

    window.BBBSettings.subscribeSettings((next) => {
        settings = next;
        syncUI();
    });

    window.BBBSettings.getSettings().then((loaded) => {
        settings = loaded;
        syncUI();
    });
})();
