<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Extension/Logo/Logo_White_128x128.png">
    <source media="(prefers-color-scheme: light)" srcset="Extension/Logo/Logo_Black_128x128.png">
    <img alt="Better Bookmarks Bar logo" src="Extension/Logo/Logo_Black_128x128.png" width="96" height="96">
  </picture>
</p>

<h1 align="center">Better Bookmarks Bar</h1>

<p align="center">
  A customizable, hover-to-reveal bookmarks bar Chrome extension that appears at the top of any website when your cursor pauses near the top edge.
</p>

> **Spun out of [1 Click Search](https://github.com/JJs-Code/1-Click-Search):** This extension takes the customizable Bookmarks Bar feature from [1 Click Search](https://github.com/JJs-Code/1-Click-Search) and makes it available across every website as an unobtrusive top-edge hover overlay.

---

## Features

### Hover-to-Reveal Everywhere
* **Isolated Shadow DOM Overlay:** Injected on all `http://` and `https://` websites (and active on the extension's Settings page) inside an isolated Shadow Root so site styles cannot break the bar and bar styles never leak into pages.
* **Non-Blocking Trigger:** Passive cursor tracking ensures buttons and navbars near the top of websites remain clickable while the bar is hidden.

### Smart Dwell & Suppression
* **Mouse-Stop (Dwell) Reveal:** Waits until your cursor pauses near the top edge (`250ms` by default, configurable from `0–1000ms`) so moving quickly up to browser tabs or the address bar won't trigger it by accident.
* **Dynamic Half-Bar Trigger Zone:** Automatically sets the reveal zone to **half of the bar's scaled height** (`Auto: Half of Bar`), or switch to **Custom (px)** (`2–36px`) in Settings.
* **Hold-to-Suppress Key:** Hold `Shift` (configurable to `Ctrl`, `Alt`, or `Off`) to keep the bar hidden or dismiss it immediately while hovering top-edge site controls.
* **Fullscreen & Per-Site Controls:** Automatically hides in fullscreen mode (videos, presentations) and supports a per-site blocklist.

### Customizable Appearance & Zoom-Independent Sizing
* **Shapes:** `Bar` (full-width), `Notch` (top-attached pill), and `Island` (floating pill).
* **Themes:** `Auto` (follows browser light/dark scheme), `Light`, and `Dark`.
* **Styles:** `Solid`, `Tinted` (frosted blur), and `Glass` (translucent liquid glass).
* **Borders:** `None`, `Solid`, and `Liquid` (inner highlight + depth shadow).
* **Layout & Scale:** Center or left-align (`Bar` mode), icon-only mode (hide bookmark names), and `75%–150%` scale.
* **Zoom-Independent Sizing:** Uses `transform: scale(...)` counter-scaled via `chrome.tabs.getZoom()` and `chrome.tabs.onZoomChange` so the bar, dropdowns, context menus, and dialogs stay the exact same visual size regardless of per-site browser zoom.

### Full Chrome Bookmarks Management
* **Live Bookmarks Sync:** Reads directly from Chrome's Bookmarks Bar and syncs automatically when bookmarks are added, edited, moved, or deleted.
* **Nested Folders & Overflow:** Hover/click nested folder dropdowns and a `»` overflow menu on narrower windows.
* **Drag & Drop Reordering:** Drag bookmarks or folders across the bar and into/out of folder dropdowns.
* **Context Menus:** Right-click bookmarks or folders to open in a new tab, bookmark the current page, add subfolders, rename/edit, or delete — plus a **Bookmarks bar ▸** submenu on top-level items for quick bar settings and site toggling.
* **Smart Favicons:** Uses Chrome's `_favicon` API with learned-tab caching, Google FaviconV2 fallback, monochrome icon contrast inversion, and a clean blue globe placeholder (`icons/globe-blue.svg`) when no icon exists.

### Quick Popup & Synced Settings
* **Toolbar Popup:** Click the extension icon for a master on/off toggle, one-click **Disable here / Enable here** for the active site, and quick Shape, Theme, Style, Scale, Name, and Fullscreen controls.
* **Full Settings Page:** Interactive live preview with **Scenic**, **Light Page**, and **Dark Page** backdrops, hover timing/trigger sliders, disabled-sites manager, JSON import/export/reset, and automatic `chrome.storage.sync`.

---

## Installation (Load Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/JJs-Code/Better-Bookmarks-Bar.git
   ```
   *(Or click **Code → Download ZIP** and extract it.)*
2. Open `chrome://extensions/` in Chrome (or `edge://extensions/` / `brave://extensions/`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the [`Extension`](Extension/) folder inside this repository.
5. *(Optional)* Press `Ctrl + Shift + B` (`Cmd + Shift + B` on macOS) to hide your browser's built-in bookmarks bar so they don't double up.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **`Alt + B`** | Pin open or hide the bookmarks bar on demand |
| **Hold `Shift`** | Temporarily suppress the bar from appearing *(configurable: `Shift`, `Ctrl`, `Alt`, or `Off`)* |
| **`Esc`** | Close open context menus, folder dropdowns, or hide the bar |
| **`Ctrl + Shift + B`** *(Chrome built-in)* | Toggle Chrome's native bookmarks bar |

---

## Project Structure

```text
├── README.md
└── Extension/
    ├── manifest.json            # Manifest V3 configuration
    ├── popup.html               # Toolbar quick-settings popup
    ├── settings.html            # Full settings page with live preview
    ├── css/
    │   ├── bar.css              # Shadow DOM bar, dropdowns, context menu, and dialog styles
    │   ├── popup.css            # Quick-settings popup styles
    │   └── settings-page.css    # Full settings page and live preview styles
    ├── js/
    │   ├── background.js        # Service worker (bookmarks bridge, tab zoom, favicons, icon sync)
    │   ├── content-bar.js       # Shadow DOM hover bar, dwell reveal, drag-and-drop, menus
    │   ├── favicon-utils.js     # Favicon fallback pipeline and monochrome contrast detection
    │   ├── popup.js             # Toolbar popup controller
    │   ├── settings-page.js     # Settings page and live preview controller
    │   └── settings-store.js    # Shared chrome.storage.sync settings store
    ├── fonts/
    │   ├── Poppins-Regular.ttf
    │   └── TiltNeon-Regular.ttf
    ├── icons/                   # UI and placeholder SVG icons
    └── Logo/                    # Adaptive SVG and White/Black PNG icons (16px–512px)
```

---

## Permissions

* `bookmarks` — Read, create, edit, move, and delete items in your Bookmarks Bar.
* `storage` — Sync your appearance and hover settings (`chrome.storage.sync`) and cache learned favicons (`chrome.storage.local`).
* `favicon` — Access Chrome's built-in `_favicon` cache for bookmark icons.
* `tabs` — Read the active tab's hostname (for the popup's *Disable here* toggle), track per-tab zoom levels (`chrome.tabs.getZoom`), and broadcast live bookmark updates.

---

## Browser Limitations

Chrome and other Chromium browsers restrict extensions from running content scripts on internal browser pages (such as `chrome://`, `edge://`, and the Chrome Web Store). The hover bookmarks bar appears on all standard `http://` and `https://` websites as well as the extension's own Settings page.

---

## Related Project

Looking for a full New Tab replacement with a built-in multi-search bar, live clock, custom backgrounds, and companion bookmarks bar? Check out **[1 Click Search](https://github.com/JJs-Code/1-Click-Search)**.
