// Quick-Settings Popup Controller for Better Bookmarks Bar
(function() {
    'use strict';

    const enabledToggle = document.getElementById('popupEnabledToggle');
    const controlsEl = document.getElementById('popupControls');
    const siteHostEl = document.getElementById('currentSiteHost');
    const siteToggleBtn = document.getElementById('siteToggleBtn');
    const scaleSlider = document.getElementById('popupScaleSlider');
    const scaleValue = document.getElementById('popupScaleValue');
    const hideTextToggle = document.getElementById('popupHideTextToggle');
    const fullscreenToggle = document.getElementById('popupFullscreenToggle');
    const openFullSettingsBtn = document.getElementById('openFullSettingsBtn');

    let currentSettings = Object.assign({}, window.BBBSettings.DEFAULT_SETTINGS);
    let activeTabHost = '';

    function bindSegmented(groupId, settingKey) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.segBtn').forEach((btn) => {
            btn.addEventListener('click', () => {
                window.BBBSettings.saveSettings({ [settingKey]: btn.dataset.value });
            });
        });
    }

    function updateSegmented(groupId, activeValue) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.segBtn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.value === activeValue);
        });
    }

    function renderUI() {
        enabledToggle.checked = !!currentSettings.enabled;
        controlsEl.classList.toggle('is-dimmed', !currentSettings.enabled);

        updateSegmented('popupShapeGroup', currentSettings.shape);
        updateSegmented('popupThemeGroup', currentSettings.theme);
        updateSegmented('popupMaterialGroup', currentSettings.material);

        const pct = Math.round((currentSettings.scale || 1) * 100);
        scaleSlider.value = String(pct);
        scaleValue.textContent = `${pct}%`;

        hideTextToggle.checked = !!currentSettings.hideText;
        fullscreenToggle.checked = !!currentSettings.hideInFullscreen;

        if (!activeTabHost) {
            siteHostEl.textContent = 'Restricted browser page';
            siteToggleBtn.textContent = 'Unavailable';
            siteToggleBtn.disabled = true;
            siteToggleBtn.classList.remove('is-disabled-site');
        } else {
            siteHostEl.textContent = activeTabHost;
            const disabled = window.BBBSettings.isSiteDisabled(currentSettings, activeTabHost);
            siteToggleBtn.disabled = false;
            siteToggleBtn.textContent = disabled ? 'Enable here' : 'Disable here';
            siteToggleBtn.classList.toggle('is-disabled-site', disabled);
        }
    }

    bindSegmented('popupShapeGroup', 'shape');
    bindSegmented('popupThemeGroup', 'theme');
    bindSegmented('popupMaterialGroup', 'material');

    enabledToggle.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ enabled: enabledToggle.checked });
    });

    scaleSlider.addEventListener('input', () => {
        const pct = parseInt(scaleSlider.value, 10) || 100;
        scaleValue.textContent = `${pct}%`;
        window.BBBSettings.saveSettings({ scale: pct / 100 });
    });

    hideTextToggle.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ hideText: hideTextToggle.checked });
    });

    fullscreenToggle.addEventListener('change', () => {
        window.BBBSettings.saveSettings({ hideInFullscreen: fullscreenToggle.checked });
    });

    siteToggleBtn.addEventListener('click', () => {
        if (!activeTabHost) return;
        window.BBBSettings.toggleSiteDisabled(activeTabHost);
    });

    openFullSettingsBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
        window.close();
    });

    window.BBBSettings.subscribeSettings((next) => {
        currentSettings = next;
        renderUI();
    });

    // Query current active tab hostname & load settings
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = Array.isArray(tabs) ? tabs[0] : null;
        if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
            activeTabHost = window.BBBSettings.normalizeHostname(tab.url);
        } else {
            activeTabHost = '';
        }
        window.BBBSettings.getSettings().then((loaded) => {
            currentSettings = loaded;
            renderUI();
        });
    });
})();
