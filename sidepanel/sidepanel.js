import {
  AUDIO_BITRATES,
  CATEGORIES,
  FORMATS_BY_CATEGORY,
  VIDEO_QUALITIES,
  detectYtdlpSite,
  getExtensionFromUrl,
  isScannableUrl,
} from '../shared/constants.js';
import {
  convertAudioBlobToWav,
  convertImageBlob,
  filenameFromUrl,
  formatBytes,
  formatDuration,
  htmlToMarkdown,
  sanitizeFilename,
  tableDataToCsv,
  tableDataToJson,
} from '../shared/converters.js';

const CATEGORY_ICONS = {
  video: '▶',
  audio: '♫',
  image: '🖼',
  text: '¶',
  document: '📄',
};

const state = {
  activeTabId: null,
  page: null,
  items: { video: [], audio: [], image: [], text: [], document: [] },
  sniffed: [],
  currentView: 'home', // 'home' | 'category' | 'downloads'
  previousView: 'home',
  currentCategory: 'image',
  selectedIds: new Set(),
  filterQuery: '',
  pickerActive: false,
  companion: { connected: false, ytdlp: null, ffmpeg: null },
  gateLocked: false,
  gatePollTimer: null,
  ytMode: 'video',
  spotlightUrl: '',
  updateInfo: null,
  downloads: [],
  toastTimer: null,
};

const SPLASH_DURATION_MS = 3500;

const els = {
  splashScreen: document.getElementById('splash-screen'),
  splashProgressFill: document.getElementById('splash-progress-fill'),
  splashStatus: document.getElementById('splash-status'),
  splashVersion: document.getElementById('splash-version'),
  headerActions: document.getElementById('header-actions'),
  companionStrip: document.getElementById('companion-strip'),
  companionGate: document.getElementById('companion-gate'),
  gateHeading: document.getElementById('gate-heading'),
  gateDesc: document.getElementById('gate-desc'),
  btnGateDownloadSetup: document.getElementById('btn-gate-download-setup'),
  btnGateRecheck: document.getElementById('btn-gate-recheck'),
  btnGateCopyCmd: document.getElementById('btn-gate-copy-cmd'),
  gatePollStatus: document.getElementById('gate-poll-status'),
  appMain: document.querySelector('.app-main'),
  btnRescan: document.getElementById('btn-rescan'),
  btnDownloadsTab: document.getElementById('btn-downloads-tab'),
  downloadsBadge: document.getElementById('downloads-badge'),
  updateBanner: document.getElementById('update-banner'),
  updateTitle: document.getElementById('update-title'),
  updateSubtitle: document.getElementById('update-subtitle'),
  btnDownloadUpdate: document.getElementById('btn-download-update'),
  btnToggleUpdateHelp: document.getElementById('btn-toggle-update-help'),
  btnDismissUpdate: document.getElementById('btn-dismiss-update'),
  updateHelpBox: document.getElementById('update-help-box'),
  btnCompanionStatus: document.getElementById('btn-companion-status'),
  companionLabel: document.getElementById('companion-label'),
  companionSetupCard: document.getElementById('companion-setup-card'),
  btnCloseSetup: document.getElementById('btn-close-setup'),
  btnRecheckCompanion: document.getElementById('btn-recheck-companion'),
  btnCopySetupCmd: document.getElementById('btn-copy-setup-cmd'),
  quickUrlForm: document.getElementById('quick-url-form'),
  quickUrlInput: document.getElementById('quick-url-input'),
  toastBar: document.getElementById('toast-bar'),
  viewHome: document.getElementById('view-home'),
  viewCategory: document.getElementById('view-category'),
  viewDownloads: document.getElementById('view-downloads'),
  pageTitle: document.getElementById('page-title'),
  pageUrl: document.getElementById('page-url'),
  scanStatusPill: document.getElementById('scan-status-pill'),
  restrictedNotice: document.getElementById('restricted-notice'),
  restrictedMessage: document.getElementById('restricted-message'),
  ytdlpSpotlight: document.getElementById('ytdlp-spotlight'),
  ytdlpSiteBadge: document.getElementById('ytdlp-site-badge'),
  ytdlpDuration: document.getElementById('ytdlp-duration'),
  ytdlpThumb: document.getElementById('ytdlp-thumb'),
  ytdlpVideoTitle: document.getElementById('ytdlp-video-title'),
  ytdlpUploader: document.getElementById('ytdlp-uploader'),
  ytdlpFormat: document.getElementById('ytdlp-format'),
  ytdlpQuality: document.getElementById('ytdlp-quality'),
  ytdlpQualityLabel: document.getElementById('ytdlp-quality-label'),
  btnYtdlpDownload: document.getElementById('btn-ytdlp-download'),
  categoryGrid: document.getElementById('category-grid'),
  btnExportScreenshot: document.getElementById('btn-export-screenshot'),
  screenshotFormat: document.getElementById('screenshot-format'),
  btnExportPageMd: document.getElementById('btn-export-page-md'),
  btnExportPageTxt: document.getElementById('btn-export-page-txt'),
  btnExportPageHtml: document.getElementById('btn-export-page-html'),
  btnBackHome: document.getElementById('btn-back-home'),
  catTitle: document.getElementById('cat-title'),
  catCount: document.getElementById('cat-count'),
  btnTogglePicker: document.getElementById('btn-toggle-picker'),
  pickerBtnLabel: document.getElementById('picker-btn-label'),
  pickerHelpText: document.getElementById('picker-help-text'),
  itemFilterInput: document.getElementById('item-filter-input'),
  btnSelectAll: document.getElementById('btn-select-all'),
  btnDeselectAll: document.getElementById('btn-deselect-all'),
  itemsList: document.getElementById('items-list'),
  categoryFormatSelect: document.getElementById('category-format-select'),
  categoryQualityWrap: document.getElementById('category-quality-wrap'),
  categoryQualityLabel: document.getElementById('category-quality-label'),
  categoryQualitySelect: document.getElementById('category-quality-select'),
  formatHelperNote: document.getElementById('format-helper-note'),
  btnDownloadSelected: document.getElementById('btn-download-selected'),
  btnBackFromDownloads: document.getElementById('btn-back-from-downloads'),
  btnRefreshDownloads: document.getElementById('btn-refresh-downloads'),
  downloadsList: document.getElementById('downloads-list'),
  footerVersion: document.getElementById('footer-version'),
  btnCheckUpdates: document.getElementById('btn-check-updates'),
};

function sendBg(msg) {
  return chrome.runtime.sendMessage(msg);
}

function showToast(text, isError = false) {
  if (state.toastTimer) clearTimeout(state.toastTimer);
  els.toastBar.textContent = text;
  els.toastBar.classList.toggle('toast-error', isError);
  els.toastBar.classList.remove('hidden');
  state.toastTimer = setTimeout(() => {
    els.toastBar.classList.add('hidden');
  }, 4200);
}

