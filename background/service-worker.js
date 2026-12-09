import {
  AUDIO_EXTS,
  DOCUMENT_EXTS,
  GITHUB_RELEASES_API,
  GITHUB_RELEASES_PAGE,
  IMAGE_EXTS,
  NATIVE_HOST_NAME,
  VIDEO_EXTS,
  getExtensionFromUrl,
  isScannableUrl,
} from '../shared/constants.js';
import { filenameFromUrl, sanitizeFilename } from '../shared/converters.js';
import { isNewerVersion } from '../shared/semver.js';

const UPDATE_CACHE_KEY = 'altdl_update_cache';
const UPDATE_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_SNIFFED_PER_TAB = 200;

/** @type {Map<number, Map<string, object>>} */
const sniffedByTab = new Map();

/** @type {Map<string, object>} */
const activeYtdlpDownloads = new Map();

let nativePort = null;
let requestCounter = 0;
/** @type {Map<string, { resolve: Function, reject: Function, timer: any }>} */
const pendingNativeRequests = new Map();

function ensurePanelBehavior() {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  ensurePanelBehavior();
});

chrome.runtime.onStartup.addListener(() => {
  ensurePanelBehavior();
});

ensurePanelBehavior();

function broadcastToSidepanel(payload) {
  chrome.runtime.sendMessage(payload).catch(() => {
    // Sidepanel is closed or has no listener; ignore quietly.
  });
}

function getHeader(headers, name) {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => h.name && h.name.toLowerCase() === target);
  return found?.value || '';
}

function parseDispositionFilename(disposition) {
  if (!disposition) return '';
  const utf8Match = disposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*["']?([^"';]+)["']?/i);
  return plainMatch ? plainMatch[1].trim() : '';
}

function classifyNetworkResource(url, contentType, disposition, typeHint) {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  const ext = getExtensionFromUrl(url);

  // Skip noisy streaming chunk segments unless needed; keep manifests & full files
  if ((ext === 'ts' || ext === 'm4s') && typeHint !== 'main_frame') {
    return null;
  }

  if (
    mime.startsWith('video/') ||
    mime === 'application/vnd.apple.mpegurl' ||
    mime === 'application/x-mpegurl' ||
    mime === 'application/dash+xml' ||
    VIDEO_EXTS.has(ext)
  ) {
    return 'video';
  }

  if (mime.startsWith('audio/') || AUDIO_EXTS.has(ext)) {
    return 'audio';
  }

  if (
    mime === 'application/pdf' ||
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'application/x-rar-compressed' ||
    mime === 'application/x-7z-compressed' ||
    mime === 'application/msword' ||
    mime.startsWith('application/vnd.openxmlformats-officedocument') ||
    mime.startsWith('application/vnd.ms-') ||
    mime === 'application/epub+zip' ||
    DOCUMENT_EXTS.has(ext) ||
    /attachment/i.test(disposition || '')
  ) {
    // Do not classify regular CSS/JS bundles as documents unless explicitly attachment
    if ((ext === 'js' || ext === 'css') && !/attachment/i.test(disposition || '')) {
      return null;
    }
    return 'document';
  }

  if (mime.startsWith('image/') && IMAGE_EXTS.has(ext)) {
    return 'image';
  }

  return null;
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || !isScannableUrl(details.url)) return;
    if (details.statusCode && (details.statusCode < 200 || details.statusCode >= 400)) return;

    const contentType = getHeader(details.responseHeaders, 'content-type');
    const contentLengthRaw = getHeader(details.responseHeaders, 'content-length');
    const disposition = getHeader(details.responseHeaders, 'content-disposition');
    const category = classifyNetworkResource(details.url, contentType, disposition, details.type);
    if (!category) return;

    // Ignore tiny images (< 2KB) in network sniffer (tracking pixels etc.); DOM scanner captures visible images anyway
    const byteLength = contentLengthRaw ? Number.parseInt(contentLengthRaw, 10) : 0;
    if (category === 'image' && byteLength > 0 && byteLength < 2048) return;

    let tabMap = sniffedByTab.get(details.tabId);
    if (!tabMap) {
      tabMap = new Map();
      sniffedByTab.set(details.tabId, tabMap);
    }

    const normalizedUrl = details.url;
    if (tabMap.has(normalizedUrl)) return;

    if (tabMap.size >= MAX_SNIFFED_PER_TAB) {
      const oldestKey = tabMap.keys().next().value;
      tabMap.delete(oldestKey);
    }

    const ext = getExtensionFromUrl(normalizedUrl);
    const dispName = parseDispositionFilename(disposition);
    const filename = dispName
      ? sanitizeFilename(dispName)
      : filenameFromUrl(normalizedUrl, `${category}_stream`, ext);

    const entry = {
      id: `sniff-${details.tabId}-${tabMap.size + 1}-${Date.now().toString(36)}`,
      category,
      source: 'sniffed',
      url: normalizedUrl,
      title: filename,
      filename,
      mime: contentType.split(';')[0].trim().toLowerCase(),
      ext: ext || (contentType.includes('mpegurl') ? 'm3u8' : ''),
      sizeBytes: Number.isFinite(byteLength) && byteLength > 0 ? byteLength : 0,
      isStream: ext === 'm3u8' || ext === 'mpd' || /mpegurl|dash\+xml/i.test(contentType),
      timestamp: Date.now(),
    };

    tabMap.set(normalizedUrl, entry);
    broadcastToSidepanel({
      type: 'SNIFFED_UPDATED',
      tabId: details.tabId,
      count: tabMap.size,
    });
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    // Clear sniffed cache when navigating to a different URL
    sniffedByTab.delete(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  sniffedByTab.delete(tabId);
});

