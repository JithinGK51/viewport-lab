<div align="center">
  <img src="icons/128.png" width="84" height="84" alt="Viewport Lab Logo" />
  <h1>Viewport Lab</h1>
  <p>
    <strong>Compare responsive layouts side-by-side across phones, tablets, and desktops — right inside your browser.</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Manifest-V3-ff715b?style=flat-square" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Runtime-Vanilla%20JS-2b2d35?style=flat-square" alt="Vanilla JS" />
    <img src="https://img.shields.io/badge/Build-Zero%20Dependencies-2b2d35?style=flat-square" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square" alt="GPL-3.0 License" />
  </p>
</div>

<p align="center">
  <img src="docs/images/workspace-multi-device.png" alt="Viewport Lab multi-device responsive preview workspace" width="100%" />
</p>

---

## Overview

**Viewport Lab** is a zero-build, Manifest V3 browser extension for Chrome and Microsoft Edge that lets developers and designers preview any live website or local development server across multiple device viewports simultaneously.

No external servers, no telemetry, and no build step required — everything runs locally in vanilla JavaScript, CSS, and HTML.

---

## Key Features

- **Multi-Device Canvas** — Preview phones, tablets, and desktop monitors side-by-side on a dotted workspace with independent or global zoom, rotation (`portrait ↔ landscape`), and instant preset switching.
- **Drag-and-Drop Reordering** — Grab any device frame's header toolbar to drag and swap its position on the canvas without reloading frames.
- **Browser Side Panel & Floating Device** — Inspect the current tab in the native **Side Panel**, or pop out a draggable **Floating Device** overlay directly over your active webpage with one-click Side Panel toggling.
- **Synchronized Scrolling** — Toggle **Sync scroll** to mirror relative scroll positions across all device frames in real time.
- **Device Emulation** — Simulates CSS viewport dimensions, Device Pixel Ratio (`devicePixelRatio`), `User-Agent`, `navigator.platform`, and touch support (`maxTouchPoints`, `ontouchstart`).
- **Custom Devices & Favorites** — Choose from 19+ built-in presets (iPhone, Pixel, Galaxy, iPad, Laptop, Desktop, 4K), star favorites, or add custom dimensions.
- **One-Click Screenshots** — Export a single device frame or stitch all active frames side-by-side into a PNG image.
- **URL History & Open Tab Picker** — Quickly switch to any open browser tab (`Alt+T`) or revisit recent URLs with per-item history management.
- **Dark & Light Themes + i18n** — Built-in theme toggle, multi-language support, and persistent layout preferences.

## Preview Modes

### Workspace + Native Side Panel
Compare multiple viewports on the canvas while keeping a compact live device open in the browser's native Side Panel.

<p align="center">
  <img src="docs/images/workspace-side-panel.png" alt="Viewport Lab workspace alongside the native browser Side Panel" width="100%" />
</p>

### Floating Device Overlay
Pop out a draggable, realistic device frame directly over any live webpage — with or without the Side Panel open.

| Floating Device + Side Panel | Standalone Floating Device |
| :---: | :---: |
| <img src="docs/images/floating-with-side-panel.png" alt="Floating device frame alongside the Side Panel" width="100%" /> | <img src="docs/images/floating-device-overlay.png" alt="Standalone draggable floating device over a live website" width="100%" /> |

---

## Installation (Load Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/jithingk51/viewport-lab.git
   ```
2. Open **`chrome://extensions`** (Chrome) or **`edge://extensions`** (Microsoft Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `viewport-lab` folder containing `manifest.json`.
5. Pin **Viewport Lab** to your browser toolbar and click the icon on any webpage to launch the workspace.

> **Tip:** To use the Side Panel, open Viewport Lab and click the split-panel icon in the toolbar (or open Viewport Lab from the browser's Side Panel menu).

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl/Cmd + K` | Focus URL bar |
| `Alt + T` | Open tab chooser |
| `+` / `-` | Zoom in / out |
| `Ctrl/Cmd + Shift + R` | Reset devices to default layout |
| `F5` / `Ctrl + R` | Reload all device frames |
| `Escape` | Dismiss open dialogs or menus |

---

## Permissions & Privacy

Viewport Lab only requests the permissions required for local responsive previewing:

- `storage` — Saves local preferences, device layouts, favorites, and URL history on your device.
- `tabs` — Discovers open tabs for the tab chooser and focuses or opens the Viewport Lab workspace tab.
- `sidePanel` — Enables the native browser Side Panel preview.
- `scripting` — Injects the draggable Floating Device overlay onto the active tab when requested.
- `declarativeNetRequestWithHostAccess` + `<all_urls>` — Strips restrictive `X-Frame-Options` / `CSP frame-ancestors` headers **strictly** for `sub_frame` requests initiated by the extension itself, without affecting regular browsing tabs.

Nothing is uploaded or tracked. All previewing and screenshot stitching happen locally in your browser.

---

## Development & Verification

Run the unit and structural verification suites from the project root:

```bash
node test/unit-modules.js
node test/suite.js
```

Refresh extension icons or build a clean release ZIP:

```bash
node create-icons.js
python package-release.py
```

### Project Structure

```text
viewport-lab/
├── manifest.json            # Manifest V3 extension configuration
├── background.js            # Service worker (tab routing, DNR frame rules, floating host)
├── content-scripts/
│   └── ua-override.js       # MAIN-world UA, DPR, touch, and scroll-sync bridge
├── app/
│   ├── index.html           # Full multi-device workspace
│   ├── sidebar.html         # Native browser Side Panel UI
│   ├── device-window.html   # Floating / standalone device shell
│   ├── modules/             # Modular ES6 logic (frames, devices, storage, capture, i18n)
│   └── styles/              # Design tokens, layout, components, and workspace styles
├── data/                    # Built-in device preset library
├── _locales/                # Localization strings
├── docs/images/             # README showcase visuals
└── test/                    # Runtime unit tests and structural verification suite
```

---

## License & Attribution

Copyright (c) 2026 **jithingk51**.

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) and [NOTICE](NOTICE) files for details. Anyone who copies, modifies, or distributes this software must preserve the original copyright notice (`Copyright (c) 2026 jithingk51`), document any modifications made, and release derivative works under the same GPL-3.0 license.