function setView(viewName) {
  if (viewName === 'downloads' && state.currentView !== 'downloads') {
    state.previousView = state.currentView;
  }
  state.currentView = viewName;
  els.viewHome.classList.toggle('hidden', viewName !== 'home');
  els.viewCategory.classList.toggle('hidden', viewName !== 'category');
  els.viewDownloads.classList.toggle('hidden', viewName !== 'downloads');

  if (viewName !== 'category' && state.pickerActive) {
    stopPicker();
  }
  if (viewName === 'downloads') {
    refreshDownloads();
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read converted file data'));
    reader.readAsDataURL(blob);
  });
}

async function downloadBlobDirectly(blob, filename) {
  const dataUrl = await blobToDataUrl(blob);
  const resp = await sendBg({
    type: 'DOWNLOAD_URL',
    url: dataUrl,
    filename,
  });
  if (!resp?.ok) throw new Error(resp?.error || 'Download failed');
  return resp;
}

async function downloadTextDirectly(content, mime, filename) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  return downloadBlobDirectly(blob, filename);
}

async function checkUpdates(force = false) {
  try {
    const res = await sendBg({ type: 'CHECK_UPDATE', force });
    state.updateInfo = res;
    if (res?.status === 'update_available') {
      els.updateTitle.textContent = `Update available: v${res.currentVersion} → v${res.latestVersion}`;
      els.updateSubtitle.textContent = 'New release ready on GitHub.';
      els.updateBanner.classList.remove('hidden');
    } else if (force) {
      if (res?.status === 'up_to_date') {
        showToast(res.note || `AltDownloader v${res.currentVersion} is up to date.`);
      } else if (res?.status === 'error') {
        showToast(`Update check note: ${res.message}`, true);
      }
    }
  } catch (err) {
    if (force) showToast(err.message || 'Could not check updates', true);
  }
}

function isCompanionReady() {
  return Boolean(state.companion?.connected && state.companion?.ytdlp?.available);
}

function setGateLocked(locked) {
  state.gateLocked = locked;
  els.companionGate.classList.toggle('hidden', !locked);
  els.companionStrip.classList.toggle('hidden', locked);
  els.quickUrlForm.classList.toggle('hidden', locked);
  els.appMain.classList.toggle('hidden', locked);
  els.headerActions.classList.toggle('hidden', locked);
  if (locked) {
    els.companionSetupCard.classList.add('hidden');
  }
}

function stopGatePolling() {
  if (state.gatePollTimer) {
    clearInterval(state.gatePollTimer);
    state.gatePollTimer = null;
  }
}

function startGatePolling() {
  if (state.gatePollTimer) return;
  state.gatePollTimer = setInterval(async () => {
    if (!state.gateLocked) {
      stopGatePolling();
      return;
    }
    await checkCompanion();
    if (isCompanionReady()) {
      await applyCompanionGate(true);
    }
  }, 2500);
}

async function applyCompanionGate(announceUnlock = false) {
  if (isCompanionReady()) {
    const wasLocked = state.gateLocked;
    stopGatePolling();
    setGateLocked(false);
    if (wasLocked && announceUnlock) {
      showToast('yt-dlp companion connected! Ready to download.');
    }
    await scanActiveTab();
    return true;
  }

  setGateLocked(true);
  if (state.companion?.connected && !state.companion?.ytdlp?.available) {
    els.gateHeading.textContent = 'Finish Installing yt-dlp';
    els.gateDesc.textContent =
      'The companion host responded, but yt-dlp was not found yet. Run the 1-click setup script to install yt-dlp automatically.';
  } else {
    els.gateHeading.textContent = 'Enable yt-dlp Companion to Continue';
    els.gateDesc.textContent =
      'AltDownloader checks on startup that its local yt-dlp companion is enabled so YouTube, streams, and conversions work everywhere.';
  }
  startGatePolling();
  return false;
}

async function downloadStandaloneSetupBat() {
  try {
    const hostUrl = chrome.runtime.getURL('companion/altdownloader_host.py');
    const resp = await fetch(hostUrl);
    if (!resp.ok) throw new Error('Could not read companion host script');
    const hostText = await resp.text();
    const bytes = new TextEncoder().encode(hostText);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    const hostB64 = btoa(bin);
    const extId = chrome.runtime.id;

    const batLines = [
      '@echo off',
      'setlocal EnableExtensions EnableDelayedExpansion',
      'echo ==================================================',
      'echo   AltDownloader 1-Click Companion Setup',
      'echo   Built by Jall Fiel',
      'echo ==================================================',
      'echo.',
      'set "INST_DIR=%LOCALAPPDATA%\\AltDownloader\\companion"',
      'if not exist "%INST_DIR%" mkdir "%INST_DIR%"',
      'set "HOST_PY=%INST_DIR%\\altdownloader_host.py"',
      'set "RUN_BAT=%INST_DIR%\\run_host.bat"',
      'set "MANIFEST_JSON=%INST_DIR%\\com.jallfiel.altdownloader.json"',
      `set "EXT_ID=${extId}"`,
      '',
      'call :FindPython',
      'if not defined PYTHON_EXE (',
      '  echo [INFO] Installing Python 3.12 via winget...',
      '  where winget >nul 2>&1',
      '  if %ERRORLEVEL%==0 (',
      '    winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements',
      '    call :FindPython',
      '  )',
      ')',
      'if not defined PYTHON_EXE (',
      '  echo [ERROR] Python 3.8+ is required. Install from https://www.python.org/downloads/ and re-run.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo [OK] Python: "%PYTHON_EXE%"',
      '',
      `set "HOST_B64=${hostB64}"`,
      '"%PYTHON_EXE%" -c "import base64, os, pathlib, sys; pathlib.Path(sys.argv[1]).write_bytes(base64.b64decode(os.environ[\'HOST_B64\']))" "%HOST_PY%"',
      'if %ERRORLEVEL% NEQ 0 (',
      '  echo [ERROR] Failed writing companion host.',
      '  pause',
      '  exit /b 1',
      ')',
      '',
      'where yt-dlp >nul 2>&1 || "%PYTHON_EXE%" -m yt_dlp --version >nul 2>&1 || (',
      '  echo [INFO] Installing yt-dlp...',
      '  "%PYTHON_EXE%" -m pip install -U yt-dlp || (',
      '    if not exist "%INST_DIR%\\bin" mkdir "%INST_DIR%\\bin"',
      '    powershell -NoProfile -Command "Invoke-WebRequest -Uri \'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe\' -OutFile \'%INST_DIR%\\bin\\yt-dlp.exe\'"',
      '  )',
      ')',
      'echo [OK] yt-dlp ready.',
      '',
      'where ffmpeg >nul 2>&1 || if not exist "%LOCALAPPDATA%\\Microsoft\\WinGet\\Links\\ffmpeg.exe" if not exist "C:\\ffmpeg\\bin\\ffmpeg.exe" (',
      '  where winget >nul 2>&1 && (',
      '    echo [INFO] Installing ffmpeg via winget...',
      '    winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements',
      '  )',
      ')',
      '',
      '(',
      '  echo @echo off',
      '  echo "%PYTHON_EXE%" -u "%HOST_PY%" %%*',
      ') > "%RUN_BAT%"',
      '',
      '"%PYTHON_EXE%" -c "import json, pathlib, sys; pathlib.Path(sys.argv[1]).write_text(json.dumps({\'name\': \'com.jallfiel.altdownloader\', \'description\': \'AltDownloader Native Messaging Companion\', \'path\': sys.argv[2], \'type\': \'stdio\', \'allowed_origins\': [f\'chrome-extension://{sys.argv[3]}/\']}, indent=2), encoding=\'utf-8\')" "%MANIFEST_JSON%" "%RUN_BAT%" "%EXT_ID%"',
      'reg add "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul',
      'reg add "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul',
      'reg add "HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul',
      '',
      '"%PYTHON_EXE%" -c "import struct, subprocess, json, sys; p=subprocess.Popen([sys.argv[1]],stdin=subprocess.PIPE,stdout=subprocess.PIPE); m=json.dumps({\'action\':\'ping\',\'requestId\':\'ok\'}).encode(); p.stdin.write(struct.pack(\'<I\',len(m))+m); p.stdin.flush(); l=struct.unpack(\'<I\',p.stdout.read(4))[0]; print(\'[TEST]\', p.stdout.read(l).decode()); p.terminate()" "%RUN_BAT%"',
      'echo.',
      'echo Setup complete! Switch back to Chrome — AltDownloader will unlock automatically.',
      'pause',
      'exit /b 0',
      '',
      ':FindPython',
      'set "PYTHON_EXE="',
      'for /f "delims=" %%P in (\'where python 2^>nul\') do (',
      '  if not defined PYTHON_EXE (',
      '    echo "%%P" | findstr /I "WindowsApps" >nul',
      '    if errorlevel 1 (',
      '      "%%P" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1',
      '      if !ERRORLEVEL!==0 set "PYTHON_EXE=%%P"',
      '    )',
      '  )',
      ')',
      'if not defined PYTHON_EXE for /f "delims=" %%P in (\'py -3 -c "import sys; print(sys.executable)" 2^>nul\') do (',
      '  if not defined PYTHON_EXE (',
      '    "%%P" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1',
      '    if !ERRORLEVEL!==0 set "PYTHON_EXE=%%P"',
      '  )',
      ')',
      'for %%D in (313 312 311 310 39) do (',
      '  if not defined PYTHON_EXE if exist "%LOCALAPPDATA%\\Programs\\Python\\Python%%D\\python.exe" (',
      '    "%LOCALAPPDATA%\\Programs\\Python\\Python%%D\\python.exe" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1',
      '    if !ERRORLEVEL!==0 set "PYTHON_EXE=%LOCALAPPDATA%\\Programs\\Python\\Python%%D\\python.exe"',
      '  )',
      ')',
      'goto :eof',
    ].join('\r\n');

    const dlResp = await downloadTextDirectly(batLines, 'text/plain', 'AltDownloader-Setup.bat');
    if (typeof dlResp?.downloadId === 'number') {
      await sendBg({ type: 'SHOW_IN_FOLDER', chromeDownloadId: dlResp.downloadId });
    }
    els.gatePollStatus.textContent = 'Downloaded AltDownloader-Setup.bat — double-click it, then return here!';
    showToast('Saved AltDownloader-Setup.bat to Downloads/ — double-click to finish setup!');
  } catch (err) {
    showToast(err?.message || 'Could not generate setup file', true);
  }
}