async function checkForUpdates(force = false) {
  const currentVersion = chrome.runtime.getManifest().version;

  if (!force) {
    try {
      const stored = await chrome.storage.local.get(UPDATE_CACHE_KEY);
      const cached = stored?.[UPDATE_CACHE_KEY];
      if (cached && Date.now() - cached.checkedAt < UPDATE_CACHE_TTL_MS && cached.currentVersion === currentVersion) {
        return cached.result;
      }
    } catch {
      // Ignore storage read failure
    }
  }

  let result;
  try {
    const resp = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });

    if (resp.status === 404) {
      result = {
        status: 'up_to_date',
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: GITHUB_RELEASES_PAGE,
        note: 'No GitHub release published yet.',
        checkedAt: Date.now(),
      };
    } else if (!resp.ok) {
      result = {
        status: 'error',
        currentVersion,
        releaseUrl: GITHUB_RELEASES_PAGE,
        message: `GitHub returned HTTP ${resp.status}`,
        checkedAt: Date.now(),
      };
    } else {
      const data = await resp.json();
      const latestTag = data.tag_name || '';
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const zipAsset = assets.find((a) => /\.zip$/i.test(a.name || '')) || assets[0];
      const downloadUrl = zipAsset?.browser_download_url || data.zipball_url || data.html_url || GITHUB_RELEASES_PAGE;
      const updateAvailable = Boolean(latestTag) && isNewerVersion(latestTag, currentVersion);

      result = {
        status: updateAvailable ? 'update_available' : 'up_to_date',
        currentVersion,
        latestVersion: latestTag.replace(/^v/i, '') || currentVersion,
        latestTag,
        releaseUrl: data.html_url || GITHUB_RELEASES_PAGE,
        downloadUrl,
        assetName: zipAsset?.name || `AltDownloader-${latestTag || 'latest'}.zip`,
        releaseNotes: (data.body || '').slice(0, 600),
        publishedAt: data.published_at || '',
        checkedAt: Date.now(),
      };
    }
  } catch (err) {
    result = {
      status: 'error',
      currentVersion,
      releaseUrl: GITHUB_RELEASES_PAGE,
      message: err?.message || 'Network unavailable',
      checkedAt: Date.now(),
    };
  }

  if (result.status !== 'error') {
    await chrome.storage.local
      .set({
        [UPDATE_CACHE_KEY]: {
          checkedAt: Date.now(),
          currentVersion,
          result,
        },
      })
      .catch(() => {});
  }

  return result;
}

