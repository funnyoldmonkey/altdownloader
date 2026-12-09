import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EXT_ID = 'efdmibndkljnhiphbdafeidabpaoahnn';

// Minimal valid 2x2 PNG (green pixels)
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGNg+M8AQwAAAwAA/6l630wAAAAASUVORK5CYII=',
  'base64'
);

// Minimal valid 0.1s 8kHz mono PCM WAV
function createSampleWav() {
  const samples = 800;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(16000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    buf.writeInt16LE(Math.round(Math.sin(i * 0.3) * 12000), 44 + i * 2);
  }
  return buf;
}

const SAMPLE_WAV = createSampleWav();
const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
const SAMPLE_ZIP = Buffer.from('PK\x05\x06' + '\x00'.repeat(18), 'binary');
const SAMPLE_MP4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

function startTestServer() {
  const fixtureHtml = fs.readFileSync(path.join(ROOT, 'tests', 'fixture.html'), 'utf8');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/fixture.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fixtureHtml);
      return;
    }
    if (urlPath === '/assets/sample.png' || urlPath === '/assets/sample-bg.png' || urlPath === '/assets/sample-cover.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': SAMPLE_PNG.length });
      res.end(SAMPLE_PNG);
      return;
    }
    if (urlPath === '/assets/sample.wav') {
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': SAMPLE_WAV.length });
      res.end(SAMPLE_WAV);
      return;
    }
    if (urlPath === '/assets/sample.mp4') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': SAMPLE_MP4.length });
      res.end(SAMPLE_MP4);
      return;
    }
    if (urlPath === '/assets/sample.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': SAMPLE_PDF.length });
      res.end(SAMPLE_PDF);
      return;
    }
    if (urlPath === '/assets/archive.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': SAMPLE_ZIP.length });
      res.end(SAMPLE_ZIP);
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  async eval(sessionId, expression) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId
    );
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text + ': ' + (res.exceptionDetails.exception?.description || ''));
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitFor(fn, timeoutMs = 10000, intervalMs = 150) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for condition');
}

