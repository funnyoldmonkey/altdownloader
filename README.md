<div align="center">

<img src="icons/logo.svg" alt="AltDownloader Logo" width="96" height="96" />

# AltDownloader

**The All-in-One Chrome Sidepanel Downloader (IDM Alternative)**

Scan any website, select content visually with an interactive green bounding-box picker, convert formats natively or via `yt-dlp` + `ffmpeg`, and save directly into your `Downloads/` folder.

<p>
  <a href="https://github.com/funnyoldmonkey/altdownloader/releases/latest">
    <img src="https://img.shields.io/github/v/release/funnyoldmonkey/altdownloader?style=for-the-badge&color=16a34a&label=Latest%20Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/funnyoldmonkey/altdownloader/releases">
    <img src="https://img.shields.io/github/downloads/funnyoldmonkey/altdownloader/total?style=for-the-badge&color=15803d&label=Downloads" alt="Total Downloads" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3%20Sidepanel-059669?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome MV3 Sidepanel" />
  <img src="https://img.shields.io/badge/Powered%20By-yt--dlp%20%2B%20ffmpeg-166534?style=for-the-badge" alt="Powered by yt-dlp and ffmpeg" />
</p>

<p>
  <a href="https://github.com/funnyoldmonkey/altdownloader/releases/latest"><strong>⬇ Download Latest ZIP</strong></a> •
  <a href="#-how-it-works">How It Works</a> •
  <a href="#-supported-formats--sources">Supported Formats</a> •
  <a href="#-quick-start-unpacked-chrome-extension">Install</a> •
  <a href="#-one-time-yt-dlp--ffmpeg-companion-setup">Companion Setup</a> •
  <a href="#-how-updates-work">Updates</a>
</p>

</div>

---

## ⬇ Download