function getNativePort() {
  if (nativePort) return nativePort;

  const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'progress' && msg.downloadId) {
      const existing = activeYtdlpDownloads.get(msg.downloadId) || {};
      const updated = { ...existing, ...msg, updatedAt: Date.now() };
      activeYtdlpDownloads.set(msg.downloadId, updated);
      broadcastToSidepanel({ type: 'YTDLP_PROGRESS', download: updated });
      return;
    }

    if (msg.requestId && pendingNativeRequests.has(msg.requestId)) {
      const pending = pendingNativeRequests.get(msg.requestId);
      clearTimeout(pending.timer);
      pendingNativeRequests.delete(msg.requestId);
      pending.resolve(msg);
    }
  });

  port.onDisconnect.addListener(() => {
    const errMsg = chrome.runtime.lastError?.message || 'Native companion disconnected';
    nativePort = null;
    for (const [reqId, pending] of pendingNativeRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(errMsg));
      pendingNativeRequests.delete(reqId);
    }
  });

  nativePort = port;
  return nativePort;
}

function sendNativeRequest(payload, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = getNativePort();
    } catch (err) {
      reject(err);
      return;
    }

    const requestId = `req-${++requestCounter}-${Date.now().toString(36)}`;
    const timer = setTimeout(() => {
      pendingNativeRequests.delete(requestId);
      reject(new Error('Companion request timed out'));
    }, timeoutMs);

    pendingNativeRequests.set(requestId, { resolve, reject, timer });
    try {
      port.postMessage({ ...payload, requestId });
    } catch (err) {
      clearTimeout(timer);
      pendingNativeRequests.delete(requestId);
      nativePort = null;
      reject(err);
    }
  });
}

async function ensureContentScripts(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || !isScannableUrl(tab.url)) {
    throw new Error('This page cannot be scanned (browser internal or restricted page).');
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/scanner.js', 'content/picker.js'],
  });
  return tab;
}

