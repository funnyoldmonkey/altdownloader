(() => {
  if (window.__ALT_DOWNLOADER_SCANNER_LOADED__) return;
  window.__ALT_DOWNLOADER_SCANNER_LOADED__ = true;

  const elementRegistry = new Map();
  window.__ALT_DOWNLOADER_ELEMENTS__ = elementRegistry;
  window.__ALT_DOWNLOADER_ITEMS_BY_ID__ = new Map();

  const VIDEO_EXTS = new Set(['mp4', 'webm', 'mkv', 'mov', 'm4v', 'avi', 'flv', 'wmv', 'm3u8', 'mpd', 'ogv', '3gp']);
  const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus', 'wma', 'oga', 'weba']);
  const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif', 'tif', 'tiff']);
  const DOC_EXTS = new Set([
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
    'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz',
    'csv', 'json', 'xml', 'txt', 'md', 'epub', 'mobi',
    'apk', 'exe', 'msi', 'dmg', 'iso', 'deb', 'rpm',
    'woff', 'woff2', 'ttf', 'otf',
  ]);

  const YTDLP_HOST_PATTERNS = [
    { name: 'YouTube', re: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i },
    { name: 'Vimeo', re: /(^|\.)vimeo\.com$/i },
    { name: 'TikTok', re: /(^|\.)tiktok\.com$/i },
    { name: 'Instagram', re: /(^|\.)instagram\.com$/i },
    { name: 'X / Twitter', re: /(^|\.)(x\.com|twitter\.com)$/i },
    { name: 'Twitch', re: /(^|\.)twitch\.tv$/i },
    { name: 'Dailymotion', re: /(^|\.)dailymotion\.com$/i },
    { name: 'SoundCloud', re: /(^|\.)soundcloud\.com$/i },
    { name: 'Reddit', re: /(^|\.)(reddit\.com|v\.redd\.it)$/i },
    { name: 'Facebook', re: /(^|\.)(facebook\.com|fb\.watch)$/i },
    { name: 'Bilibili', re: /(^|\.)bilibili\.com$/i },
    { name: 'Loom', re: /(^|\.)loom\.com$/i },
    { name: 'Bandcamp', re: /(^|\.)bandcamp\.com$/i },
    { name: 'Rumble', re: /(^|\.)rumble\.com$/i },
    { name: 'Streamable', re: /(^|\.)streamable\.com$/i },
  ];

  function detectSite(urlStr) {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.toLowerCase();
      for (const s of YTDLP_HOST_PATTERNS) {
        if (s.re.test(host)) return s.name;
      }
      return null;
    } catch {
      return null;
    }
  }

  function getExt(urlStr) {
    try {
      const u = new URL(urlStr, location.href);
      const seg = (u.pathname || '').split('/').pop() || '';
      const dot = seg.lastIndexOf('.');
      if (dot <= 0 || dot === seg.length - 1) return '';
      return seg.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
    } catch {
      return '';
    }
  }

  function resolveUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#')) return '';
    try {
      return new URL(trimmed, location.href).href;
    } catch {
      return '';
    }
  }

  function parseBestSrcset(srcset) {
    if (!srcset || typeof srcset !== 'string') return '';
    let bestUrl = '';
    let bestScore = -1;
    const parts = srcset.split(',');
    for (const part of parts) {
      const tokens = part.trim().split(/\s+/);
      if (!tokens[0]) continue;
      const url = resolveUrl(tokens[0]);
      if (!url) continue;
      let score = 1;
      if (tokens[1]) {
        const val = Number.parseFloat(tokens[1]);
        if (!Number.isNaN(val)) {
          score = tokens[1].endsWith('w') ? val : val * 1000;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestUrl = url;
      }
    }
    return bestUrl;
  }

  function normalizeEmbedUrl(src) {
    try {
      const u = new URL(src, location.href);
      const host = u.hostname.toLowerCase();
      if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
        const embedMatch = u.pathname.match(/\/embed\/([A-Za-z0-9_-]{6,})/);
        if (embedMatch) return `https://www.youtube.com/watch?v=${embedMatch[1]}`;
      }
      if (host.includes('player.vimeo.com')) {
        const vm = u.pathname.match(/\/video\/(\d+)/);
        if (vm) return `https://vimeo.com/${vm[1]}`;
      }
      if (host.includes('dailymotion.com') && u.pathname.includes('/embed/video/')) {
        const dm = u.pathname.match(/\/embed\/video\/([A-Za-z0-9]+)/);
        if (dm) return `https://www.dailymotion.com/video/${dm[1]}`;
      }
      if (detectSite(u.href)) return u.href;
      return '';
    } catch {
      return '';
    }
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function filenameFromUrlLocal(urlStr, fallback) {
    if (!urlStr || urlStr.startsWith('data:') || urlStr.startsWith('blob:')) return fallback;
    try {
      const u = new URL(urlStr);
      const seg = u.pathname.split('/').filter(Boolean).pop();
      return seg ? decodeURIComponent(seg) : fallback;
    } catch {
      return fallback;
    }
  }

  function extractTableRows(tableEl) {
    const rows = [];
    const trList = tableEl.querySelectorAll('tr');
    for (const tr of trList) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        (cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length > 0 && cells.some((c) => c.length > 0)) {
        rows.push(cells);
      }
    }
    return rows;
  }

  function cleanTextSnippet(text, maxLen = 72) {
    const collapsed = String(text || '').replace(/\s+/g, ' ').trim();
    if (collapsed.length <= maxLen) return collapsed;
    return `${collapsed.slice(0, maxLen - 1)}…`;
  }

  function scanPage() {
    elementRegistry.clear();
    window.__ALT_DOWNLOADER_ITEMS_BY_ID__.clear();

    const counters = { video: 0, audio: 0, image: 0, text: 0, document: 0 };
    const items = { video: [], audio: [], image: [], text: [], document: [] };
    const seenUrls = {
      video: new Set(),
      audio: new Set(),
      image: new Set(),
      document: new Set(),
    };

    const registerItem = (category, item, el = null) => {
      const id = `altdl-${category}-${++counters[category]}`;
      const record = { id, category, ...item };
      if (el) {
        elementRegistry.set(id, el);
      }
      window.__ALT_DOWNLOADER_ITEMS_BY_ID__.set(id, record);
      items[category].push(record);
      return record;
    };

    const pageUrl = location.href;
    const pageTitle = document.title || location.hostname || 'Untitled Page';
    const ytdlpSiteName = detectSite(pageUrl);

    // 1. VIDEOS
    if (ytdlpSiteName) {
      seenUrls.video.add(pageUrl);
      registerItem('video', {
        source: 'ytdlp',
        url: pageUrl,
        title: pageTitle,
        filename: pageTitle,
        ext: 'mp4',
        badge: ytdlpSiteName,
        requiresYtdlp: true,
        hasElement: false,
      });
    }

    document.querySelectorAll('video').forEach((video) => {
      const sources = [];
      if (video.currentSrc) sources.push(video.currentSrc);
      if (video.src) sources.push(video.src);
      video.querySelectorAll('source').forEach((s) => {
        if (s.src) sources.push(s.src);
      });
      const resolved = sources.map(resolveUrl).find(Boolean) || '';
      const isBlob = resolved.startsWith('blob:');
      const targetUrl = isBlob && ytdlpSiteName ? pageUrl : resolved;

      if (!targetUrl && !ytdlpSiteName) return;
      if (targetUrl && seenUrls.video.has(targetUrl) && !isBlob) return;
      if (targetUrl && !isBlob) seenUrls.video.add(targetUrl);

      const ext = isBlob ? 'mp4' : getExt(targetUrl) || 'mp4';
      const w = video.videoWidth || Math.round(video.getBoundingClientRect().width) || 0;
      const h = video.videoHeight || Math.round(video.getBoundingClientRect().height) || 0;

      registerItem(
        'video',
        {
          source: isBlob ? 'blob' : 'dom',
          url: targetUrl || pageUrl,
          poster: resolveUrl(video.poster),
          title: video.title || video.getAttribute('aria-label') || filenameFromUrlLocal(targetUrl, `${pageTitle} Video`),
          filename: filenameFromUrlLocal(targetUrl, `${pageTitle}_video.${ext}`),
          ext,
          dimensions: w && h ? `${w}×${h}` : '',
          duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0,
          isBlob,
          requiresYtdlp: isBlob,
          badge: isBlob ? 'Stream (yt-dlp)' : 'DOM Video',
          hasElement: true,
        },
        video
      );
    });

    document.querySelectorAll('iframe').forEach((iframe) => {
      const src = resolveUrl(iframe.src || iframe.getAttribute('data-src'));
      if (!src) return;
      const watchUrl = normalizeEmbedUrl(src);
      if (watchUrl && !seenUrls.video.has(watchUrl)) {
        seenUrls.video.add(watchUrl);
        const site = detectSite(watchUrl) || 'Embed';
        registerItem(
          'video',
          {
            source: 'embed',
            url: watchUrl,
            title: iframe.title || `${site} Embedded Video`,
            filename: iframe.title || `${site}_video`,
            ext: 'mp4',
            requiresYtdlp: true,
            badge: `${site} Embed`,
            hasElement: true,
          },
          iframe
        );
      } else if (getExt(src) === 'pdf') {
        if (!seenUrls.document.has(src)) {
          seenUrls.document.add(src);
          registerItem(
            'document',
            {
              source: 'embed',
              url: src,
              title: iframe.title || filenameFromUrlLocal(src, 'embedded.pdf'),
              filename: filenameFromUrlLocal(src, 'embedded.pdf'),
              ext: 'pdf',
              badge: 'PDF Embed',
              hasElement: true,
            },
            iframe
          );
        }
      }
    });

    // 2. AUDIO
    document.querySelectorAll('audio').forEach((audio) => {
      const sources = [];
      if (audio.currentSrc) sources.push(audio.currentSrc);
      if (audio.src) sources.push(audio.src);
      audio.querySelectorAll('source').forEach((s) => {
        if (s.src) sources.push(s.src);
      });
      const targetUrl = sources.map(resolveUrl).find(Boolean) || '';
      if (!targetUrl || seenUrls.audio.has(targetUrl)) return;
      seenUrls.audio.add(targetUrl);

      const ext = getExt(targetUrl) || 'mp3';
      registerItem(
        'audio',
        {
          source: targetUrl.startsWith('blob:') ? 'blob' : 'dom',
          url: targetUrl,
          title: audio.title || audio.getAttribute('aria-label') || filenameFromUrlLocal(targetUrl, `Audio Track.${ext}`),
          filename: filenameFromUrlLocal(targetUrl, `audio_track.${ext}`),
          ext,
          duration: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0,
          isBlob: targetUrl.startsWith('blob:'),
          badge: 'DOM Audio',
          hasElement: true,
        },
        audio
      );
    });

    // 3. IMAGES (<img>, <picture>, <svg>, <canvas>, CSS background-image, meta)
    document.querySelectorAll('img').forEach((img) => {
      const srcsetBest = parseBestSrcset(img.srcset || img.getAttribute('data-srcset'));
      const rawSrc = srcsetBest || img.currentSrc || img.src || img.getAttribute('data-src') || img.getAttribute('data-original');
      const url = resolveUrl(rawSrc);
      if (!url || seenUrls.image.has(url)) return;

      const rect = img.getBoundingClientRect();
      const nw = img.naturalWidth || Math.round(rect.width) || 0;
      const nh = img.naturalHeight || Math.round(rect.height) || 0;
      // Skip 1x1 tracking pixels (only if also tiny on screen)
      if (nw > 0 && nh > 0 && nw <= 2 && nh <= 2 && rect.width <= 4 && rect.height <= 4) return;

      seenUrls.image.add(url);
      const isDataUrl = url.startsWith('data:');
      const ext = isDataUrl
        ? (url.match(/^data:image\/([a-z0-9+.-]+)/i)?.[1]?.replace('svg+xml', 'svg').replace('jpeg', 'jpg') || 'png')
        : getExt(url) || 'png';

      registerItem(
        'image',
        {
          source: 'dom',
          url,
          previewUrl: url,
          title: (img.alt || '').trim() || filenameFromUrlLocal(url, `image_${counters.image + 1}.${ext}`),
          filename: filenameFromUrlLocal(url, `image_${counters.image + 1}.${ext}`),
          ext,
          dimensions: nw && nh ? `${nw}×${nh}` : '',
          width: nw,
          height: nh,
          badge: ext === 'svg' ? 'SVG Image' : 'Image',
          hasElement: true,
        },
        img
      );
    });

    document.querySelectorAll('picture source').forEach((srcEl) => {
      const url = parseBestSrcset(srcEl.srcset);
      if (!url || seenUrls.image.has(url)) return;
      seenUrls.image.add(url);
      const ext = getExt(url) || 'png';
      const picImg = srcEl.closest('picture')?.querySelector('img') || srcEl.parentElement;
      registerItem(
        'image',
        {
          source: 'picture',
          url,
          previewUrl: url,
          title: filenameFromUrlLocal(url, `picture_${counters.image + 1}.${ext}`),
          filename: filenameFromUrlLocal(url, `picture_${counters.image + 1}.${ext}`),
          ext,
          badge: 'Picture Src',
          hasElement: Boolean(picImg),
        },
        picImg || null
      );
    });

    document.querySelectorAll('svg').forEach((svg) => {
      if (svg.closest('#altdownloader-picker-root')) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width < 16 || rect.height < 16) return;
      if (!isVisible(svg)) return;
      const aria = svg.getAttribute('aria-label') || svg.querySelector('title')?.textContent?.trim();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);

      // Build lightweight inline preview data URI
      let previewUrl = '';
      try {
        const clone = svg.cloneNode(true);
        if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const serialized = new XMLSerializer().serializeToString(clone);
        previewUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
      } catch {
        previewUrl = '';
      }

      registerItem(
        'image',
        {
          source: 'svg',
          url: '',
          previewUrl,
          title: aria || `Vector Graphic (${w}×${h})`,
          filename: `${aria || `vector_${counters.image + 1}`}.svg`,
          ext: 'svg',
          dimensions: `${w}×${h}`,
          width: w,
          height: h,
          isInlineSvg: true,
          badge: 'Inline SVG',
          hasElement: true,
        },
        svg
      );
    });

    document.querySelectorAll('canvas').forEach((canvas) => {
      if (canvas.width <= 4 || canvas.height <= 4) return;
      if (!isVisible(canvas)) return;
      let previewUrl = '';
      let tainted = false;
      try {
        previewUrl = canvas.toDataURL('image/png');
      } catch {
        tainted = true;
      }
      if (tainted) return;

      registerItem(
        'image',
        {
          source: 'canvas',
          url: previewUrl,
          previewUrl,
          title: canvas.getAttribute('aria-label') || `Canvas Graphic (${canvas.width}×${canvas.height})`,
          filename: `canvas_${counters.image + 1}.png`,
          ext: 'png',
          dimensions: `${canvas.width}×${canvas.height}`,
          width: canvas.width,
          height: canvas.height,
          isCanvas: true,
          badge: 'Canvas',
          hasElement: true,
        },
        canvas
      );
    });

    // CSS background images (sample visible elements cap at 2000 to stay instant)
    const allEls = document.querySelectorAll('*');
    const maxBgScan = Math.min(allEls.length, 2000);
    for (let i = 0; i < maxBgScan; i++) {
      const el = allEls[i];
      if (el.id === 'altdownloader-picker-root') continue;
      const style = getComputedStyle(el);
      const bg = style.backgroundImage;
      if (!bg || bg === 'none' || !bg.includes('url(')) continue;
      const matches = bg.matchAll(/url\(["']?([^"')]+)["']?\)/g);
      for (const m of matches) {
        const url = resolveUrl(m[1]);
        if (!url || seenUrls.image.has(url)) continue;
        seenUrls.image.add(url);
        const ext = getExt(url) || 'png';
        registerItem(
          'image',
          {
            source: 'css-bg',
            url,
            previewUrl: url,
            title: filenameFromUrlLocal(url, `bg_image_${counters.image + 1}.${ext}`),
            filename: filenameFromUrlLocal(url, `bg_image_${counters.image + 1}.${ext}`),
            ext,
            badge: 'CSS Bg',
            hasElement: isVisible(el),
          },
          el
        );
      }
    }

    // Meta og:image / twitter:image
    document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]').forEach((meta) => {
      const url = resolveUrl(meta.getAttribute('content'));
      if (!url || seenUrls.image.has(url)) return;
      seenUrls.image.add(url);
      const ext = getExt(url) || 'jpg';
      registerItem('image', {
        source: 'meta',
        url,
        previewUrl: url,
        title: `Page Cover Image (${filenameFromUrlLocal(url, 'cover')})`,
        filename: filenameFromUrlLocal(url, `cover.${ext}`),
        ext,
        badge: 'Meta Image',
        hasElement: false,
      });
    });

    // 4. LINKS (Videos, Audio, Documents & Files)
    document.querySelectorAll('a[href]').forEach((a) => {
      const url = resolveUrl(a.getAttribute('href'));
      if (!url || url.startsWith('mailto:') || url.startsWith('tel:')) return;
      const ext = getExt(url);
      const linkText = cleanTextSnippet(a.innerText || a.getAttribute('aria-label') || '', 64);

      if (VIDEO_EXTS.has(ext)) {
        if (!seenUrls.video.has(url)) {
          seenUrls.video.add(url);
          registerItem(
            'video',
            {
              source: 'link',
              url,
              title: linkText || filenameFromUrlLocal(url, `video.${ext}`),
              filename: filenameFromUrlLocal(url, `video.${ext}`),
              ext,
              badge: `${ext.toUpperCase()} Link`,
              hasElement: isVisible(a),
            },
            a
          );
        }
        return;
      }

      if (AUDIO_EXTS.has(ext)) {
        if (!seenUrls.audio.has(url)) {
          seenUrls.audio.add(url);
          registerItem(
            'audio',
            {
              source: 'link',
              url,
              title: linkText || filenameFromUrlLocal(url, `audio.${ext}`),
              filename: filenameFromUrlLocal(url, `audio.${ext}`),
              ext,
              badge: `${ext.toUpperCase()} Link`,
              hasElement: isVisible(a),
            },
            a
          );
        }
        return;
      }

      if (IMAGE_EXTS.has(ext)) {
        if (!seenUrls.image.has(url)) {
          seenUrls.image.add(url);
          registerItem(
            'image',
            {
              source: 'link',
              url,
              previewUrl: url,
              title: linkText || filenameFromUrlLocal(url, `image.${ext}`),
              filename: filenameFromUrlLocal(url, `image.${ext}`),
              ext,
              badge: `${ext.toUpperCase()} Link`,
              hasElement: isVisible(a),
            },
            a
          );
        }
        return;
      }

      if (DOC_EXTS.has(ext) || a.hasAttribute('download')) {
        if (!seenUrls.document.has(url)) {
          seenUrls.document.add(url);
          const dlAttr = a.getAttribute('download');
          const fname = (dlAttr && dlAttr.trim()) || filenameFromUrlLocal(url, `file.${ext || 'bin'}`);
          registerItem(
            'document',
            {
              source: 'link',
              url,
              title: linkText || fname,
              filename: fname,
              ext: ext || getExt(fname) || 'file',
              badge: ext ? ext.toUpperCase() : 'Download Link',
              hasElement: isVisible(a),
            },
            a
          );
        }
      }
    });

    document.querySelectorAll('embed[src], object[data]').forEach((obj) => {
      const url = resolveUrl(obj.getAttribute('src') || obj.getAttribute('data'));
      if (!url || seenUrls.document.has(url)) return;
      seenUrls.document.add(url);
      const ext = getExt(url) || 'pdf';
      registerItem(
        'document',
        {
          source: 'embed',
          url,
          title: filenameFromUrlLocal(url, `embedded.${ext}`),
          filename: filenameFromUrlLocal(url, `embedded.${ext}`),
          ext,
          badge: `${ext.toUpperCase()} Embed`,
          hasElement: isVisible(obj),
        },
        obj
      );
    });

    // 5. TEXT & TABLES
    const selection = window.getSelection()?.toString().trim() || '';
    if (selection.length > 0) {
      registerItem('text', {
        source: 'selection',
        textKind: 'selection',
        title: `Highlighted Selection (${selection.length} chars)`,
        preview: cleanTextSnippet(selection, 90),
        filename: `${pageTitle}_selection`,
        charCount: selection.length,
        inlineText: selection,
        badge: 'Selection',
        hasElement: false,
      });
    }

    // Main article / reader container
    const mainCandidate = document.querySelector('article') || document.querySelector('main');
    if (mainCandidate && (mainCandidate.innerText || '').trim().length >= 80) {
      const txt = mainCandidate.innerText.trim();
      registerItem(
        'text',
        {
          source: 'article',
          textKind: 'article',
          title: `Main Article / Content (${txt.length} chars)`,
          preview: cleanTextSnippet(txt, 90),
          filename: `${pageTitle}_article`,
          charCount: txt.length,
          badge: 'Article',
          hasElement: isVisible(mainCandidate),
        },
        mainCandidate
      );
    }

    // Tables
    document.querySelectorAll('table').forEach((table, idx) => {
      const rows = extractTableRows(table);
      if (rows.length === 0) return;
      const cols = Math.max(...rows.map((r) => r.length));
      const caption = table.querySelector('caption')?.innerText?.trim();
      registerItem(
        'text',
        {
          source: 'table',
          textKind: 'table',
          isTable: true,
          title: caption || `Table #${idx + 1} (${rows.length} rows × ${cols} cols)`,
          preview: cleanTextSnippet(rows[0].join(' | '), 90),
          filename: `${pageTitle}_table_${idx + 1}`,
          rowCount: rows.length,
          colCount: cols,
          badge: `Table ${rows.length}×${cols}`,
          hasElement: isVisible(table),
        },
        table
      );
    });

    // Code blocks
    document.querySelectorAll('pre').forEach((pre, idx) => {
      const codeText = (pre.innerText || pre.textContent || '').trim();
      if (codeText.length < 30) return;
      registerItem(
        'text',
        {
          source: 'code',
          textKind: 'code',
          title: `Code Block #${idx + 1} (${codeText.length} chars)`,
          preview: cleanTextSnippet(codeText, 90),
          filename: `${pageTitle}_code_${idx + 1}`,
          charCount: codeText.length,
          badge: 'Code',
          hasElement: isVisible(pre),
        },
        pre
      );
    });

    // Substantial text sections / blockquotes / paragraphs (deduplicated from article if small)
    const textBlocks = document.querySelectorAll('section, blockquote, p');
    let blockAdded = 0;
    for (const el of textBlocks) {
      if (blockAdded >= 30) break;
      if (el.closest('#altdownloader-picker-root, nav, footer, header')) continue;
      if (!isVisible(el)) continue;
      const txt = (el.innerText || '').trim();
      if (txt.length < 100) continue;
      // Avoid duplicating the exact same text as <main>/<article>
      if (mainCandidate && el === mainCandidate) continue;
      if (el.tagName === 'SECTION' && el.querySelector('table, article')) continue;

      blockAdded++;
      const tag = el.tagName.toLowerCase();
      registerItem(
        'text',
        {
          source: 'block',
          textKind: tag,
          title: `${tag.toUpperCase()}: ${cleanTextSnippet(txt, 56)}`,
          preview: cleanTextSnippet(txt, 90),
          filename: `${pageTitle}_${tag}_${blockAdded}`,
          charCount: txt.length,
          badge: tag.toUpperCase(),
          hasElement: true,
        },
        el
      );
    }

    // Full page text entry
    const bodyText = (document.body?.innerText || '').trim();
    if (bodyText.length > 0) {
      registerItem(
        'text',
        {
          source: 'fullpage',
          textKind: 'fullpage',
          title: `Full Page Content (${bodyText.length} chars)`,
          preview: cleanTextSnippet(bodyText, 90),
          filename: pageTitle,
          charCount: bodyText.length,
          badge: 'Full Page',
          hasElement: false,
        },
        document.body
      );
    }

    return {
      page: {
        url: pageUrl,
        title: pageTitle,
        isYtdlpSite: Boolean(ytdlpSiteName),
        ytdlpSiteName: ytdlpSiteName || '',
        hasSelection: selection.length > 0,
      },
      items,
    };
  }

  function extractElementData(altId) {
    const item = window.__ALT_DOWNLOADER_ITEMS_BY_ID__.get(altId);
    const el = elementRegistry.get(altId);

    if (!item && !el) {
      return { ok: false, error: 'Element is no longer available on the page. Please rescan.' };
    }

    // Handle inline SVG serialization
    if (item?.isInlineSvg && el) {
      const clone = el.cloneNode(true);
      if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const svgString = new XMLSerializer().serializeToString(clone);
      return {
        ok: true,
        kind: 'svg',
        svgString,
        title: item.title,
        filename: item.filename,
      };
    }

    // Handle Canvas data URL
    if (item?.isCanvas && el) {
      try {
        return {
          ok: true,
          kind: 'canvas',
          dataUrl: el.toDataURL('image/png'),
          title: item.title,
          filename: item.filename,
        };
      } catch (err) {
        return { ok: false, error: `Canvas cannot be exported (tainted cross-origin pixels): ${err.message}` };
      }
    }

    // Handle selection
    if (item?.textKind === 'selection') {
      const txt = item.inlineText || window.getSelection()?.toString() || '';
      return {
        ok: true,
        kind: 'text',
        text: txt,
        html: `<pre>${txt.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>`,
        tableRows: null,
        title: item.title,
        filename: item.filename,
      };
    }

    // Handle Table or any Text / DOM Element
    if (el) {
      const isTable = el.tagName === 'TABLE' || item?.isTable;
      const tableRows = isTable ? extractTableRows(el) : null;
      const text = (el.innerText || el.textContent || '').trim();
      const html = el.outerHTML || '';
      return {
        ok: true,
        kind: isTable ? 'table' : 'text',
        isTable,
        text,
        html,
        tableRows,
        title: item?.title || document.title,
        filename: item?.filename || document.title || 'extracted_text',
      };
    }

    return { ok: true, kind: 'url', item };
  }

  let pulseTimer = null;
  let pulseBox = null;

  function highlightElement(altId) {
    const el = elementRegistry.get(altId);
    if (!el || !el.getBoundingClientRect) return { ok: false };

    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    setTimeout(() => {
      const rect = el.getBoundingClientRect();
      if (pulseBox) pulseBox.remove();
      if (pulseTimer) clearTimeout(pulseTimer);

      pulseBox = document.createElement('div');
      pulseBox.style.cssText = [
        'position:fixed',
        `left:${Math.max(0, rect.left - 3)}px`,
        `top:${Math.max(0, rect.top - 3)}px`,
        `width:${rect.width + 6}px`,
        `height:${rect.height + 6}px`,
        'border:3px solid #16a34a',
        'background:rgba(22,163,74,0.16)',
        'border-radius:6px',
        'box-shadow:0 0 0 4px rgba(134,239,172,0.5)',
        'pointer-events:none',
        'z-index:2147483646',
        'transition:opacity 0.35s ease',
      ].join(';');
      document.documentElement.appendChild(pulseBox);

      pulseTimer = setTimeout(() => {
        if (pulseBox) {
          pulseBox.style.opacity = '0';
          setTimeout(() => {
            pulseBox?.remove();
            pulseBox = null;
          }, 350);
        }
      }, 1400);
    }, 180);

    return { ok: true };
  }

  // Allow picker.js to register a newly-clicked custom text element
  window.__ALT_DOWNLOADER_REGISTER_CUSTOM_TEXT__ = (el) => {
    for (const [existingId, existingEl] of elementRegistry.entries()) {
      if (existingEl === el && existingId.startsWith('altdl-text-')) {
        return window.__ALT_DOWNLOADER_ITEMS_BY_ID__.get(existingId);
      }
    }
    const id = `altdl-text-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const isTable = el.tagName === 'TABLE';
    const rows = isTable ? extractTableRows(el) : null;
    const text = (el.innerText || el.textContent || '').trim();
    const record = {
      id,
      category: 'text',
      source: 'picked',
      textKind: isTable ? 'table' : el.tagName.toLowerCase(),
      isTable,
      title: isTable
        ? `Picked Table (${rows.length} rows)`
        : `Picked ${el.tagName.toLowerCase()}: ${cleanTextSnippet(text, 54)}`,
      preview: cleanTextSnippet(text, 90),
      filename: `${document.title || 'page'}_picked_${el.tagName.toLowerCase()}`,
      charCount: text.length,
      rowCount: rows ? rows.length : undefined,
      colCount: rows && rows[0] ? rows[0].length : undefined,
      badge: isTable ? `Picked Table` : `Picked ${el.tagName.toUpperCase()}`,
      hasElement: true,
    };
    elementRegistry.set(id, el);
    window.__ALT_DOWNLOADER_ITEMS_BY_ID__.set(id, record);
    return record;
  };

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'SCAN_PAGE') {
      try {
        const result = scanPage();
        sendResponse({ ok: true, ...result });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Scan failed' });
      }
      return false;
    }

    if (msg.type === 'EXTRACT_ELEMENT_DATA') {
      sendResponse(extractElementData(msg.altId));
      return false;
    }

    if (msg.type === 'HIGHLIGHT_ITEM') {
      sendResponse(highlightElement(msg.altId));
      return false;
    }

    return false;
  });
})();