async function checkCompanion() {
  els.btnCompanionStatus.className = 'companion-pill companion-checking';
  els.companionLabel.textContent = 'Checking yt-dlp companion…';

  const res = await sendBg({ type: 'COMPANION_PING' });
  state.companion = res || { connected: false };

  if (res?.connected && res?.ytdlp?.available) {
    els.btnCompanionStatus.className = 'companion-pill companion-ready';
    const ffNote = res.ffmpeg?.available ? ' + ffmpeg' : ' (no ffmpeg)';
    els.companionLabel.textContent = `yt-dlp ${res.ytdlp.version || 'ready'}${ffNote}`;
    els.companionSetupCard.classList.add('hidden');
  } else if (res?.connected && !res?.ytdlp?.available) {
    els.btnCompanionStatus.className = 'companion-pill companion-missing';
    els.companionLabel.textContent = 'Companion connected (install yt-dlp)';
  } else {
    els.btnCompanionStatus.className = 'companion-pill companion-missing';
    els.companionLabel.textContent = 'Enable YouTube / yt-dlp';
  }
}

function getMergedItemsForCategory(cat) {
  const domItems = state.items[cat] || [];
  const seenUrls = new Set(domItems.map((i) => i.url).filter(Boolean));
  const sniffedMatches = (state.sniffed || []).filter((s) => s.category === cat && !seenUrls.has(s.url));
  return [...domItems, ...sniffedMatches];
}

function renderCategoryCards() {
  els.categoryGrid.textContent = '';
  for (const cat of CATEGORIES) {
    const list = getMergedItemsForCategory(cat.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cat-card';
    btn.dataset.category = cat.id;

    const top = document.createElement('div');
    top.className = 'cat-card-top';

    const icon = document.createElement('span');
    icon.className = 'cat-icon';
    icon.textContent = CATEGORY_ICONS[cat.id] || '•';

    const badge = document.createElement('span');
    badge.className = `cat-badge${list.length > 0 ? ' has-items' : ''}`;
    badge.textContent = String(list.length);

    top.appendChild(icon);
    top.appendChild(badge);

    const name = document.createElement('div');
    name.className = 'cat-card-name';
    name.textContent = cat.label;

    const desc = document.createElement('div');
    desc.className = 'cat-card-desc';
    desc.textContent = cat.description;

    btn.appendChild(top);
    btn.appendChild(name);
    btn.appendChild(desc);

    btn.addEventListener('click', () => openCategory(cat.id));
    els.categoryGrid.appendChild(btn);
  }
}

function renderSpotlightControls() {
  const isAudio = state.ytMode === 'audio';
  document.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.ytmode === state.ytMode);
  });

  const formats = isAudio
    ? FORMATS_BY_CATEGORY.audio.filter((f) => f.value !== 'original')
    : FORMATS_BY_CATEGORY.video.filter((f) => f.value !== 'original');

  els.ytdlpFormat.textContent = '';
  for (const f of formats) {
    const opt = document.createElement('option');
    opt.value = f.value;
    opt.textContent = f.label;
    els.ytdlpFormat.appendChild(opt);
  }

  els.ytdlpQuality.textContent = '';
  if (isAudio) {
    els.ytdlpQualityLabel.textContent = 'Bitrate';
    for (const q of AUDIO_BITRATES) {
      const opt = document.createElement('option');
      opt.value = q.value;
      opt.textContent = q.label;
      els.ytdlpQuality.appendChild(opt);
    }
    els.ytdlpQuality.value = '192';
  } else {
    els.ytdlpQualityLabel.textContent = 'Quality';
    for (const q of VIDEO_QUALITIES) {
      const opt = document.createElement('option');
      opt.value = q.value;
      opt.textContent = q.label;
      els.ytdlpQuality.appendChild(opt);
    }
  }
}

