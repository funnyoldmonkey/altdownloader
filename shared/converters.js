const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Sanitize a filename so it saves safely directly into Downloads/ without
 * subdirectories, illegal characters, Windows reserved names, or double extensions.
 */
export function sanitizeFilename(rawName, desiredExt = '') {
  let name = String(rawName || 'download')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading dots or trailing dots/spaces
  name = name.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!name) name = 'download';

  const cleanDesiredExt = String(desiredExt || '')
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/[^a-z0-9]/g, '');

  // Split existing extension if short & plausible (<= 6 chars)
  let base = name;
  let existingExt = '';
  const lastDot = name.lastIndexOf('.');
  if (lastDot > 0 && name.length - lastDot - 1 <= 6) {
    const candidateExt = name.slice(lastDot + 1);
    if (/^[a-z0-9]+$/i.test(candidateExt)) {
      base = name.slice(0, lastDot);
      existingExt = candidateExt.toLowerCase();
    }
  }

  base = base.replace(/[. ]+$/, '') || 'download';
  if (WINDOWS_RESERVED.test(base)) {
    base = `${base}_file`;
  }
  if (base.length > 120) {
    base = base.slice(0, 120).replace(/[. ]+$/, '') || 'download';
  }

  const finalExt = cleanDesiredExt || existingExt;
  return finalExt ? `${base}.${finalExt}` : base;
}

export function filenameFromUrl(urlString, fallbackBase = 'download', desiredExt = '') {
  if (!urlString) return sanitizeFilename(fallbackBase, desiredExt);
  if (urlString.startsWith('data:') || urlString.startsWith('blob:')) {
    return sanitizeFilename(fallbackBase, desiredExt);
  }
  try {
    const parsed = new URL(urlString);
    const segments = parsed.pathname.split('/').filter(Boolean);
    let last = segments.length > 0 ? decodeURIComponent(segments[segments.length - 1]) : '';
    if (!last || last === '/' || last.length < 2) {
      last = fallbackBase;
    }
    return sanitizeFilename(last, desiredExt);
  } catch {
    return sanitizeFilename(fallbackBase, desiredExt);
  }
}

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** exp;
  return `${val >= 10 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function tableDataToCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  const escapeCell = (cell) => {
    const str = String(cell ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const body = rows.map((row) => (Array.isArray(row) ? row.map(escapeCell).join(',') : escapeCell(row))).join('\r\n');
  return `\uFEFF${body}\r\n`;
}

export function tableDataToJson(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '[]';
  if (rows.length === 1) {
    return JSON.stringify(rows, null, 2);
  }
  const headers = rows[0].map((h, idx) => {
    const clean = String(h ?? '').trim();
    return clean || `column_${idx + 1}`;
  });
  const objects = rows.slice(1).map((row) => {
    const obj = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = row[i] ?? '';
    }
    return obj;
  });
  return JSON.stringify(objects, null, 2);
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();
}

/**
 * Dependency-free HTML to Markdown converter that works in both Node and Browser.
 */
export function htmlToMarkdown(htmlInput, tableRows = null) {
  if (Array.isArray(tableRows) && tableRows.length > 0) {
    const header = tableRows[0].map((c) => String(c ?? '').replace(/\|/g, '\\|').trim());
    const sep = header.map(() => '---');
    const body = tableRows.slice(1).map((r) =>
      header.map((_, idx) => String(r[idx] ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim())
    );
    const lines = [
      `| ${header.join(' | ')} |`,
      `| ${sep.join(' | ')} |`,
      ...body.map((r) => `| ${r.join(' | ')} |`),
    ];
    return lines.join('\n');
  }

  let md = String(htmlInput || '');
  if (!md.trim()) return '';

  // Remove script/style/noscript blocks
  md = md.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '');

  // Preformatted code blocks first
  md = md.replace(/<pre[^>]*>\s*(?:<code[^>]*>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi, (_, code) => {
    const clean = decodeHtmlEntities(code.replace(/<[^>]+>/g, '')).trim();
    return `\n\n\`\`\`\n${clean}\n\`\`\`\n\n`;
  });

  // Inline code
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, code) => `\`${stripTags(code)}\``);

  // Headings h1-h6
  for (let level = 1; level <= 6; level++) {
    const re = new RegExp(`<h${level}[^>]*>([\\s\\S]*?)<\\/h${level}>`, 'gi');
    const hashes = '#'.repeat(level);
    md = md.replace(re, (_, inner) => `\n\n${hashes} ${stripTags(inner)}\n\n`);
  }

  // Links and images
  md = md.replace(/<img[^>]*alt=["']([^"']*)["'][^>]*src=["']([^"']*)["'][^>]*>/gi, (_, alt, src) => `![${alt}](${src})`);
  md = md.replace(/<img[^>]*src=["']([^"']*)["'][^>]*>/gi, (_, src) => `![](${src})`);
  md = md.replace(/<a[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
    const label = stripTags(text) || href;
    return `[${label}](${href})`;
  });

  // Bold, italic, blockquote, hr, br
  md = md.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `**${stripTags(inner)}**`);
  md = md.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `*${stripTags(inner)}*`);
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const lines = stripTags(inner).split('\n').map((l) => `> ${l.trim()}`);
    return `\n\n${lines.join('\n')}\n\n`;
  });
  md = md.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');

  // List items
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${stripTags(inner)}`);

  // Block separators
  md = md.replace(/<\/(p|div|section|article|tr|ul|ol)>/gi, '\n\n');
  md = md.replace(/<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `${stripTags(inner)} | `);

  // Strip remaining HTML tags
  md = decodeHtmlEntities(md.replace(/<[^>]+>/g, ''));
  return md
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Convert an image Blob (PNG, JPEG, WebP, GIF, SVG, etc.) to PNG, JPG, or WebP
 * using an offscreen Canvas in the browser UI context.
 */
export async function convertImageBlob(blob, targetFormat, quality = 0.92) {
  const fmt = String(targetFormat || 'png').toLowerCase();
  const mime = fmt === 'jpg' || fmt === 'jpeg'
    ? 'image/jpeg'
    : fmt === 'webp'
      ? 'image/webp'
      : 'image/png';

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for format conversion'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width || 512;
    const height = img.naturalHeight || img.height || 512;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Fill white background for JPEG so transparent PNG/SVG never renders black
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);

    const outBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error(`Browser could not encode ${mime}`))),
        mime,
        mime === 'image/png' ? undefined : quality
      );
    });
    return outBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Encode raw Float32 PCM channel arrays into a standard 16-bit PCM RIFF WAV ArrayBuffer.
 */
export function encodePcm16ToWav(channels, sampleRate = 44100) {
  const numChannels = Math.max(1, channels.length);
  const numSamples = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

/**
 * Decode an audio Blob via Web Audio API and re-encode it to a 16-bit PCM WAV Blob.
 */
export async function convertAudioBlobToWav(blob) {
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API unavailable for WAV conversion');

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channels = [];
    for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
      channels.push(audioBuffer.getChannelData(ch));
    }
    const wavBuffer = encodePcm16ToWav(channels, audioBuffer.sampleRate);
    return new Blob([wavBuffer], { type: 'audio/wav' });
  } finally {
    await ctx.close().catch(() => {});
  }
}