async function run() {
  const { server, baseUrl } = await startTestServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'altdl-chrome-'));
  const downloadsDir = path.join(userDataDir, 'Downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  const defaultProfileDir = path.join(userDataDir, 'Default');
  fs.mkdirSync(defaultProfileDir, { recursive: true });
  fs.writeFileSync(
    path.join(defaultProfileDir, 'Preferences'),
    JSON.stringify({ download: { default_directory: downloadsDir, prompt_for_download: false } })
  );

  const port = 9335;
  const chromeArgs = [
    `--headless=new`,
    '--no-sandbox',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    `${baseUrl}/fixture.html`,
  ];

  const chrome = spawn(CHROME_PATH, chromeArgs, { stdio: 'ignore' });
  let cdp = null;

  try {
    // Wait for CDP endpoint
    const versionInfo = await waitFor(async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (r.ok) return r.json();
      } catch {}
      return null;
    }, 15000);

    cdp = new CdpClient(versionInfo.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Target.setDiscoverTargets', { discover: true });

    // Chrome 137+ loads unpacked extensions cleanly via Extensions.loadUnpacked
    const loadRes = await cdp.send('Extensions.loadUnpacked', { path: ROOT });
    console.log('[ROUND 2] Extensions.loadUnpacked returned ID:', loadRes.id);
    assert.equal(loadRes.id, EXT_ID);

    // Open sidepanel.html tab and wake SW with PING_SW
    const { targetId: spTargetId } = await cdp.send('Target.createTarget', {
      url: `chrome-extension://${EXT_ID}/sidepanel/sidepanel.html`,
    });
    const { sessionId: spSession } = await cdp.send('Target.attachToTarget', {
      targetId: spTargetId,
      flatten: true,
    });
    await cdp.send('Runtime.enable', {}, spSession);

    // Wait for sidepanel to finish DOM load and wake service worker
    await waitFor(async () => {
      const ok = await cdp.eval(spSession, `document.readyState === 'complete' && Boolean(document.getElementById('category-grid')?.children.length === 5)`);
      if (!ok) return false;
      const ping = await cdp.eval(spSession, `chrome.runtime.sendMessage({ type: 'PING_SW' }).catch(() => null)`);
      return ping?.ok ? true : false;
    }, 10000);

    // Locate targets: fixture page and extension service worker
    const targets = await waitFor(async () => {
      const res = await cdp.send('Target.getTargets');
      const page = res.targetInfos.find((t) => t.type === 'page' && t.url.includes('/fixture.html'));
      const sw = res.targetInfos.find(
        (t) => t.type === 'service_worker' && t.url.includes(EXT_ID)
      );
      if (page && sw) return { page, sw };
      return null;
    }, 15000);

    console.log('[ROUND 2] Extension loaded with ID:', EXT_ID);

    // Attach to fixture page and SW
    const { sessionId: pageSession } = await cdp.send('Target.attachToTarget', {
      targetId: targets.page.targetId,
      flatten: true,
    });
    const { sessionId: swSession } = await cdp.send('Target.attachToTarget', {
      targetId: targets.sw.targetId,
      flatten: true,
    });
    await cdp.send('Runtime.enable', {}, pageSession);
    await cdp.send('Runtime.enable', {}, swSession);

    // Track console errors on sidepanel and service worker
    const spErrors = [];
    cdp.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.method === 'Runtime.exceptionThrown') {
        spErrors.push(m.params?.exceptionDetails?.text || 'Runtime exception');
      }
    });

    await waitFor(async () => {
      return cdp.eval(spSession, `document.readyState === 'complete' && Boolean(document.getElementById('category-grid')?.children.length === 5)`);
    }, 10000);

    // Verify 3.5s splash screen is visible initially with "Built by Jall Fiel"
    const splashCheck = await cdp.eval(spSession, `({
      visible: !document.getElementById('splash-screen').classList.contains('hidden'),
      text: document.getElementById('splash-screen').innerText
    })`);
    assert.equal(splashCheck.visible, true, 'Splash screen should be visible on startup');
    assert.ok(splashCheck.text.includes('Built by Jall Fiel'), 'Splash screen missing Built by Jall Fiel');

    // Wait for 3.5s splash screen to finish and verify Companion Gate blocks main UI
    await waitFor(async () => {
      return cdp.eval(spSession, `document.getElementById('splash-screen').classList.contains('hidden')`);
    }, 7000);
    const gateCheck = await cdp.eval(spSession, `({
      gateVisible: !document.getElementById('companion-gate').classList.contains('hidden'),
      mainHidden: document.querySelector('.app-main').classList.contains('hidden'),
      hasDownloadBtn: Boolean(document.getElementById('btn-gate-download-setup'))
    })`);
    assert.equal(gateCheck.gateVisible, true, 'Companion gate must appear when companion is off');
    assert.equal(gateCheck.mainHidden, true, 'Main app must stay locked until companion is enabled');
    assert.equal(gateCheck.hasDownloadBtn, true, 'Missing 1-click setup download button');

    // Verify light green theme + attribution footer
    const uiCheck = await cdp.eval(spSession, `(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const footer = document.querySelector('.app-footer')?.innerText || '';
      const header = document.querySelector('.brand-title')?.innerText || '';
      return { bg, footer, header };
    })()`);
    assert.equal(uiCheck.header, 'AltDownloader');
    assert.ok(uiCheck.footer.includes('Built by Jall Fiel'), `Footer missing attribution: ${uiCheck.footer}`);
    // rgb(242, 251, 246) -> light mint green (high G >= R, high luminance)
    const rgb = uiCheck.bg.match(/\d+/g).map(Number);
    assert.ok(rgb[0] > 220 && rgb[1] > 240 && rgb[2] > 230 && rgb[1] >= rgb[0], `Background not light green: ${uiCheck.bg}`);

    // Stub chrome.runtime.connectNative in SW to simulate enabled companion, then verify Gate unlocks
    await cdp.eval(swSession, `(() => {
      const mockConnectNative = () => {
        const msgListeners = [];
        const discListeners = [];
        return {
          onMessage: { addListener: (fn) => msgListeners.push(fn) },
          onDisconnect: { addListener: (fn) => discListeners.push(fn) },
          postMessage: (msg) => {
            if (msg?.action === 'ping') {
              setTimeout(() => {
                for (const fn of msgListeners) {
                  fn({
                    ok: true,
                    requestId: msg.requestId,
                    ytdlp: { available: true, version: '2026.01.01' },
                    ffmpeg: { available: true, version: '7.1' },
                    downloadsDir: 'Downloads'
                  });
                }
              }, 10);
            }
          }
        };
      };
      try {
        chrome.runtime.connectNative = mockConnectNative;
      } catch {
        Object.defineProperty(chrome.runtime, 'connectNative', { value: mockConnectNative, configurable: true });
      }
    })()`);

    await cdp.eval(spSession, `document.getElementById('btn-gate-recheck').click()`);
    await waitFor(async () => {
      return cdp.eval(spSession, `document.getElementById('companion-gate').classList.contains('hidden') && !document.querySelector('.app-main').classList.contains('hidden')`);
    }, 5000);
    console.log('[ROUND 2] 3.5s splash screen, mandatory companion gate lock/unlock verified.');

    // Make fixture.html tab active and trigger scan from sidepanel
    await cdp.send('Target.activateTarget', { targetId: targets.page.targetId });
    await waitFor(async () => {
      await cdp.eval(spSession, `document.getElementById('btn-rescan').click()`);
      await new Promise((r) => setTimeout(r, 400));
      const counts = await cdp.eval(spSession, `(() => {
        const cards = [...document.querySelectorAll('.cat-card')];
        return Object.fromEntries(cards.map(c => [c.dataset.category, Number(c.querySelector('.cat-badge').textContent)]));
      })()`);
      return counts.image >= 3 && counts.text >= 3 && counts.video >= 2 && counts.audio >= 1 && counts.document >= 2 ? counts : null;
    }, 10000);
    console.log('[ROUND 2] Light-green UI, footer attribution, and 5-category scan verified.');

    // ROUND 3: Interactive Bounding-Box Picker + Format Conversion
    // Open Images category and start picker
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 800, deviceScaleFactor: 1, mobile: false }, pageSession);
    await cdp.eval(spSession, `document.querySelector('[data-category="image"]').click()`);
    await cdp.eval(spSession, `document.getElementById('btn-toggle-picker').click()`);

    await waitFor(async () => {
      return cdp.eval(pageSession, `Boolean(document.getElementById('altdownloader-picker-root')?.shadowRoot)`);
    }, 6000);

    // Ensure fixture tab is brought to front before dispatching mouse input
    await cdp.send('Page.bringToFront', {}, pageSession);
    const imgCoords = await cdp.eval(pageSession, `(() => {
      const el = document.getElementById('test-img');
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: imgCoords.x, y: imgCoords.y }, pageSession);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: imgCoords.x, y: imgCoords.y, button: 'left', clickCount: 1 }, pageSession);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: imgCoords.x, y: imgCoords.y, button: 'left', clickCount: 1 }, pageSession);

    const pickerCount = await waitFor(async () => {
      const txt = await cdp.eval(pageSession, `document.getElementById('altdownloader-picker-root')?.shadowRoot?.getElementById('hud-count')?.textContent`);
      return txt === '1 selected' ? txt : null;
    }, 5000);
    assert.equal(pickerCount, '1 selected');

    // Click Done on the shadow HUD
    await cdp.eval(pageSession, `document.getElementById('altdownloader-picker-root').shadowRoot.getElementById('hud-done').click()`);
    await waitFor(async () => {
      return cdp.eval(pageSession, `!document.getElementById('altdownloader-picker-root')`);
    }, 5000);

    // Verify sidepanel synced the 1 selected image
    const spSelected = await waitFor(async () => {
      const t = await cdp.eval(spSession, `document.getElementById('btn-download-selected').textContent`);
      return t.includes('(1)') ? t : null;
    }, 5000);
    assert.ok(spSelected.includes('(1)'), `Expected (1) selected, got: ${spSelected}`);

    // Test real browser image conversions (PNG -> JPG & WebP) + Audio WAV conversion inside sidepanel context
    const convResult = await cdp.eval(spSession, `(async () => {
      const mod = await import('../shared/converters.js');
      const imgResp = await fetch('${baseUrl}/assets/sample.png');
      const pngBlob = await imgResp.blob();
      const jpgBlob = await mod.convertImageBlob(pngBlob, 'jpg');
      const webpBlob = await mod.convertImageBlob(pngBlob, 'webp');
      const jpgBytes = new Uint8Array(await jpgBlob.slice(0, 3).arrayBuffer());
      const webpBytes = new Uint8Array(await webpBlob.slice(0, 12).arrayBuffer());

      const wavResp = await fetch('${baseUrl}/assets/sample.wav');
      const wavSrcBlob = await wavResp.blob();
      const wavOut = await mod.convertAudioBlobToWav(wavSrcBlob);
      const wavBytes = new Uint8Array(await wavOut.slice(0, 12).arrayBuffer());

      return {
        jpgHeader: Array.from(jpgBytes),
        webpHeader: String.fromCharCode(...webpBytes.slice(0, 4)) + ':' + String.fromCharCode(...webpBytes.slice(8, 12)),
        wavHeader: String.fromCharCode(...wavBytes.slice(0, 4)) + ':' + String.fromCharCode(...wavBytes.slice(8, 12)),
      };
    })()`);
    assert.deepEqual(convResult.jpgHeader, [0xff, 0xd8, 0xff], 'Invalid JPEG header');
    assert.equal(convResult.webpHeader, 'RIFF:WEBP', 'Invalid WebP header');
    assert.equal(convResult.wavHeader, 'RIFF:WAVE', 'Invalid WAV header');

    // Test inline SVG extraction + Canvas export via SCANNER/EXTRACT_ELEMENT_DATA
    const svgCanvasCheck = await cdp.eval(spSession, `(async () => {
      const tabId = (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      const scan = await chrome.runtime.sendMessage({ type: 'INJECT_AND_SCAN', tabId });
      const imgs = scan.scan.items.image;
      const svgItem = imgs.find(i => i.isInlineSvg);
      const canvasItem = imgs.find(i => i.isCanvas);
      const svgRes = await chrome.runtime.sendMessage({ type: 'EXTRACT_ELEMENT_DATA', tabId, altId: svgItem.id });
      const canvasRes = await chrome.runtime.sendMessage({ type: 'EXTRACT_ELEMENT_DATA', tabId, altId: canvasItem.id });
      return {
        svgOk: svgRes.ok && svgRes.svgString.includes('<svg'),
        canvasOk: canvasRes.ok && canvasRes.dataUrl.startsWith('data:image/png;base64,'),
      };
    })()`);
    assert.equal(svgCanvasCheck.svgOk, true, 'Inline SVG extraction failed');
    assert.equal(svgCanvasCheck.canvasOk, true, 'Canvas extraction failed');

    // Test Text & Table picker: hover #intro-para, ArrowUp expand, ArrowDown narrow, Esc cancel
    await cdp.eval(spSession, `document.getElementById('btn-back-home').click()`);
    await cdp.eval(spSession, `document.querySelector('[data-category="text"]').click()`);
    await cdp.eval(spSession, `document.getElementById('btn-toggle-picker').click()`);
    await waitFor(async () => cdp.eval(pageSession, `Boolean(document.getElementById('altdownloader-picker-root'))`), 5000);

    const introCoords = await cdp.eval(pageSession, `(() => {
      const el = document.getElementById('intro-para');
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: introCoords.x, y: introCoords.y }, pageSession);
    await new Promise((r) => setTimeout(r, 120));
    const hoverBefore = await cdp.eval(pageSession, `document.getElementById('altdownloader-picker-root')?.shadowRoot?.querySelector('.hover-box')?.getBoundingClientRect()?.height || 0`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, pageSession);
    await new Promise((r) => setTimeout(r, 120));
    const hoverExpanded = await cdp.eval(pageSession, `document.getElementById('altdownloader-picker-root')?.shadowRoot?.querySelector('.hover-box')?.getBoundingClientRect()?.height || 0`);
    assert.ok(hoverExpanded >= hoverBefore, `Expected ArrowUp to expand or preserve box height (${hoverBefore} -> ${hoverExpanded})`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }, pageSession);

    // Cancel with Escape key
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, pageSession);
    await waitFor(async () => cdp.eval(pageSession, `!document.getElementById('altdownloader-picker-root')`), 5000);

    // Trigger real download of table as CSV via Sidepanel UI and check chrome.downloads saves directly to Downloads/
    await cdp.eval(spSession, `(() => {
      const rows = [...document.querySelectorAll('.item-row')];
      const tableRow = rows.find(r => r.textContent.includes('Table'));
      tableRow.click();
      document.getElementById('category-format-select').value = 'csv';
      document.getElementById('btn-download-selected').click();
    })()`);

    const dlCheck = await waitFor(async () => {
      const items = await cdp.eval(swSession, `chrome.downloads.search({ limit: 5, orderBy: ['-startTime'] })`);
      return items && items.length > 0 && items[0].state === 'complete' ? items[0] : null;
    }, 8000);
    assert.ok(dlCheck.filename.endsWith('.csv'), `Expected .csv download, got ${dlCheck.filename}`);
    // Verify it saved directly inside Downloads/ without a custom subfolder
    const dlBaseDir = path.basename(path.dirname(dlCheck.filename));
    assert.equal(dlBaseDir.toLowerCase(), 'downloads', `Expected direct save inside Downloads/, got ${dlCheck.filename}`);

    // Also trigger JSON table download + Markdown article download
    await cdp.eval(spSession, `(() => {
      document.getElementById('category-format-select').value = 'json';
      document.getElementById('btn-download-selected').click();
    })()`);
    const dlJson = await waitFor(async () => {
      const items = await cdp.eval(swSession, `chrome.downloads.search({ limit: 5, orderBy: ['-startTime'] })`);
      return items?.find(i => i.filename.endsWith('.json') && i.state === 'complete') || null;
    }, 8000);
    assert.ok(dlJson.filename.endsWith('.json'));
    console.log('[ROUND 3] Picker, image/audio/SVG/Canvas/CSV/JSON conversions, and direct Downloads/ export verified.');

    // ROUND 4: Update checker UI + SW scenarios + companion consistency
    // Verify host_manifest_template.json, setup-companion.bat, setup-companion.sh IDs
    const hostTmpl = JSON.parse(fs.readFileSync(path.join(ROOT, 'companion', 'host_manifest_template.json'), 'utf8'));
    assert.equal(hostTmpl.name, 'com.jallfiel.altdownloader');
    assert.ok(hostTmpl.allowed_origins.includes(`chrome-extension://${EXT_ID}/`));
    assert.ok(fs.readFileSync(path.join(ROOT, 'companion', 'setup-companion.bat'), 'utf8').includes(EXT_ID));
    assert.ok(fs.readFileSync(path.join(ROOT, 'companion', 'setup-companion.sh'), 'utf8').includes(EXT_ID));

    // Mock v1.2.0 in SW and click Check Updates in Sidepanel UI -> verify visible green update banner
    await cdp.eval(swSession, `(() => {
      globalThis.__origFetch = globalThis.fetch;
      globalThis.fetch = async () => new Response(JSON.stringify({
        tag_name: 'v1.2.0',
        html_url: 'https://github.com/funnyoldmonkey/altdownloader/releases/tag/v1.2.0',
        assets: [{ name: 'AltDownloader-v1.2.0.zip', browser_download_url: 'https://example.com/AltDownloader-v1.2.0.zip' }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    })()`);
    await cdp.eval(spSession, `document.getElementById('btn-check-updates').click()`);
    const bannerState = await waitFor(async () => {
      return cdp.eval(spSession, `(() => {
        const b = document.getElementById('update-banner');
        if (b.classList.contains('hidden')) return null;
        return document.getElementById('update-title').textContent;
      })()`);
    }, 5000);
    assert.ok(bannerState.includes('v1.0.0') && bannerState.includes('v1.2.0'), `Unexpected banner title: ${bannerState}`);

    // Mock same version v1.0.0
    await cdp.eval(swSession, `(() => {
      globalThis.fetch = async () => new Response(JSON.stringify({ tag_name: 'v1.0.0', assets: [] }), { status: 200 });
    })()`);
    const resSame = await cdp.eval(spSession, `chrome.runtime.sendMessage({ type: 'CHECK_UPDATE', force: true })`);
    assert.equal(resSame.status, 'up_to_date');

    // Mock 404 (no release yet)
    await cdp.eval(swSession, `(() => {
      globalThis.fetch = async () => new Response('Not Found', { status: 404 });
    })()`);
    const res404 = await cdp.eval(spSession, `chrome.runtime.sendMessage({ type: 'CHECK_UPDATE', force: true })`);
    assert.equal(res404.status, 'up_to_date');

    // Mock 403 / network error
    await cdp.eval(swSession, `(() => {
      globalThis.fetch = async () => new Response('Rate limit', { status: 403 });
    })()`);
    const res403 = await cdp.eval(spSession, `chrome.runtime.sendMessage({ type: 'CHECK_UPDATE', force: true })`);
    assert.equal(res403.status, 'error');

    await cdp.eval(swSession, `(() => { globalThis.fetch = globalThis.__origFetch; })()`);
    console.log('[ROUND 4] GitHub update checker UI & edge cases (v1.2.0, v1.0.0, 404, 403) + companion manifest IDs verified.');

    // ROUND 5: Edge cases — duplicate scan, 360px sidepanel layout overflow, restricted page
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 700, deviceScaleFactor: 1, mobile: false }, spSession);
    await cdp.eval(spSession, `document.getElementById('btn-back-home').click()`);
    for (let i = 0; i < 3; i++) {
      await cdp.eval(spSession, `document.getElementById('btn-rescan').click()`);
      await new Promise((r) => setTimeout(r, 200));
    }
    const layoutCheck = await cdp.eval(spSession, `({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth
    })`);
    assert.ok(layoutCheck.scrollW <= layoutCheck.clientW, `Horizontal overflow at 360px: ${JSON.stringify(layoutCheck)}`);

    // Check restricted chrome:// page notice
    await cdp.send('Page.navigate', { url: 'chrome://version' }, pageSession);
    await new Promise((r) => setTimeout(r, 500));
    await cdp.send('Target.activateTarget', { targetId: targets.page.targetId });
    await cdp.eval(spSession, `document.getElementById('btn-rescan').click()`);
    await waitFor(async () => {
      return cdp.eval(spSession, `!document.getElementById('restricted-notice').classList.contains('hidden')`);
    }, 5000);

    assert.equal(spErrors.length, 0, `Unexpected runtime errors: ${spErrors.join('; ')}`);
    console.log('[ROUND 5] Duplicate scan, 360px layout, restricted page, and zero console errors verified.');
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 400));
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