async function showYtdlpSpotlight(url, siteName, fallbackTitle) {
  state.spotlightUrl = url;
  els.ytdlpSpotlight.classList.remove('hidden');
  els.ytdlpSiteBadge.textContent = `${siteName || 'Media'} • yt-dlp`;
  els.ytdlpVideoTitle.textContent = fallbackTitle || url;
  els.ytdlpUploader.textContent = state.companion.connected
    ? 'Fetching available qualities…'
    : 'Run companion setup to enable yt-dlp downloads';
  els.ytdlpDuration.textContent = '';
  els.ytdlpThumb.classList.add('hidden');
  renderSpotlightControls();

  if (!state.companion.connected || !state.companion.ytdlp?.available) return;

  try {
    const probe = await sendBg({ type: 'YTDLP_PROBE', url });
    if (probe?.ok && state.spotlightUrl === url) {
      els.ytdlpVideoTitle.textContent = probe.title || fallbackTitle || url;
      els.ytdlpUploader.textContent = probe.uploader || siteName || '';
      els.ytdlpDuration.textContent = probe.duration ? formatDuration(probe.duration) : '';
      if (probe.thumbnail) {
        els.ytdlpThumb.src = probe.thumbnail;
        els.ytdlpThumb.classList.remove('hidden');
      }
    }
  } catch {
    els.ytdlpUploader.textContent = 'Ready to download via yt-dlp';
  }
}

async function scanActiveTab() {
  els.scanStatusPill.textContent = 'Scanning…';
  els.restrictedNotice.classList.add('hidden');
  els.ytdlpSpotlight.classList.add('hidden');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    state.activeTabId = tab.id;
    els.pageTitle.textContent = tab.title || 'Untitled Tab';
    els.pageUrl.textContent = tab.url || '';

    if (!isScannableUrl(tab.url)) {
      state.page = { url: tab.url || '', title: tab.title || '', isYtdlpSite: false };
      state.items = { video: [], audio: [], image: [], text: [], document: [] };
      state.sniffed = [];
      els.scanStatusPill.textContent = 'Protected';
      els.restrictedNotice.classList.remove('hidden');
      renderCategoryCards();
      return;
    }

    const res = await sendBg({ type: 'INJECT_AND_SCAN', tabId: tab.id });
    if (!res?.ok || !res.scan?.ok) {
      throw new Error(res?.error || res?.scan?.error || 'Could not scan page');
    }

    state.page = res.scan.page;
    state.items = res.scan.items || { video: [], audio: [], image: [], text: [], document: [] };
    state.sniffed = res.sniffed || [];
    els.scanStatusPill.textContent = 'Ready';

    if (state.page?.isYtdlpSite) {
      showYtdlpSpotlight(state.page.url, state.page.ytdlpSiteName, state.page.title);
    }

    renderCategoryCards();
    if (state.currentView === 'category') {
      renderCategoryItems();
    }
  } catch (err) {
    els.scanStatusPill.textContent = 'Notice';
    els.restrictedNotice.classList.remove('hidden');
    els.restrictedMessage.textContent = err?.message || 'Unable to scan this page.';
    renderCategoryCards();
  }
}

function openCategory(catId) {
  state.currentCategory = catId;
  state.selectedIds.clear();
  state.filterQuery = '';
  els.itemFilterInput.value = '';

  const catObj = CATEGORIES.find((c) => c.id === catId);
  els.catTitle.textContent = catObj?.label || catId;

  const pickerHints = {
    text: 'Click any text block or table on the page! Use ↑ / ↓ arrows to resize the green box.',
    image: 'Click any highlighted image, SVG, or canvas directly on the website.',
    video: 'Click any video player or video link directly on the website.',
    audio: 'Click any audio player or audio link directly on the website.',
    document: 'Click any downloadable file or PDF link directly on the website.',
  };
  els.pickerHelpText.textContent = pickerHints[catId] || 'Click highlighted items on the page.';

  populateCategoryFormatSelect();
  renderCategoryItems();
  setView('category');
}

function populateCategoryFormatSelect() {
  const cat = state.currentCategory;
  const formats = FORMATS_BY_CATEGORY[cat] || [{ value: 'original', label: 'Original File' }];
  els.categoryFormatSelect.textContent = '';

  for (const fmt of formats) {
    const opt = document.createElement('option');
    opt.value = fmt.value;
    opt.textContent = fmt.label;
    els.categoryFormatSelect.appendChild(opt);
  }

  updateFormatHelperAndQuality();
}

function updateFormatHelperAndQuality() {
  const cat = state.currentCategory;
  const fmt = els.categoryFormatSelect.value;
  const items = getMergedItemsForCategory(cat).filter((i) => state.selectedIds.has(i.id));
  const hasYtdlpItem = items.some((i) => i.requiresYtdlp);

  // Quality/Bitrate dropdown for video/audio when yt-dlp items or transcoding is chosen
  if (cat === 'video' && (hasYtdlpItem || fmt !== 'original')) {
    els.categoryQualityWrap.classList.remove('hidden');
    els.categoryQualityLabel.textContent = 'Quality';
    els.categoryQualitySelect.textContent = '';
    for (const q of VIDEO_QUALITIES) {
      const o = document.createElement('option');
      o.value = q.value;
      o.textContent = q.label;
      els.categoryQualitySelect.appendChild(o);
    }
  } else if (cat === 'audio' && fmt !== 'original' && fmt !== 'wav') {
    els.categoryQualityWrap.classList.remove('hidden');
    els.categoryQualityLabel.textContent = 'Bitrate';
    els.categoryQualitySelect.textContent = '';
    for (const b of AUDIO_BITRATES) {
      const o = document.createElement('option');
      o.value = b.value;
      o.textContent = b.label;
      els.categoryQualitySelect.appendChild(o);
    }
    els.categoryQualitySelect.value = '192';
  } else {
    els.categoryQualityWrap.classList.add('hidden');
  }

  let note = '';
  if (cat === 'image' && fmt === 'svg') {
    note = 'SVG format applies to vector/SVG sources; raster photos will export as PNG.';
  } else if (cat === 'text' && fmt === 'csv') {
    note = 'CSV produces spreadsheet-ready tables; non-table text exports as quoted lines.';
  } else if ((cat === 'video' || (cat === 'audio' && fmt !== 'wav')) && fmt !== 'original' && !state.companion.connected) {
    note = 'Tip: Transcoding & YouTube streams use the yt-dlp companion; direct matching files still download natively.';
  }

  if (note) {
    els.formatHelperNote.textContent = note;
    els.formatHelperNote.classList.remove('hidden');
  } else {
    els.formatHelperNote.classList.add('hidden');
  }
}

