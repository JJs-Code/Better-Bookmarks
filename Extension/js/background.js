// Background Service Worker for Better Bookmarks Bar
// Bridges chrome.bookmarks for content scripts, broadcasts live bookmark updates,
// caches learned tab favicons, and syncs the toolbar icon with light/dark mode.

function findBookmarksBarNode(tree) {
    if (!Array.isArray(tree) || tree.length === 0) return null;
    const rootChildren = tree[0].children || [];
    return (
        rootChildren.find(n => n.folderType === 'bookmarks-bar') ||
        rootChildren.find(n => n.id === '1') ||
        rootChildren.find(n => /^bookmarks?\s*bar$/i.test((n.title || '').trim())) ||
        rootChildren[0] ||
        null
    );
}

function updateToolbarIcon(isDark) {
    const variant = isDark ? 'White' : 'Black';
    chrome.action.setIcon({
        path: {
            "16": chrome.runtime.getURL(`Logo/Logo_${variant}_16x16.png`),
            "32": chrome.runtime.getURL(`Logo/Logo_${variant}_32x32.png`),
            "64": chrome.runtime.getURL(`Logo/Logo_${variant}_64x64.png`),
            "128": chrome.runtime.getURL(`Logo/Logo_${variant}_128x128.png`),
            "256": chrome.runtime.getURL(`Logo/Logo_${variant}_256x256.png`)
        }
    }, () => {
        if (chrome.runtime.lastError) {}
    });
}

function restoreStoredToolbarIcon() {
    chrome.storage.local.get(['browserThemeIsDark'], (data) => {
        if (chrome.runtime.lastError) return;
        const isDark = typeof data.browserThemeIsDark === 'boolean' ? data.browserThemeIsDark : true;
        updateToolbarIcon(isDark);
    });
}

restoreStoredToolbarIcon();

chrome.runtime.onInstalled.addListener(() => {
    restoreStoredToolbarIcon();
});

chrome.runtime.onStartup.addListener(() => {
    restoreStoredToolbarIcon();
});

// Broadcast bookmark changes to all open web tabs (debounced)
let broadcastTimer = null;
function scheduleBookmarksBroadcast() {
    clearTimeout(broadcastTimer);
    broadcastTimer = setTimeout(() => {
        chrome.tabs.query({}, (tabs) => {
            if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
            const extPrefix = chrome.runtime.getURL('');
            tabs.forEach((tab) => {
                if (!tab || !tab.id || !tab.url) return;
                if (!/^https?:\/\//i.test(tab.url) && !tab.url.startsWith(extPrefix)) return;
                chrome.tabs.sendMessage(tab.id, { type: 'BOOKMARKS_UPDATED' }, () => {
                    if (chrome.runtime.lastError) {}
                });
            });
        });
    }, 80);
}

if (chrome.bookmarks) {
    ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportEnded'].forEach((evt) => {
        if (chrome.bookmarks[evt] && chrome.bookmarks[evt].addListener) {
            chrome.bookmarks[evt].addListener(scheduleBookmarksBroadcast);
        }
    });
}

if (chrome.tabs && chrome.tabs.onZoomChange) {
    chrome.tabs.onZoomChange.addListener((zoomChangeInfo) => {
        if (!zoomChangeInfo || !zoomChangeInfo.tabId) return;
        chrome.tabs.sendMessage(zoomChangeInfo.tabId, {
            type: 'ZOOM_CHANGED',
            zoomFactor: zoomChangeInfo.newZoomFactor || 1
        }, () => {
            if (chrome.runtime.lastError) {}
        });
    });
}

// Learn favicons from visited tabs for multi-app hosts (Google Docs/Sheets, etc.)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const currentUrl = changeInfo.url || tab?.url;
    const favIconUrl = changeInfo.favIconUrl || tab?.favIconUrl;
    if (currentUrl && favIconUrl && /^https?:\/\//i.test(currentUrl) && /^https?:\/\//i.test(favIconUrl)) {
        try {
            const parsed = new URL(currentUrl);
            const cleanHost = parsed.hostname.replace(/^www\./, '').toLowerCase();
            const segments = parsed.pathname.split('/').filter(Boolean);
            const firstSegment = segments.length > 0 ? segments[0].toLowerCase() : '';
            if (cleanHost) {
                chrome.storage.local.get(['learnedFavicons'], (res) => {
                    if (chrome.runtime.lastError) return;
                    const map = (res && res.learnedFavicons && typeof res.learnedFavicons === 'object') ? res.learnedFavicons : {};
                    if (map[cleanHost] === favIconUrl && (!firstSegment || map[`${cleanHost}/${firstSegment}`] === favIconUrl)) {
                        return;
                    }
                    map[cleanHost] = favIconUrl;
                    if (firstSegment) {
                        map[`${cleanHost}/${firstSegment}`] = favIconUrl;
                    }
                    chrome.storage.local.set({ learnedFavicons: map });
                });
            }
        } catch (e) {}
    }
});

// Handle messages from content scripts, popup, and settings page
let defaultChromeGlobeDataUrlPromise = null;