- **Latest Release ZIP:** **[https://github.com/funnyoldmonkey/altdownloader/releases/latest](https://github.com/funnyoldmonkey/altdownloader/releases/latest)**
- **Source Repository:** **[https://github.com/funnyoldmonkey/altdownloader](https://github.com/funnyoldmonkey/altdownloader)**

> Every release ZIP comes with `manifest.json` at the root plus the `companion/` folder—ready to extract and load directly into Chrome. AltDownloader also checks GitHub Releases on startup and notifies you in-app whenever a newer version tag is available.

---

## ✨ Highlights

- **Scan-First Discovery:** Opens in a clean, light-mode shades-of-green Chrome Sidepanel, automatically scanning the active page and background network streams (`webRequest`) before asking what you want to download.
- **Interactive Green Bounding-Box Picker:** Choose a category, click **Pick on Page (Bounding Box)**, hover any element directly on the webpage to preview a crisp emerald outline, and click to select/deselect. In Text mode, use `↑` / `↓` to expand or narrow the bounding box around any paragraph, section, or table.
- **YouTube & 1,000+ Media Sites (`yt-dlp`):** Automatically detects YouTube, Vimeo, TikTok, Instagram, X/Twitter, Twitch, SoundCloud, Reddit, and embedded players with a dedicated spotlight card for instant format & quality selection.
- **Built-In Format Conversion:** Convert images (`PNG`, `JPG`, `WebP`, `SVG`), audio (`MP3`, `M4A`, `WAV`, `OGG`), videos (`MP4`, `WebM`, `MKV`), and text/tables (`TXT`, `Markdown`, `HTML`, `JSON`, `CSV`) cleanly without leaving Chrome.
- **Zero-Friction `Downloads/` Saving:** Every file downloads directly into your browser's `Downloads/` folder—no annoying "Save As" popups or nested subfolders.
- **Startup Health Gate & Auto-Updater:** Shows a 3.5-second branded startup screen, verifies your `yt-dlp` companion is ready (with a 1-click setup downloader & auto-unlock), and checks GitHub Releases for new version tags automatically.

---

## 🔄 How It Works

```text
  1. Open Sidepanel ──▶ 2. Auto-Scan Page ──▶ 3. Pick Type & Bounding Box ──▶ 4. Select Format & Save
     (3.5s splash &        DOM + network         Click elements on page         Saved directly into
      companion check)     stream sniffer        or check from the list         your Downloads/ folder
```

---

## 📦 Supported Formats & Sources

| Category | What AltDownloader Detects | Supported Output Formats | Extra Options |
| :--- | :--- | :--- | :--- |
| **Videos** | `<video>`, embedded players, HLS/DASH streams (`.m3u8`/`.mpd`), video links, YouTube & 1,000+ sites | `MP4`, `WebM`, `MKV`, `Original` | Quality cap (`Best`, `4K`, `2K`, `1080p`, `720p`, `480p`, `360p`) |
| **Audio** | `<audio>`, sniffed audio streams, direct audio links, YouTube/SoundCloud audio | `MP3`, `M4A`, `WAV`, `OGG`, `Original` | Bitrate (`320`, `192`, `128 kbps`) + native in-browser WAV encoder |
| **Images** | `<img>`, `<picture>`, highest-res `srcset`, inline `<svg>`, `<canvas>`, CSS `background-image`, cover meta | `Original`, `PNG`, `JPG`, `WebP`, `SVG` | White-matte transparent PNG/SVG → JPG conversion |
| **Text & Tables** | Highlighted selections, `<article>`/`<main>`, `<table>` grids, `<pre><code>`, paragraphs, full page | `TXT`, `Markdown (.md)`, `HTML`, `JSON`, `CSV` | UTF-8 BOM RFC-4180 CSV for Excel + GFM Markdown tables |
| **Documents & Files** | PDFs, ZIP/RAR/7z archives, Office docs, eBooks, fonts, `<a download>` assets | `Original` | Direct `chrome.downloads` into `Downloads/` |
| **Quick Page Export** | Current visible viewport or full page | `Screenshot (PNG/JPG/WebP)`, `.md`, `.txt`, `.html` | 1-click export from home view |

---

## 🚀 Quick Start (Unpacked Chrome Extension)

1. Download **`AltDownloader-vX.Y.Z.zip`** from the [Latest Release](https://github.com/funnyoldmonkey/altdownloader/releases/latest).
2. Extract it to a permanent folder (for example, `C:\Apps\AltDownloader`).
3. Open Chrome and go to `chrome://extensions`.
4. Turn on **Developer mode** (top-right switch).
5. Click **Load unpacked** and select your extracted `AltDownloader` folder (the folder containing `manifest.json`).
6. Click the puzzle icon in Chrome's toolbar, pin **AltDownloader**, and click its green icon to open the Sidepanel.

---

## 🛠 One-Time `yt-dlp` & `ffmpeg` Companion Setup

Because Chrome extensions run inside a security sandbox, Chrome cannot invoke `yt-dlp` or `ffmpeg` directly. Instead, AltDownloader uses Chrome's official **Native Messaging** bridge.

> **Do users need to open the companion manually after restarts?**  
> **No!** Registration is **one-time only**. Once installed, Chrome launches and stops the companion invisibly on demand—even across browser restarts and PC reboots.

### Windows (1-Click Setup — No Administrator Required)
- **Option A — Directly from AltDownloader:**  
  Open AltDownloader; on the startup Companion Gate, click **`⬇ Download 1-Click Setup (.bat)`**. Chrome saves `AltDownloader-Setup.bat` to `Downloads/` and opens Explorer right to it—double-click it once, return to Chrome, and AltDownloader unlocks automatically.
- **Option B — From your extracted folder:**  
  Open `companion\` and double-click **`setup-companion.bat`**.

The installer automatically:
1. Detects Python 3.8+ (skipping Microsoft Store stubs, and auto-installing Python 3.12 via `winget` if missing).
2. Installs/upgrades `yt-dlp` via `pip` (with standalone `yt-dlp.exe` fallback).
3. Installs `ffmpeg` via `winget` if missing for full container merging & audio/video conversion.
4. Registers `com.jallfiel.altdownloader` under `HKCU` for Chrome, Edge, and Brave using fixed Extension ID `efdmibndkljnhiphbdafeidabpaoahnn`.
5. Runs a live `ping` self-test and auto-unlocks the extension.

### macOS / Linux
```bash
chmod +x companion/setup-companion.sh
./companion/setup-companion.sh
```

### Troubleshooting & Uninstall
- **Custom Extension ID:** If you ever modify `manifest.json` and Chrome assigns a different Extension ID, copy it from `chrome://extensions` and run:
  ```powershell
  .\companion\setup-companion.bat --id YOUR_EXTENSION_ID
  ```
- **Uninstall (Windows):** Double-click `companion\uninstall-companion.bat` to remove the registry entries and generated host launcher.

---

## 🔁 How Updates Work

Whenever a newer release tag is published on GitHub, AltDownloader displays an **Update available** banner at the top of the Sidepanel:

1. Click **Download** on the banner to save `AltDownloader-vX.Y.Z.zip` directly into `Downloads/`.
2. Extract the ZIP and **replace** the files inside your existing `AltDownloader` folder.
3. Open `chrome://extensions` and click the **Reload** (`↻`) button on AltDownloader.

---

## 🧑‍💻 Development & Automated Releases

### Local Verification Suite
```powershell
node --test tests/unit.test.mjs
python tests/companion.test.py -v
node tests/e2e_chrome.mjs
```

### Automated Tag Releases (GitHub Actions)
[`.github/workflows/release.yml`](.github/workflows/release.yml) runs automatically whenever any `v*` tag is pushed:
1. Verifies the pushed tag matches `"version"` in `manifest.json`.
2. Runs JS syntax checks, unit tests, and Python companion host tests.
3. Packages a clean `AltDownloader-vX.Y.Z.zip` (excluding dev tests and local files) with `manifest.json` at root.
4. Publishes the GitHub Release and attaches the ZIP asset automatically.

---

## 📁 Project Structure

```text
altdownloader/
├── manifest.json                 # Chrome MV3 manifest (deterministic ID key + Sidepanel)
├── background/service-worker.js  # Network media sniffer, GitHub updater, Native Messaging bridge
├── content/
│   ├── scanner.js                # Deep DOM & media/table/SVG/canvas/embed scanner
│   └── picker.js                 # Shadow DOM green bounding-box element picker
├── sidepanel/
│   ├── sidepanel.html            # 3.5s splash screen, companion gate, 5-type & queue UI
│   ├── sidepanel.css             # Non-dark shades-of-green theme
│   └── sidepanel.js              # Scan workflow, format conversions, auto-unlock & setup generator
├── shared/                       # Constants, semver comparator, CSV/JSON/MD/WAV/image converters
├── companion/                    # Python Native Messaging host + Windows/macOS/Linux 1-click setup
├── icons/                        # Custom green vector logo & 16/32/48/128 PNG icons
├── scripts/                      # Icon/key generator & local release ZIP packager
├── tests/                        # Unit, companion protocol, fixture & real Chrome CDP E2E tests
└── .github/workflows/release.yml # Automatic tag-triggered test + ZIP + GitHub Release workflow
```

---

## 📄 License & Attribution

Open-source under the [MIT License](LICENSE).  
**Built by Jall Fiel.**