function renderCategoryItems() {
  const all = getMergedItemsForCategory(state.currentCategory);
  const query = state.filterQuery.trim().toLowerCase();
  const filtered = query
    ? all.filter((item) =>
        `${item.title || ''} ${item.filename || ''} ${item.badge || ''} ${item.preview || ''}`
          .toLowerCase()
          .includes(query)
      )
    : all;

  els.catCount.textContent = `${all.length} item${all.length === 1 ? '' : 's'}`;
  els.itemsList.textContent = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = all.length === 0
      ? 'No items found in this category on the current page. Try "Pick on Page" for text/regions or Rescan.'
      : 'No items match your filter.';
    els.itemsList.appendChild(empty);
  } else {
    for (const item of filtered) {
      const isSelected = state.selectedIds.has(item.id);
      const row = document.createElement('div');
      row.className = `item-row${isSelected ? ' selected' : ''}`;
      row.dataset.itemId = item.id;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'item-check';
      cb.checked = isSelected;
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('change', () => toggleItemSelection(item.id, cb.checked));
      row.appendChild(cb);

      if (state.currentCategory === 'image' && (item.previewUrl || item.url)) {
        const img = document.createElement('img');
        img.className = 'item-thumb';
        img.src = item.previewUrl || item.url;
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => img.classList.add('hidden');
        row.appendChild(img);
      } else {
        const iconBox = document.createElement('div');
        iconBox.className = 'item-icon-box';
        iconBox.textContent = (item.ext || item.textKind || state.currentCategory).slice(0, 4);
        row.appendChild(iconBox);
      }

      const body = document.createElement('div');
      body.className = 'item-body';

      const title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = item.title || item.filename || 'Untitled';
      body.appendChild(title);

      const meta = document.createElement('div');
      meta.className = 'item-meta';
      if (item.badge) {
        const tag = document.createElement('span');
        tag.className = 'item-tag';
        tag.textContent = item.badge;
        meta.appendChild(tag);
      }
      const extraParts = [];
      if (item.dimensions) extraParts.push(item.dimensions);
      if (item.sizeBytes) extraParts.push(formatBytes(item.sizeBytes));
      if (item.duration) extraParts.push(formatDuration(item.duration));
      if (extraParts.length > 0) {
        const span = document.createElement('span');
        span.textContent = extraParts.join(' • ');
        meta.appendChild(span);
      }
      body.appendChild(meta);
      row.appendChild(body);

      if (item.hasElement) {
        const locBtn = document.createElement('button');
        locBtn.type = 'button';
        locBtn.className = 'item-locate-btn';
        locBtn.title = 'Locate & highlight on page';
        locBtn.textContent = '⌖';
        locBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          sendBg({ type: 'HIGHLIGHT_ITEM', tabId: state.activeTabId, altId: item.id });
        });
        row.appendChild(locBtn);
      }

      row.addEventListener('click', () => toggleItemSelection(item.id, !state.selectedIds.has(item.id)));
      els.itemsList.appendChild(row);
    }
  }

  updateDownloadButton();
  updateFormatHelperAndQuality();
}

function toggleItemSelection(id, selected) {
  if (selected) {
    state.selectedIds.add(id);
  } else {
    state.selectedIds.delete(id);
  }
  const row = els.itemsList.querySelector(`[data-item-id="${CSS.escape(id)}"]`);
  if (row) {
    row.classList.toggle('selected', selected);
    const cb = row.querySelector('.item-check');
    if (cb) cb.checked = selected;
  }
  updateDownloadButton();
  updateFormatHelperAndQuality();
}

function updateDownloadButton() {
  const count = state.selectedIds.size;
  els.btnDownloadSelected.disabled = count === 0;
  els.btnDownloadSelected.textContent = `Download (${count}) to Downloads/`;
}

async function startPicker() {
  if (!state.activeTabId || !isScannableUrl(state.page?.url)) {
    showToast('Open a regular website tab first to use the Bounding-Box Picker.', true);
    return;
  }
  const res = await sendBg({
    type: 'START_PICKER',
    tabId: state.activeTabId,
    category: state.currentCategory,
    selectedIds: Array.from(state.selectedIds),
  });
  if (res?.ok) {
    state.pickerActive = true;
    els.btnTogglePicker.classList.add('active');
    els.pickerBtnLabel.textContent = 'Picking on Page… (Click Done on page)';
  } else {
    showToast(res?.error || 'Could not start picker on this page.', true);
  }
}

async function stopPicker() {
  state.pickerActive = false;
  els.btnTogglePicker.classList.remove('active');
  els.pickerBtnLabel.textContent = 'Pick on Page (Bounding Box)';
  if (state.activeTabId) {
    await sendBg({ type: 'STOP_PICKER', tabId: state.activeTabId });
  }
}

async function fetchUrlAsBlob(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching media`);
  return resp.blob();
}

async function downloadImageItem(item, targetFmt) {
  const baseName = item.filename || item.title || 'image';

  if (item.isInlineSvg) {
    const extracted = await sendBg({
      type: 'EXTRACT_ELEMENT_DATA',
      tabId: state.activeTabId,
      altId: item.id,
    });
    if (!extracted?.ok) throw new Error(extracted?.error || 'Failed to extract SVG');
    const svgBlob = new Blob([extracted.svgString], { type: 'image/svg+xml;charset=utf-8' });
    if (targetFmt === 'original' || targetFmt === 'svg') {
      return downloadBlobDirectly(svgBlob, sanitizeFilename(baseName, 'svg'));
    }
    const converted = await convertImageBlob(svgBlob, targetFmt);
    return downloadBlobDirectly(converted, sanitizeFilename(baseName, targetFmt));
  }

  if (item.isCanvas) {
    const extracted = await sendBg({
      type: 'EXTRACT_ELEMENT_DATA',
      tabId: state.activeTabId,
      altId: item.id,
    });
    if (!extracted?.ok) throw new Error(extracted?.error || 'Failed to export canvas');
    const finalFmt = targetFmt === 'original' || targetFmt === 'svg' ? 'png' : targetFmt;
    if (finalFmt === 'png') {
      const resp = await sendBg({
        type: 'DOWNLOAD_URL',
        url: extracted.dataUrl,
        filename: sanitizeFilename(baseName, 'png'),
      });
      if (!resp?.ok) throw new Error(resp?.error || 'Canvas download failed');
      return resp;
    }
    const blob = await fetchUrlAsBlob(extracted.dataUrl);
    const converted = await convertImageBlob(blob, finalFmt);
    return downloadBlobDirectly(converted, sanitizeFilename(baseName, finalFmt));
  }

  const srcExt = (item.ext || getExtensionFromUrl(item.url) || 'png').toLowerCase();
  const normalizedSrc = srcExt === 'jpeg' ? 'jpg' : srcExt;
  if (targetFmt === 'original' || (targetFmt === 'svg' && normalizedSrc !== 'svg') || targetFmt === normalizedSrc) {
    const fallbackExt = targetFmt === 'svg' && normalizedSrc !== 'svg' ? 'png' : normalizedSrc;
    if (targetFmt === 'svg' && normalizedSrc !== 'svg') {
      const blob = await fetchUrlAsBlob(item.url);
      const converted = await convertImageBlob(blob, 'png');
      return downloadBlobDirectly(converted, sanitizeFilename(baseName, 'png'));
    }
    const resp = await sendBg({
      type: 'DOWNLOAD_URL',
      url: item.url,
      filename: sanitizeFilename(baseName, fallbackExt),
    });
    if (!resp?.ok) throw new Error(resp?.error || 'Image download failed');
    return resp;
  }

  const blob = await fetchUrlAsBlob(item.url);
  const converted = await convertImageBlob(blob, targetFmt);
  return downloadBlobDirectly(converted, sanitizeFilename(baseName, targetFmt));
}

function buildHtmlDocument(title, innerHtml) {
  const safeTitle = String(title || 'Export').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${safeTitle}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 880px; margin: 32px auto; padding: 0 20px; line-height: 1.6; color: #111827; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; }
  pre { background: #f3f4f6; padding: 12px; border-radius: 6px; overflow-x: auto; }
</style>
</head>
<body>
${innerHtml}
</body>
</html>`;
}