async function fetchAsDataUrl(url) {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        if (!buf || buf.byteLength === 0) return null;
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        const mime = res.headers.get('content-type') || 'image/png';
        return `data:${mime};base64,${btoa(binary)}`;
    } catch (e) {
        return null;
    }
}

function getDefaultChromeGlobeDataUrl() {
    if (!defaultChromeGlobeDataUrlPromise) {
        const probeUrl = `${chrome.runtime.getURL('_favicon/')}?pageUrl=${encodeURIComponent('https://nonexistent-favicon-probe.invalid')}&size=32`;
        defaultChromeGlobeDataUrlPromise = fetchAsDataUrl(probeUrl);
    }
    return defaultChromeGlobeDataUrlPromise;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === 'GET_TAB_ZOOM') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId && chrome.tabs && chrome.tabs.getZoom) {
            chrome.tabs.getZoom(tabId, (zoomFactor) => {
                if (chrome.runtime.lastError || !Number.isFinite(zoomFactor) || zoomFactor <= 0) {
                    sendResponse({ ok: true, zoomFactor: 1 });
                    return;
                }
                sendResponse({ ok: true, zoomFactor });
            });
            return true;
        }
        sendResponse({ ok: true, zoomFactor: 1 });
        return false;
    }

    if (message.type === 'RESOLVE_CHROME_FAVICON') {
        const pageUrl = message.pageUrl;
        if (!pageUrl || typeof pageUrl !== 'string') {
            sendResponse({ ok: false, isDefaultGlobe: true, dataUrl: null });
            return false;
        }
        const favUrl = `${chrome.runtime.getURL('_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;
        Promise.all([fetchAsDataUrl(favUrl), getDefaultChromeGlobeDataUrl()]).then(([dataUrl, defaultGlobe]) => {
            if (!dataUrl || (defaultGlobe && dataUrl === defaultGlobe)) {
                sendResponse({ ok: true, isDefaultGlobe: true, dataUrl: null });
            } else {
                sendResponse({ ok: true, isDefaultGlobe: false, dataUrl });
            }
        }).catch(() => {
            sendResponse({ ok: false, isDefaultGlobe: true, dataUrl: null });
        });
        return true;
    }

    if (message.type === 'SYNC_COLOR_SCHEME') {
        const isDark = !!message.isDark;
        chrome.storage.local.set({ browserThemeIsDark: isDark });
        updateToolbarIcon(isDark);
        sendResponse({ ok: true });
        return false;
    }

    if (message.type === 'OPEN_OPTIONS_PAGE') {
        chrome.runtime.openOptionsPage(() => {
            sendResponse({ ok: !chrome.runtime.lastError });
        });
        return true;
    }

    if (message.type === 'RELOAD_EXTENSION') {
        sendResponse({ ok: true });
        setTimeout(() => chrome.runtime.reload(), 50);
        return false;
    }

    if (message.type === 'OPEN_TAB') {
        const url = message.url;
        if (url && typeof url === 'string') {
            chrome.tabs.create({ url, active: message.active !== false }, () => {
                sendResponse({ ok: !chrome.runtime.lastError });
            });
            return true;
        }
        sendResponse({ ok: false });
        return false;
    }

    if (message.type === 'GET_BOOKMARKS_BAR') {
        chrome.bookmarks.getTree((tree) => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message, barId: '1', nodes: [] });
                return;
            }
            const barNode = findBookmarksBarNode(tree);
            sendResponse({
                ok: true,
                barId: (barNode && barNode.id) ? barNode.id : '1',
                nodes: (barNode && Array.isArray(barNode.children)) ? barNode.children : []
            });
        });
        return true;
    }

    if (message.type === 'CREATE_BOOKMARK') {
        const payload = {
            parentId: message.parentId || '1',
            title: message.title || ''
        };
        if (message.url) payload.url = message.url;
        if (typeof message.index === 'number') payload.index = message.index;

        chrome.bookmarks.create(payload, (node) => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
                return;
            }
            sendResponse({ ok: true, node });
        });
        return true;
    }

    if (message.type === 'UPDATE_BOOKMARK') {
        const changes = {};
        if (typeof message.title === 'string') changes.title = message.title;
        if (typeof message.url === 'string') changes.url = message.url;
        chrome.bookmarks.update(message.id, changes, (node) => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
                return;
            }
            sendResponse({ ok: true, node });
        });
        return true;
    }

    if (message.type === 'REMOVE_BOOKMARK') {
        chrome.bookmarks.remove(message.id, () => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
                return;
            }
            sendResponse({ ok: true });
        });
        return true;
    }

    if (message.type === 'REMOVE_TREE') {
        chrome.bookmarks.removeTree(message.id, () => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
                return;
            }
            sendResponse({ ok: true });
        });
        return true;
    }

    if (message.type === 'MOVE_BOOKMARK') {
        const dest = { parentId: message.parentId };
        if (typeof message.index === 'number') dest.index = message.index;
        chrome.bookmarks.move(message.id, dest, (node) => {
            if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
                return;
            }
            sendResponse({ ok: true, node });
        });
        return true;
    }

    return false;
});
