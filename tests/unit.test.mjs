import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EXTENSION_ID,
  FORMATS_BY_CATEGORY,
  GITHUB_RELEASES_API,
  GITHUB_RELEASES_PAGE,
  detectYtdlpSite,
  getExtensionFromUrl,
  isScannableUrl,
} from '../shared/constants.js';
import { compareSemver, isNewerVersion, parseSemver } from '../shared/semver.js';
import {
  encodePcm16ToWav,
  filenameFromUrl,
  formatBytes,
  formatDuration,
  htmlToMarkdown,
  sanitizeFilename,
  tableDataToCsv,
  tableDataToJson,
} from '../shared/converters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('manifest.json is valid MV3 with matching deterministic extension ID', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'AltDownloader');
  assert.ok(manifest.key && manifest.key.length > 100);
  assert.equal(manifest.side_panel?.default_path, 'sidepanel/sidepanel.html');
  assert.equal(manifest.background?.service_worker, 'background/service-worker.js');

  const der = Buffer.from(manifest.key, 'base64');
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  const computedId = [...hex].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join('');
  assert.equal(computedId, EXTENSION_ID);

  for (const size of [16, 32, 48, 128]) {
    const iconPath = path.join(ROOT, manifest.icons[String(size)]);
    assert.ok(fs.existsSync(iconPath), `Missing icon ${size}`);
  }
});

test('GitHub repository URLs point to funnyoldmonkey/altdownloader', () => {
  assert.equal(GITHUB_RELEASES_API, 'https://api.github.com/repos/funnyoldmonkey/altdownloader/releases/latest');
  assert.equal(GITHUB_RELEASES_PAGE, 'https://github.com/funnyoldmonkey/altdownloader/releases/latest');
});

test('semver parser and comparator handle tags and prereleases', () => {
  assert.deepEqual(parseSemver('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] });
  assert.equal(compareSemver('v1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('v1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(isNewerVersion('v1.1.0', '1.0.0'), true);
  assert.equal(isNewerVersion('v1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('v0.9.9', '1.0.0'), false);
});

test('sanitizeFilename prevents path traversal, reserved names, and double extensions', () => {
  assert.equal(sanitizeFilename('hello:world/test?*.png', 'png'), 'hello_world_test_.png');
  assert.equal(sanitizeFilename('photo.jpeg', 'jpg'), 'photo.jpg');
  assert.equal(sanitizeFilename('CON', 'txt'), 'CON_file.txt');
  assert.equal(sanitizeFilename('folder/sub\\file.pdf', 'pdf'), 'folder_sub_file.pdf');
  assert.ok(!sanitizeFilename('a'.repeat(200), 'mp4').includes('/'));
  assert.ok(sanitizeFilename('a'.repeat(200), 'mp4').length <= 124);
  assert.equal(filenameFromUrl('https://example.com/assets/report%202026.pdf?token=1', 'fallback'), 'report 2026.pdf');
});

test('tableDataToCsv and tableDataToJson serialize cleanly', () => {
  const rows = [
    ['Name', 'Notes'],
    ['Alice', 'Hello, "World"'],
    ['Bob', 'Line1\nLine2'],
  ];
  const csv = tableDataToCsv(rows);
  assert.ok(csv.startsWith('\uFEFFName,Notes'));
  assert.ok(csv.includes('"Hello, ""World"""'));
  assert.ok(csv.includes('"Line1\nLine2"'));

  const parsed = JSON.parse(tableDataToJson(rows));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].Name, 'Alice');
  assert.equal(parsed[0].Notes, 'Hello, "World"');
});

test('htmlToMarkdown converts headings, links, lists, code, and tables', () => {
  const html = '<h1>Title</h1><p>Visit <a href="https://example.com">Site</a></p><ul><li>One</li><li>Two</li></ul>';
  const md = htmlToMarkdown(html);
  assert.ok(md.includes('# Title'));
  assert.ok(md.includes('[Site](https://example.com)'));
  assert.ok(md.includes('- One'));

  const tableMd = htmlToMarkdown(null, [
    ['ColA', 'ColB'],
    ['1', '2'],
  ]);
  assert.ok(tableMd.includes('| ColA | ColB |'));
  assert.ok(tableMd.includes('| --- | --- |'));
});

test('encodePcm16ToWav writes valid RIFF/WAVE header and payload size', () => {
  const ch = new Float32Array([0, 0.5, -0.5, 1.0]);
  const buf = encodePcm16ToWav([ch], 44100);
  const view = new DataView(buf);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  assert.equal(magic, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint32(40, true), 8); // 4 samples * 2 bytes
});

test('URL helpers and format lists are accurate', () => {
  assert.equal(detectYtdlpSite('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'YouTube');
  assert.equal(detectYtdlpSite('https://youtu.be/dQw4w9WgXcQ'), 'YouTube');
  assert.equal(detectYtdlpSite('https://example.com/video.mp4'), null);
  assert.equal(getExtensionFromUrl('https://cdn.site.com/img/photo.webp?w=800'), 'webp');
  assert.equal(isScannableUrl('https://example.com'), true);
  assert.equal(isScannableUrl('chrome://extensions'), false);
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatDuration(125), '2:05');
  assert.ok(FORMATS_BY_CATEGORY.image.some((f) => f.value === 'webp'));
  assert.ok(FORMATS_BY_CATEGORY.text.some((f) => f.value === 'csv'));
});

test('GitHub Actions release workflow triggers on v* tags and packages clean ZIP', () => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'release.yml');
  assert.ok(fs.existsSync(wfPath), 'Missing .github/workflows/release.yml');
  const yml = fs.readFileSync(wfPath, 'utf8');
  assert.ok(yml.includes('tags:') && yml.includes('"v*"'), 'Workflow must trigger on v* tags');
  assert.ok(yml.includes('contents: write'), 'Workflow needs contents: write permission');
  assert.ok(yml.includes('AltDownloader-${RELEASE_TAG}.zip'), 'Workflow must package versioned ZIP');
  assert.ok(yml.includes('gh release create'), 'Workflow must publish GitHub release');
});

test('sidepanel.html includes splash screen, companion gate, and Built by Jall Fiel attribution', () => {
  const html = fs.readFileSync(path.join(ROOT, 'sidepanel', 'sidepanel.html'), 'utf8');
  assert.ok(html.includes('id="splash-screen"'), 'Missing #splash-screen');
  assert.ok(html.includes('id="companion-gate"'), 'Missing #companion-gate');
  assert.ok(html.includes('id="btn-gate-download-setup"'), 'Missing 1-click setup download button');
  const matches = html.match(/Built by\s*<strong>Jall Fiel<\/strong>/g) || [];
  assert.ok(matches.length >= 2, 'Expected Built by Jall Fiel in both splash screen and footer');
});