async function downloadTextItem(item, targetFmt) {
  const extracted = await sendBg({
    type: 'EXTRACT_ELEMENT_DATA',
    tabId: state.activeTabId,
    altId: item.id,
  });
  if (!extracted?.ok) throw new Error(extracted?.error || 'Could not extract text from page');

  const baseName = item.filename || item.title || 'extracted_text';
  const fmt = targetFmt || 'txt';

  if (fmt === 'txt') {
    return downloadTextDirectly(extracted.text || '', 'text/plain', sanitizeFilename(baseName, 'txt'));
  }
  if (fmt === 'md') {
    const md = extracted.isTable && extracted.tableRows
      ? htmlToMarkdown(null, extracted.tableRows)
      : htmlToMarkdown(extracted.html || extracted.text || '');
    return downloadTextDirectly(md || extracted.text || '', 'text/markdown', sanitizeFilename(baseName, 'md'));
  }
  if (fmt === 'html') {
    const doc = buildHtmlDocument(item.title, extracted.html || `<p>${extracted.text || ''}</p>`);
    return downloadTextDirectly(doc, 'text/html', sanitizeFilename(baseName, 'html'));
  }
  if (fmt === 'csv') {
    const rows = extracted.tableRows && extracted.tableRows.length > 0
      ? extracted.tableRows
      : (extracted.text || '').split(/\r?\n/).filter(Boolean).map((line) => [line]);
    return downloadTextDirectly(tableDataToCsv(rows), 'text/csv', sanitizeFilename(baseName, 'csv'));
  }
  if (fmt === 'json') {
    const jsonText = extracted.tableRows && extracted.tableRows.length > 0
      ? tableDataToJson(extracted.tableRows)
      : JSON.stringify(
          {
            title: item.title,
            url: state.page?.url || '',
            extractedAt: new Date().toISOString(),
            text: extracted.text || '',
          },
          null,
          2
        );
    return downloadTextDirectly(jsonText, 'application/json', sanitizeFilename(baseName, 'json'));
  }
}

async function downloadMediaOrFileItem(item, cat, targetFmt) {
  const srcExt = (item.ext || getExtensionFromUrl(item.url) || '').toLowerCase();
  const baseName = item.filename || item.title || 'download';

  // Direct WAV conversion in-browser for standard downloadable audio files when companion isn't needed
  if (cat === 'audio' && targetFmt === 'wav' && !item.requiresYtdlp && !item.isStream && srcExt !== 'wav') {
    if (!state.companion.connected || !state.companion.ffmpeg?.available) {
      const blob = await fetchUrlAsBlob(item.url);
      const wavBlob = await convertAudioBlobToWav(blob);
      return downloadBlobDirectly(wavBlob, sanitizeFilename(baseName, 'wav'));
    }
  }

  const needsCompanion =
    item.requiresYtdlp ||
    item.isStream ||
    (cat === 'video' && targetFmt !== 'original' && targetFmt !== srcExt) ||
    (cat === 'audio' && targetFmt !== 'original' && targetFmt !== srcExt);

  if (needsCompanion) {
    if (!state.companion.connected || !state.companion.ytdlp?.available) {
      if (!item.requiresYtdlp && !item.isStream && item.url && item.url.startsWith('http')) {
        // Fallback to direct original file download instead of failing silently
        const resp = await sendBg({
          type: 'DOWNLOAD_URL',
          url: item.url,
          filename: sanitizeFilename(baseName, srcExt || undefined),
        });
        if (!resp?.ok) throw new Error(resp?.error || 'Download failed');
        showToast('Companion not installed — saved in original format.');
        return resp;
      }
      els.companionSetupCard.classList.remove('hidden');
      throw new Error('This stream requires the yt-dlp companion. Follow the setup card above.');
    }

    const res = await sendBg({
      type: 'YTDLP_DOWNLOAD',
      url: item.url,
      title: item.title || baseName,
      filename: sanitizeFilename(baseName).replace(/\.[^.]+$/, ''),
      mediaType: cat === 'audio' ? 'audio' : 'video',
      format: targetFmt === 'original' ? (cat === 'audio' ? 'mp3' : 'mp4') : targetFmt,
      quality: cat === 'video' ? els.categoryQualitySelect.value || 'best' : 'best',
      audioBitrate: cat === 'audio' ? els.categoryQualitySelect.value || '192' : '192',
    });
    if (!res?.ok) throw new Error(res?.error || 'yt-dlp failed to start');
    return res;
  }

  const resp = await sendBg({
    type: 'DOWNLOAD_URL',
    url: item.url,
    filename: sanitizeFilename(baseName, srcExt || undefined),
  });
  if (!resp?.ok) throw new Error(resp?.error || 'Download failed');
  return resp;
}

async function handleDownloadSelected() {
  const cat = state.currentCategory;
  const fmt = els.categoryFormatSelect.value;
  const all = getMergedItemsForCategory(cat);
  const selectedItems = all.filter((i) => state.selectedIds.has(i.id));
  if (selectedItems.length === 0) return;

  els.btnDownloadSelected.disabled = true;
  els.btnDownloadSelected.textContent = 'Preparing downloads…';

  let successCount = 0;
  let lastError = '';

  for (const item of selectedItems) {
    try {
      if (cat === 'image') {
        await downloadImageItem(item, fmt);
      } else if (cat === 'text') {
        await downloadTextItem(item, fmt);
      } else {
        await downloadMediaOrFileItem(item, cat, fmt);
      }
      successCount++;
    } catch (err) {
      lastError = err?.message || String(err);
    }
  }

  updateDownloadButton();
  refreshDownloads();

  if (successCount > 0 && !lastError) {
    showToast(`Started ${successCount} download${successCount > 1 ? 's' : ''} → Downloads/`);
  } else if (successCount > 0) {
    showToast(`Started ${successCount}/${selectedItems.length} (${lastError})`, true);
  } else {
    showToast(lastError || 'Download failed', true);
  }
}

async function handleSpotlightDownload() {
  if (!state.spotlightUrl) return;
  if (!state.companion.connected || !state.companion.ytdlp?.available) {
    els.companionSetupCard.classList.remove('hidden');
    showToast('Run companion/setup-companion.bat first to download with yt-dlp.', true);
    return;
  }

  const res = await sendBg({
    type: 'YTDLP_DOWNLOAD',
    url: state.spotlightUrl,
    title: els.ytdlpVideoTitle.textContent,
    mediaType: state.ytMode,
    format: els.ytdlpFormat.value,
    quality: state.ytMode === 'video' ? els.ytdlpQuality.value : 'best',
    audioBitrate: state.ytMode === 'audio' ? els.ytdlpQuality.value : '192',
  });

  if (res?.ok) {
    showToast('yt-dlp download started → Downloads/');
    setView('downloads');
  } else {
    showToast(res?.error || 'Could not start yt-dlp download', true);
  }
}

