// Shared Favicon Resolver & Monochrome Contrast Detector
// Works in content scripts, popup, and settings page using chrome.storage.local for learned favicons.
(function(global) {
    'use strict';

    const DEFAULT_SUBPATH_FAVICONS = {
        'docs.google.com':              'https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico',
        'docs.google.com/document':     'https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico',
        'docs.google.com/spreadsheets': 'https://ssl.gstatic.com/docs/spreadsheets/spreadsheets_2023q4.ico',
        'docs.google.com/presentation': 'https://ssl.gstatic.com/docs/presentations/images/favicon-2023q4.ico',
        'docs.google.com/forms':        'https://ssl.gstatic.com/docs/forms/device_home/android_192.png',
        'sheets.google.com':            'https://ssl.gstatic.com/docs/spreadsheets/spreadsheets_2023q4.ico',
        'slides.google.com':            'https://ssl.gstatic.com/docs/presentations/images/favicon-2023q4.ico',
        'forms.google.com':             'https://ssl.gstatic.com/docs/forms/device_home/android_192.png',
        'drive.google.com':             'https://ssl.gstatic.com/docs/doclist/images/drive_2022q3_32dp.png',
        'mail.google.com':              'https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico',
        'maps.google.com':              'https://maps.gstatic.com/mapfiles/maps_lite/pwa/icons/icon_192x192.png'
    };

    const KNOWN_MONOCHROME_DARK_DOMAINS = new Set([
        'github.com',
        'notion.so',
        'x.com',
        'apple.com',
        'vercel.com',
        'nextjs.org',
        'medium.com',
        'openai.com',
        'threads.net'
    ]);

    let learnedFaviconsCache = {};

    function refreshLearnedFavicons() {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.get(['learnedFavicons'], (res) => {
                if (chrome.runtime && chrome.runtime.lastError) return;
                if (res && res.learnedFavicons && typeof res.learnedFavicons === 'object') {
                    learnedFaviconsCache = res.learnedFavicons;
                }
            });
        }
    }

    refreshLearnedFavicons();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'local' && changes.learnedFavicons && changes.learnedFavicons.newValue) {
                learnedFaviconsCache = changes.learnedFavicons.newValue;
            }
        });
    }

    function getPlaceholderIconUrl() {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
            return chrome.runtime.getURL('icons/globe-blue.svg');
        }
        return 'icons/globe-blue.svg';
    }

    function getChromeFaviconUrl(pageUrl) {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
            return `${chrome.runtime.getURL('_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;
        }
        return getPlaceholderIconUrl();
    }

    function parseFaviconTarget(urlOrDomain) {
        if (!urlOrDomain || typeof urlOrDomain !== 'string') return null;
        const trimmed = urlOrDomain.trim();
        if (!trimmed) return null;
        let withProtocol = trimmed;
        if (!withProtocol.startsWith('http://') && !withProtocol.startsWith('https://')) {
            withProtocol = 'https://' + withProtocol;
        }
        try {
            const parsed = new URL(withProtocol);
            const hostname = parsed.hostname;
            const cleanDomain = hostname.replace(/^www\./, '').toLowerCase();
            const segments = parsed.pathname.split('/').filter(Boolean);
            const firstSegment = segments.length > 0 ? segments[0].toLowerCase() : '';
            const pathname = (parsed.pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
            const udm = parsed.searchParams.get('udm');
            const tbm = parsed.searchParams.get('tbm');
            return { hostname, cleanDomain, firstSegment, cleanSegments: segments, pathname, udm, tbm };
        } catch (e) {
            return null;
        }
    }

    function loadFaviconWithFallback(img, urlOrDomain, size, fallbackSvg) {
        const placeholder = fallbackSvg || getPlaceholderIconUrl();
        const target = parseFaviconTarget(urlOrDomain);
        if (!target || !target.hostname) {
            img.src = placeholder;
            return;
        }

        let { hostname, cleanDomain, firstSegment } = target;
        const isGoogleSearchDomain = /^google\.[a-z.]+$/.test(cleanDomain);
        const isGoogleSearchPath = target.pathname === '/' || target.pathname === '/search' || target.pathname === '/webhp' || target.pathname === '/ncr';

        if (isGoogleSearchDomain && isGoogleSearchPath) {
            if (target.udm === '28' || target.tbm === 'shop') {
                hostname = 'shopping.google.com';
                cleanDomain = 'shopping.google.com';
                firstSegment = '';
            } else {
                img.onerror = () => {
                    img.onerror = null;
                    img.src = placeholder;
                };
                img.src = 'https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://www.google.com&size=32';
                return;
            }
        }

        if (cleanDomain === 'copilot.microsoft.com' || cleanDomain === 'copilot.cloud.microsoft' || cleanDomain === 'ms365.cloud.microsoft') {
            hostname = 'm365.cloud.microsoft';
            cleanDomain = 'm365.cloud.microsoft';
            firstSegment = '';
        }

        const learnedMap = Object.assign({}, DEFAULT_SUBPATH_FAVICONS, learnedFaviconsCache);
        const pathKey = firstSegment ? `${cleanDomain}/${firstSegment}` : '';
        const learnedPathIcon = pathKey ? learnedMap[pathKey] : null;
        const learnedHostIcon = learnedMap[cleanDomain] || null;

        const googleSubpath = (isGoogleSearchDomain && !isGoogleSearchPath && target.cleanSegments.length > 0)
            ? target.cleanSegments.slice(0, 2).join('/')
            : firstSegment;
        const targetUrlForGoogle = googleSubpath
            ? `https://${hostname}/${googleSubpath}`
            : `https://${hostname}`;
        const googleUrl = `https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(targetUrlForGoogle)}&size=${size || 32}`;
        const directIcoUrl = `https://${hostname}/favicon.ico`;

        const setPlaceholder = () => {
            img.onload = null;
            img.onerror = null;
            img.classList.remove(
                'chromeBookmarkIconInvertDark',
                'chromeBookmarkIconInvertLight',
                'chromeBookmarkIconInvertHueDark',
                'chromeBookmarkIconInvertHueLight',
                'chromeBookmarkIconLiftDark'
            );
            img.src = placeholder;
        };

        const preferredLearnedIcon = learnedPathIcon || (DEFAULT_SUBPATH_FAVICONS[cleanDomain] ? learnedHostIcon : null);
        if (preferredLearnedIcon) {
            img.onload = null;
            img.onerror = () => {
                img.onerror = null;
                loadFromGoogle();
            };
            img.src = preferredLearnedIcon;
            return;
        }

        loadFromGoogle();

        function loadFromGoogle() {
            img.onerror = () => {
                img.onload = null;
                img.onerror = null;
                if (learnedHostIcon) {
                    img.onerror = setPlaceholder;
                    img.src = learnedHostIcon;
                } else {
                    setPlaceholder();
                }
            };
            img.onload = () => {
                if (img.naturalWidth === 16 && img.naturalHeight === 16) {
                    img.onload = null;
                    if (learnedHostIcon) {
                        img.onerror = setPlaceholder;
                        img.src = learnedHostIcon;
                        return;
                    }
                    // Immediately show our blue globe placeholder instead of Google's generic 16x16 globe
                    setPlaceholder();
                    // Probe the site's direct /favicon.ico in the background in case it genuinely only has a 16x16 icon
                    const directProbe = new Image();
                    directProbe.onload = () => {
                        if (directProbe.naturalWidth > 0 && directProbe.naturalHeight > 0) {
                            img.src = directIcoUrl;
                        }
                    };
                    directProbe.src = directIcoUrl;
                }
            };
            img.src = googleUrl;
        }
    }

    function detectMonochromeFaviconTone(imgEl, url) {
        try {
            const canvas = document.createElement('canvas');
            canvas.width = 16;
            canvas.height = 16;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
                ctx.drawImage(imgEl, 0, 0, 16, 16);
                const data = ctx.getImageData(0, 0, 16, 16).data;
                let transparentPixels = 0;
                let opaquePixels = 0;
                let grayscalePixels = 0;
                let brightPixels = 0;
                let weightedLum = 0;
                let totalAlpha = 0;

                for (let i = 0; i < data.length; i += 4) {
                    const r = data[i];
                    const g = data[i + 1];
                    const b = data[i + 2];
                    const a = data[i + 3];
                    if (a <= 30) {
                        transparentPixels++;
                        continue;
                    }
                    opaquePixels++;
                    if (Math.max(r, g, b) - Math.min(r, g, b) <= 28) {
                        grayscalePixels++;
                    }
                    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    if (lum > 150) brightPixels++;
                    weightedLum += lum * a;
                    totalAlpha += a;
                }

                if (opaquePixels === 0) return null;

                const avgLum = weightedLum / totalAlpha;
                const hasTransparentBg = (transparentPixels / 256) >= 0.15;
                const isGrayscale = (grayscalePixels / opaquePixels) >= 0.92;
                const hasBrightContrast = (brightPixels / opaquePixels) >= 0.12;

                if (hasTransparentBg) {
                    if (isGrayscale) {
                        if (avgLum < 100) return 'dark';
                        if (avgLum > 175) return 'light';
                        return null;
                    }
                    if (avgLum < 110 && !hasBrightContrast) return 'dark-color';
                    if (avgLum > 205) return 'light-color';
                }

                if (avgLum < 115) return 'dark-tile';
                return null;
            }
        } catch (e) {
            // Cross-origin canvas taint fallback
        }

        if (url && typeof url === 'string') {
            try {
                const host = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '').toLowerCase();
                if (KNOWN_MONOCHROME_DARK_DOMAINS.has(host)) return 'dark';
            } catch (e) {}
        }
        return null;
    }

    global.BBBFavicon = {
        getPlaceholderIconUrl,
        getChromeFaviconUrl,
        loadFaviconWithFallback,
        detectMonochromeFaviconTone
    };
})(typeof window !== 'undefined' ? window : self);