async function listAllDownloads() {
  const browserItems = await chrome.downloads.search({
    limit: 30,
    orderBy: ['-startTime'],
  });

  const normalizedBrowser = browserItems.map((d) => ({
    id: `chrome-${d.id}`,
    chromeDownloadId: d.id,
    source: 'chrome',
    filename: d.filename ? d.filename.split(/[\\/]/).pop() : filenameFromUrl(d.url, 'download'),
    fullPath: d.filename || '',
    url: d.url,
    state: d.state, // 'in_progress' | 'interrupted' | 'complete'
    bytesReceived: d.bytesReceived || 0,
    totalBytes: d.totalBytes || 0,
    percent: d.totalBytes > 0 ? Math.min(100, Math.round((d.bytesReceived / d.totalBytes) * 100)) : d.state === 'complete' ? 100 : 0,
    startTime: d.startTime ? new Date(d.startTime).getTime() : Date.now(),
    error: d.error || '',
  }));

  const ytdlpItems = Array.from(activeYtdlpDownloads.values()).map((d) => ({
    id: d.downloadId,
    source: 'ytdlp',
    filename: d.filename || d.title || 'Media Download',
    fullPath: d.filePath || '',
    url: d.url || '',
    state: d.status === 'complete' ? 'complete' : d.status === 'error' || d.status === 'cancelled' ? 'interrupted' : 'in_progress',
    percent: typeof d.percent === 'number' ? d.percent : 0,
    speed: d.speed || '',
    eta: d.eta || '',
    startTime: d.startedAt || d.updatedAt || Date.now(),
    error: d.error || '',
  }));

  return [...ytdlpItems, ...normalizedBrowser]
    .sort((a, b) => b.startTime - a.startTime)
    .slice(0, 40);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  const handle = async () => {
    switch (message.type) {
      case 'PING_SW':
        return { ok: true, version: chrome.runtime.getManifest().version };

      case 'CHECK_UPDATE':
        return checkForUpdates(Boolean(message.force));

      case 'INJECT_AND_SCAN': {
        const tabId = message.tabId;
        const tab = await ensureContentScripts(tabId);
        const scanResp = await chrome.tabs.sendMessage(tabId, { type: 'SCAN_PAGE' });
        const sniffed = Array.from(sniffedByTab.get(tabId)?.values() || []);
        return {
          ok: true,
          tab: { id: tab.id, url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl || '' },
          scan: scanResp,
          sniffed,
        };
      }

      case 'GET_SNIFFED': {
        const sniffed = Array.from(sniffedByTab.get(message.tabId)?.values() || []);
        return { ok: true, sniffed };
      }

      case 'START_PICKER': {
        await ensureContentScripts(message.tabId);
        const resp = await chrome.tabs.sendMessage(message.tabId, {
          type: 'START_PICKER',
          category: message.category,
          selectedIds: message.selectedIds || [],
        });
        return resp;
      }

      case 'STOP_PICKER': {
        try {
          await chrome.tabs.sendMessage(message.tabId, { type: 'STOP_PICKER' });
        } catch {
          // Tab might have closed or navigated
        }
        return { ok: true };
      }

      case 'EXTRACT_ELEMENT_DATA': {
        return chrome.tabs.sendMessage(message.tabId, {
          type: 'EXTRACT_ELEMENT_DATA',
          altId: message.altId,
        });
      }

      case 'HIGHLIGHT_ITEM': {
        try {
          return await chrome.tabs.sendMessage(message.tabId, {
            type: 'HIGHLIGHT_ITEM',
            altId: message.altId,
          });
        } catch {
          return { ok: false };
        }
      }

      case 'CAPTURE_VISIBLE_TAB': {
        const tab = await chrome.tabs.get(message.tabId);
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        return { ok: true, dataUrl };
      }

      case 'DOWNLOAD_URL': {
        const filename = sanitizeFilename(message.filename || filenameFromUrl(message.url, 'download'));
        const downloadId = await chrome.downloads.download({
          url: message.url,
          filename, // Relative to Downloads/ -> saves directly in Downloads/
          conflictAction: 'uniquify',
          saveAs: false,
        });
        return { ok: true, downloadId, filename };
      }

      case 'COMPANION_PING': {
        try {
          const resp = await sendNativeRequest({ action: 'ping' }, 8000);
          return { connected: true, ...resp };
        } catch (err) {
          return { connected: false, error: err?.message || 'Companion host not installed' };
        }
      }

      case 'YTDLP_PROBE': {
        const resp = await sendNativeRequest({ action: 'probe', url: message.url }, 30000);
        return resp;
      }

      case 'YTDLP_DOWNLOAD': {
        const downloadId = `ytdl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        activeYtdlpDownloads.set(downloadId, {
          downloadId,
          url: message.url,
          title: message.title || message.filename || 'Media Download',
          filename: message.filename || message.title || 'Media Download',
          status: 'starting',
          percent: 0,
          speed: '',
          eta: '',
          startedAt: Date.now(),
        });
        broadcastToSidepanel({
          type: 'YTDLP_PROGRESS',
          download: activeYtdlpDownloads.get(downloadId),
        });
        const resp = await sendNativeRequest(
          {
            action: 'download',
            downloadId,
            url: message.url,
            mediaType: message.mediaType || 'video',
            format: message.format || 'mp4',
            quality: message.quality || 'best',
            audioBitrate: message.audioBitrate || '192',
            filename: message.filename || '',
          },
          15000
        );
        return { ...resp, downloadId };
      }

      case 'YTDLP_CANCEL': {
        const resp = await sendNativeRequest({ action: 'cancel', downloadId: message.downloadId }, 5000);
        return resp;
      }

      case 'GET_DOWNLOADS': {
        const items = await listAllDownloads();
        return { ok: true, items };
      }

      case 'SHOW_IN_FOLDER': {
        if (typeof message.chromeDownloadId === 'number') {
          chrome.downloads.show(message.chromeDownloadId);
        } else {
          chrome.downloads.showDefaultFolder();
        }
        return { ok: true };
      }

      case 'CANCEL_DOWNLOAD': {
        if (typeof message.chromeDownloadId === 'number') {
          await chrome.downloads.cancel(message.chromeDownloadId);
        }
        return { ok: true };
      }

      case 'OPEN_TAB': {
        await chrome.tabs.create({ url: message.url });
        return { ok: true };
      }

      // Forward picker events sent from content script directly if needed
      case 'PICKER_SELECTION_CHANGED':
      case 'PICKER_DONE':
      case 'PICKER_CANCELLED':
        return { ok: true };

      default:
        return { ok: false, error: `Unknown message type: ${message.type}` };
    }
  };

  handle()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true;
});