async function handleQuickPageExport(kind) {
  if (!state.activeTabId || !isScannableUrl(state.page?.url)) {
    showToast('Open a website tab first.', true);
    return;
  }
  const pageTitle = state.page?.title || 'webpage';

  try {
    if (kind === 'screenshot') {
      const cap = await sendBg({ type: 'CAPTURE_VISIBLE_TAB', tabId: state.activeTabId });
      if (!cap?.ok) throw new Error(cap?.error || 'Screenshot failed');
      const fmt = els.screenshotFormat.value || 'png';
      if (fmt === 'png') {
        await sendBg({
          type: 'DOWNLOAD_URL',
          url: cap.dataUrl,
          filename: sanitizeFilename(`${pageTitle}_screenshot`, 'png'),
        });
      } else {
        const blob = await fetchUrlAsBlob(cap.dataUrl);
        const converted = await convertImageBlob(blob, fmt);
        await downloadBlobDirectly(converted, sanitizeFilename(`${pageTitle}_screenshot`, fmt));
      }
      showToast('Screenshot saved to Downloads/');
      return;
    }

    const fullPageItem = (state.items.text || []).find((i) => i.source === 'fullpage');
    if (!fullPageItem) {
      throw new Error('No page text available to export.');
    }
    await downloadTextItem(fullPageItem, kind);
    showToast(`Page exported as .${kind} → Downloads/`);
  } catch (err) {
    showToast(err?.message || 'Export failed', true);
  }
}

async function refreshDownloads() {
  const res = await sendBg({ type: 'GET_DOWNLOADS' });
  if (!res?.ok) return;
  state.downloads = res.items || [];

  const activeCount = state.downloads.filter((d) => d.state === 'in_progress').length;
  els.downloadsBadge.textContent = String(activeCount);
  els.downloadsBadge.classList.toggle('hidden', activeCount === 0);

  if (state.currentView !== 'downloads') return;
  renderDownloadsList();
}

