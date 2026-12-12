// Shared Settings Store for Better Bookmarks Bar
// Uses chrome.storage.sync so settings stay synced across all open tabs and devices.
(function(global) {
    'use strict';

    const STORAGE_KEY = 'bbbSettings';

    const VALID_SHAPES = ['bar', 'notch', 'island'];
    const VALID_THEMES = ['default', 'light', 'dark'];
    const VALID_MATERIALS = ['solid', 'frosted', 'liquid-glass'];
    const VALID_BORDERS = ['none', 'solid', 'liquid'];
    const VALID_TRIGGER_MODES = ['half-bar', 'custom'];
    const VALID_SUPPRESS_KEYS = ['Shift', 'Control', 'Alt', 'none'];

    const DEFAULT_SETTINGS = Object.freeze({
        enabled: true,
        hideText: false,
        centerBar: true,
        shape: 'bar',
        theme: 'default',
        material: 'solid',
        border: 'none',
        scale: 1,
        triggerMode: 'half-bar',
        triggerHeight: 10,
        revealDelay: 250,
        hideDelay: 300,
        suppressKey: 'Shift',
        hideInFullscreen: true,
        openInNewTab: false,
        disabledSites: []
    });

    function normalizeHostname(input) {
        if (!input || typeof input !== 'string') return '';
        let trimmed = input.trim().toLowerCase();
        if (!trimmed) return '';
        if (/^https?:\/\//i.test(trimmed)) {
            try {
                trimmed = new URL(trimmed).hostname.toLowerCase();
            } catch (e) {
                return '';
            }
        } else {
            trimmed = trimmed.split('/')[0].split('?')[0].split('#')[0];
        }
        return trimmed.replace(/^www\./, '').replace(/:\d+$/, '');
    }

    function sanitizeSettings(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const scaleNum = parseFloat(src.scale);
        const triggerNum = parseInt(src.triggerHeight, 10);
        const revealNum = parseInt(src.revealDelay, 10);
        const delayNum = parseInt(src.hideDelay, 10);

        const disabledSet = new Set();
        if (Array.isArray(src.disabledSites)) {
            src.disabledSites.forEach(item => {
                const host = normalizeHostname(item);
                if (host) disabledSet.add(host);
            });
        }

        return {
            enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
            hideText: typeof src.hideText === 'boolean' ? src.hideText : DEFAULT_SETTINGS.hideText,
            centerBar: typeof src.centerBar === 'boolean' ? src.centerBar : DEFAULT_SETTINGS.centerBar,
            shape: VALID_SHAPES.includes(src.shape) ? src.shape : DEFAULT_SETTINGS.shape,
            theme: VALID_THEMES.includes(src.theme) ? src.theme : DEFAULT_SETTINGS.theme,
            material: VALID_MATERIALS.includes(src.material) ? src.material : DEFAULT_SETTINGS.material,
            border: VALID_BORDERS.includes(src.border) ? src.border : DEFAULT_SETTINGS.border,
            scale: Number.isFinite(scaleNum) ? Math.min(1.5, Math.max(0.75, Math.round(scaleNum * 100) / 100)) : DEFAULT_SETTINGS.scale,
            triggerMode: VALID_TRIGGER_MODES.includes(src.triggerMode) ? src.triggerMode : DEFAULT_SETTINGS.triggerMode,
            triggerHeight: Number.isFinite(triggerNum) ? Math.min(36, Math.max(2, triggerNum)) : DEFAULT_SETTINGS.triggerHeight,
            revealDelay: Number.isFinite(revealNum) ? Math.min(1000, Math.max(0, revealNum)) : DEFAULT_SETTINGS.revealDelay,
            hideDelay: Number.isFinite(delayNum) ? Math.min(1500, Math.max(0, delayNum)) : DEFAULT_SETTINGS.hideDelay,
            suppressKey: VALID_SUPPRESS_KEYS.includes(src.suppressKey) ? src.suppressKey : DEFAULT_SETTINGS.suppressKey,
            hideInFullscreen: typeof src.hideInFullscreen === 'boolean' ? src.hideInFullscreen : DEFAULT_SETTINGS.hideInFullscreen,
            openInNewTab: typeof src.openInNewTab === 'boolean' ? src.openInNewTab : DEFAULT_SETTINGS.openInNewTab,
            disabledSites: Array.from(disabledSet).sort()
        };
    }

    function isSiteDisabled(settings, hostname) {
        const cleanHost = normalizeHostname(hostname);
        if (!cleanHost || !settings || !Array.isArray(settings.disabledSites)) return false;
        return settings.disabledSites.some(disabled =>
            cleanHost === disabled || cleanHost.endsWith('.' + disabled)
        );
    }

    function getSettings() {
        return new Promise((resolve) => {
            if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
                resolve(sanitizeSettings(DEFAULT_SETTINGS));
                return;
            }
            chrome.storage.sync.get([STORAGE_KEY], (res) => {
                if (chrome.runtime && chrome.runtime.lastError) {
                    resolve(sanitizeSettings(DEFAULT_SETTINGS));
                    return;
                }
                resolve(sanitizeSettings(res ? res[STORAGE_KEY] : null));
            });
        });
    }

    function saveSettings(partial) {
        return getSettings().then((current) => {
            const next = sanitizeSettings(Object.assign({}, current, partial));
            return new Promise((resolve) => {
                if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
                    resolve(next);
                    return;
                }
                chrome.storage.sync.set({ [STORAGE_KEY]: next }, () => {
                    resolve(next);
                });
            });
        });
    }

    function replaceSettings(fullSettings) {
        const next = sanitizeSettings(fullSettings);
        return new Promise((resolve) => {
            if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
                resolve(next);
                return;
            }
            chrome.storage.sync.set({ [STORAGE_KEY]: next }, () => {
                resolve(next);
            });
        });
    }

    function toggleSiteDisabled(hostname) {
        const cleanHost = normalizeHostname(hostname);
        if (!cleanHost) return getSettings();
        return getSettings().then((current) => {
            const exists = current.disabledSites.includes(cleanHost);
            const nextList = exists
                ? current.disabledSites.filter(h => h !== cleanHost)
                : [...current.disabledSites, cleanHost];
            return saveSettings({ disabledSites: nextList });
        });
    }

    function subscribeSettings(callback) {
        if (typeof callback !== 'function') return () => {};
        if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) {
            return () => {};
        }
        const listener = (changes, area) => {
            if (area === 'sync' && changes[STORAGE_KEY]) {
                callback(sanitizeSettings(changes[STORAGE_KEY].newValue));
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => chrome.storage.onChanged.removeListener(listener);
    }

    global.BBBSettings = {
        STORAGE_KEY,
        DEFAULT_SETTINGS,
        VALID_SHAPES,
        VALID_THEMES,
        VALID_MATERIALS,
        VALID_BORDERS,
        VALID_TRIGGER_MODES,
        VALID_SUPPRESS_KEYS,
        normalizeHostname,
        sanitizeSettings,
        isSiteDisabled,
        getSettings,
        saveSettings,
        replaceSettings,
        toggleSiteDisabled,
        subscribeSettings
    };
})(typeof window !== 'undefined' ? window : self);