function renderDownloadsList() {
  els.downloadsList.textContent = '';
  if (state.downloads.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No recent downloads yet. Pick any content to save directly to Downloads/.';
    els.downloadsList.appendChild(empty);
    return;
  }

  for (const d of state.downloads) {
    const card = document.createElement('div');
    card.className = 'dl-card';

    const head = document.createElement('div');
    head.className = 'dl-head';

    const name = document.createElement('div');
    name.className = 'dl-name';
    name.textContent = d.filename || 'download';

    const statePill = document.createElement('span');
    statePill.className = `dl-state${d.state === 'interrupted' ? ' error' : ''}`;
    statePill.textContent =
      d.state === 'complete'
        ? 'Done'
        : d.state === 'interrupted'
          ? 'Stopped'
          : `${d.percent || 0}%`;

    head.appendChild(name);
    head.appendChild(statePill);
    card.appendChild(head);

    const track = document.createElement('div');
    track.className = 'dl-progress-track';
    const fill = document.createElement('div');
    fill.className = 'dl-progress-fill';
    fill.style.width = `${d.state === 'complete' ? 100 : d.percent || 0}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const foot = document.createElement('div');
    foot.className = 'dl-foot';

    const info = document.createElement('span');
    if (d.error) {
      info.textContent = d.error;
    } else if (d.source === 'ytdlp' && d.state === 'in_progress') {
      info.textContent = [d.speed, d.eta ? `ETA ${d.eta}` : ''].filter(Boolean).join(' • ') || 'Downloading with yt-dlp…';
    } else if (d.totalBytes > 0) {
      info.textContent = `${formatBytes(d.bytesReceived)} / ${formatBytes(d.totalBytes)}`;
    } else {
      info.textContent = d.source === 'ytdlp' ? 'yt-dlp → Downloads/' : 'Saved to Downloads/';
    }
    foot.appendChild(info);

    const actions = document.createElement('div');
    if (d.state === 'in_progress') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn-text-green';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', async () => {
        if (d.source === 'ytdlp') {
          await sendBg({ type: 'YTDLP_CANCEL', downloadId: d.id });
        } else {
          await sendBg({ type: 'CANCEL_DOWNLOAD', chromeDownloadId: d.chromeDownloadId });
        }
        refreshDownloads();
      });
      actions.appendChild(cancelBtn);
    } else if (d.state === 'complete') {
      const showBtn = document.createElement('button');
      showBtn.type = 'button';
      showBtn.className = 'btn-text-green';
      showBtn.textContent = 'Show in Folder';
      showBtn.addEventListener('click', () => {
        sendBg({ type: 'SHOW_IN_FOLDER', chromeDownloadId: d.chromeDownloadId });
      });
      actions.appendChild(showBtn);
    }
    foot.appendChild(actions);
    card.appendChild(foot);
    els.downloadsList.appendChild(card);
  }
}

function wireEvents() {
  els.btnRescan.addEventListener('click', scanActiveTab);
  els.btnDownloadsTab.addEventListener('click', () => setView('downloads'));
  els.btnBackFromDownloads.addEventListener('click', () => setView(state.previousView === 'category' ? 'category' : 'home'));
  els.btnRefreshDownloads.addEventListener('click', refreshDownloads);

  els.btnDownloadUpdate.addEventListener('click', async () => {
    if (!state.updateInfo?.downloadUrl) return;
    await sendBg({
      type: 'DOWNLOAD_URL',
      url: state.updateInfo.downloadUrl,
      filename: sanitizeFilename(state.updateInfo.assetName || 'AltDownloader-update.zip', 'zip'),
    });
    els.updateHelpBox.classList.remove('hidden');
    showToast('Update ZIP downloading to Downloads/!');
  });

  els.btnToggleUpdateHelp.addEventListener('click', () => {
    els.updateHelpBox.classList.toggle('hidden');
  });
  els.btnDismissUpdate.addEventListener('click', () => {
    els.updateBanner.classList.add('hidden');
  });

  els.btnCompanionStatus.addEventListener('click', () => {
    els.companionSetupCard.classList.toggle('hidden');
  });
  els.btnCloseSetup.addEventListener('click', () => {
    els.companionSetupCard.classList.add('hidden');
  });
  els.btnRecheckCompanion.addEventListener('click', async () => {
    await checkCompanion();
    if (state.companion.connected && state.companion.ytdlp?.available && state.spotlightUrl) {
      showYtdlpSpotlight(state.spotlightUrl, state.page?.ytdlpSiteName, els.ytdlpVideoTitle.textContent);
    }
  });
  els.btnCopySetupCmd.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('companion\\setup-companion.bat');
      showToast('Copied: companion\\setup-companion.bat');
    } catch {
      showToast('Run companion\\setup-companion.bat inside your extension folder.');
    }
  });

  els.btnGateDownloadSetup.addEventListener('click', downloadStandaloneSetupBat);
  els.btnGateRecheck.addEventListener('click', async () => {
    els.gatePollStatus.textContent = 'Checking companion now…';
    await checkCompanion();
    const unlocked = await applyCompanionGate(true);
    if (!unlocked) {
      els.gatePollStatus.textContent = 'Not detected yet — run setup once, then click Check Again Now.';
    }
  });
  els.btnGateCopyCmd.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('companion\\setup-companion.bat');
      showToast('Copied: companion\\setup-companion.bat');
    } catch {
      showToast('Run companion\\setup-companion.bat inside your extension folder.');
    }
  });

  // Auto-detect companion when user returns to Chrome after running setup
  let lastAutoPing = 0;
  const maybeAutoRecheckCompanion = async () => {
    if (isCompanionReady()) return;
    const now = Date.now();
    if (now - lastAutoPing < 1800) return;
    lastAutoPing = now;
    await checkCompanion();
    if (isCompanionReady()) {
      await applyCompanionGate(true);
      if (state.spotlightUrl) {
        showYtdlpSpotlight(state.spotlightUrl, state.page?.ytdlpSiteName, els.ytdlpVideoTitle.textContent);
      }
    }
  };
  window.addEventListener('focus', maybeAutoRecheckCompanion);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) maybeAutoRecheckCompanion();
  });

  els.quickUrlForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = els.quickUrlInput.value.trim();
    if (!raw) return;
    let parsed;
    try {
      parsed = new URL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error();
    } catch {
      showToast('Please enter a valid http:// or https:// URL.', true);
      return;
    }

    const site = detectYtdlpSite(parsed.href);
    if (site) {
      setView('home');
      showYtdlpSpotlight(parsed.href, site, parsed.href);
      showToast(`Loaded ${site} URL in yt-dlp panel!`);
    } else {
      const resp = await sendBg({
        type: 'DOWNLOAD_URL',
        url: parsed.href,
        filename: filenameFromUrl(parsed.href, 'download'),
      });
      if (resp?.ok) {
        showToast(`Downloading ${resp.filename} → Downloads/`);
        refreshDownloads();
      } else {
        showToast(resp?.error || 'Could not download URL', true);
      }
    }
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ytMode = btn.dataset.ytmode;
      renderSpotlightControls();
    });
  });

  els.btnYtdlpDownload.addEventListener('click', handleSpotlightDownload);
  els.btnExportScreenshot.addEventListener('click', () => handleQuickPageExport('screenshot'));
  els.btnExportPageMd.addEventListener('click', () => handleQuickPageExport('md'));
  els.btnExportPageTxt.addEventListener('click', () => handleQuickPageExport('txt'));
  els.btnExportPageHtml.addEventListener('click', () => handleQuickPageExport('html'));

  els.btnBackHome.addEventListener('click', () => {
    if (state.pickerActive) stopPicker();
    setView('home');
  });

  els.btnTogglePicker.addEventListener('click', () => {
    if (state.pickerActive) {
      stopPicker();
    } else {
      startPicker();
    }
  });

  els.itemFilterInput.addEventListener('input', () => {
    state.filterQuery = els.itemFilterInput.value;
    renderCategoryItems();
  });

  els.btnSelectAll.addEventListener('click', () => {
    const all = getMergedItemsForCategory(state.currentCategory);
    for (const item of all) state.selectedIds.add(item.id);
    renderCategoryItems();
  });

  els.btnDeselectAll.addEventListener('click', () => {
    state.selectedIds.clear();
    renderCategoryItems();
  });

  els.categoryFormatSelect.addEventListener('change', updateFormatHelperAndQuality);
  els.btnDownloadSelected.addEventListener('click', handleDownloadSelected);
  els.btnCheckUpdates.addEventListener('click', () => checkUpdates(true));

  chrome.tabs.onActivated.addListener(() => {
    if (state.pickerActive) stopPicker();
    if (!state.gateLocked) scanActiveTab();
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (tabId === state.activeTabId && changeInfo.status === 'complete' && !state.gateLocked) {
      scanActiveTab();
    }
  });

  chrome.downloads.onChanged.addListener(() => {
    refreshDownloads();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'SNIFFED_UPDATED' && msg.tabId === state.activeTabId) {
      sendBg({ type: 'GET_SNIFFED', tabId: state.activeTabId }).then((res) => {
        if (res?.ok) {
          state.sniffed = res.sniffed || [];
          renderCategoryCards();
          if (state.currentView === 'category') renderCategoryItems();
        }
      });
    }

    if (msg.type === 'PICKER_SELECTION_CHANGED' && msg.category === state.currentCategory) {
      if (msg.addedItem) {
        const list = state.items[msg.category] || [];
        if (!list.some((i) => i.id === msg.addedItem.id)) {
          list.push(msg.addedItem);
          state.items[msg.category] = list;
        }
      }
      state.selectedIds = new Set(msg.selectedIds || []);
      renderCategoryItems();
    }

    if (msg.type === 'PICKER_DONE' || msg.type === 'PICKER_CANCELLED') {
      state.pickerActive = false;
      els.btnTogglePicker.classList.remove('active');
      els.pickerBtnLabel.textContent = 'Pick on Page (Bounding Box)';
      if (msg.category === state.currentCategory) {
        state.selectedIds = new Set(msg.selectedIds || []);
        renderCategoryItems();
      }
    }

    if (msg.type === 'YTDLP_PROGRESS') {
      refreshDownloads();
      if (msg.download?.status === 'complete') {
        showToast(`Saved: ${msg.download.filename || 'Media'} → Downloads/`);
      } else if (msg.download?.status === 'error') {
        showToast(msg.download.error || 'yt-dlp download failed', true);
      }
    }
  });
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSplashSequence(checksPromise) {
  els.splashProgressFill.style.width = '18%';
  els.splashStatus.textContent = 'Starting AltDownloader…';

  const t1 = setTimeout(() => {
    els.splashProgressFill.style.width = '48%';
    els.splashStatus.textContent = 'Checking GitHub releases…';
  }, 900);
  const t2 = setTimeout(() => {
    els.splashProgressFill.style.width = '82%';
    els.splashStatus.textContent = 'Checking yt-dlp companion…';
  }, 2000);
  const t3 = setTimeout(() => {
    els.splashProgressFill.style.width = '100%';
    els.splashStatus.textContent = 'Almost ready…';
  }, SPLASH_DURATION_MS - 450);

  await Promise.all([checksPromise, waitMs(SPLASH_DURATION_MS)]);
  clearTimeout(t1);
  clearTimeout(t2);
  clearTimeout(t3);

  els.splashProgressFill.style.width = '100%';
  els.splashStatus.textContent = 'Ready!';
  els.splashScreen.classList.add('splash-fade-out');
  await waitMs(280);
  els.splashScreen.classList.add('hidden');
}

async function init() {
  const version = chrome.runtime.getManifest().version;
  els.footerVersion.textContent = `v${version}`;
  els.splashVersion.textContent = `v${version}`;
  wireEvents();
  renderCategoryCards();

  const startupChecks = Promise.allSettled([checkCompanion(), refreshDownloads(), checkUpdates(false)]);
  await runSplashSequence(startupChecks);
  await applyCompanionGate(false);
}

init();
