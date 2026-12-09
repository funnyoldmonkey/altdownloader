(() => {
  if (window.__ALT_DOWNLOADER_PICKER_LOADED__) return;
  window.__ALT_DOWNLOADER_PICKER_LOADED__ = true;

  let active = false;
  let activeCategory = 'image';
  let selectedIds = new Set();
  let initialSelectedIds = new Set();
  let hoveredTarget = null; // { id, el, item, isCustomText }
  let textExpandStack = [];
  let rootHost = null;
  let shadow = null;
  let boxesLayer = null;
  let hoverLayer = null;
  let hudCountEl = null;
  let hudHintEl = null;
  let rafId = null;

  const TEXT_BLOCK_TAGS = new Set([
    'ARTICLE', 'MAIN', 'SECTION', 'TABLE', 'PRE', 'BLOCKQUOTE',
    'P', 'UL', 'OL', 'DL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'ASIDE',
  ]);

  function getRegistry() {
    return window.__ALT_DOWNLOADER_ELEMENTS__ || new Map();
  }

  function getItemsById() {
    return window.__ALT_DOWNLOADER_ITEMS_BY_ID__ || new Map();
  }

  function getCandidatesForCategory(cat) {
    const reg = getRegistry();
    const items = getItemsById();
    const list = [];
    for (const [id, el] of reg.entries()) {
      if (!el || !el.isConnected) continue;
      const item = items.get(id);
      if (!item || item.category !== cat) continue;
      if (item.source === 'fullpage') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      list.push({ id, el, item, rect });
    }
    return list;
  }

  function findBestCandidateAtPoint(clientX, clientY) {
    const candidates = getCandidatesForCategory(activeCategory);

    // Pick the smallest (most specific) candidate bounding box containing the cursor
    let best = null;
    let bestArea = Infinity;
    for (const c of candidates) {
      const r = c.rect;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        const area = r.width * r.height;
        if (area < bestArea) {
          bestArea = area;
          best = { id: c.id, el: c.el, item: c.item, isCustomText: false };
        }
      }
    }

    if (best) return best;

    // For Text mode, allow picking ANY visible text block under the cursor!
    if (activeCategory === 'text') {
      const stack = document.elementsFromPoint(clientX, clientY);
      for (const node of stack) {
        if (!node || node === document.documentElement || node === document.body) continue;
        if (node.id === 'altdownloader-picker-root' || node.closest('#altdownloader-picker-root')) continue;
        if (!TEXT_BLOCK_TAGS.has(node.tagName)) continue;
        const txt = (node.innerText || '').trim();
        if (txt.length < 15) continue;
        const r = node.getBoundingClientRect();
        if (r.width < 20 || r.height < 14) continue;
        return {
          id: findExistingIdForElement(node, 'text'),
          el: node,
          item: null,
          isCustomText: true,
        };
      }
    }

    return null;
  }

  function findExistingIdForElement(el, cat) {
    const reg = getRegistry();
    const items = getItemsById();
    for (const [id, mappedEl] of reg.entries()) {
      if (mappedEl === el && items.get(id)?.category === cat) return id;
    }
    return null;
  }

  function createShadowOverlay() {
    if (rootHost) rootHost.remove();

    rootHost = document.createElement('div');
    rootHost.id = 'altdownloader-picker-root';
    rootHost.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    shadow = rootHost.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
        .candidate-box {
          position: fixed;
          border: 2px dashed rgba(22, 163, 74, 0.58);
          background: rgba(22, 163, 74, 0.05);
          border-radius: 5px;
          transition: border-color 0.12s ease;
        }
        .selected-box {
          position: fixed;
          border: 2.5px solid #15803d;
          background: rgba(22, 163, 74, 0.16);
          border-radius: 5px;
          box-shadow: 0 0 0 2px rgba(187, 247, 208, 0.85);
        }
        .selected-check {
          position: absolute;
          top: 4px;
          right: 4px;
          background: #15803d;
          color: #ffffff;
          font-size: 11px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 999px;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
        }
        .hover-box {
          position: fixed;
          border: 2.5px solid #16a34a;
          background: rgba(34, 197, 94, 0.16);
          border-radius: 6px;
          box-shadow: 0 0 0 3px rgba(134, 239, 172, 0.65);
        }
        .hover-label {
          position: fixed;
          background: #064e3b;
          color: #ecfdf5;
          font-size: 12px;
          font-weight: 600;
          padding: 4px 10px;
          border-radius: 999px;
          border: 1px solid #34d399;
          box-shadow: 0 4px 12px rgba(6, 78, 59, 0.28);
          max-width: 340px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          pointer-events: none;
        }
        .hud {
          position: fixed;
          top: 14px;
          left: 50%;
          transform: translateX(-50%);
          pointer-events: auto;
          display: flex;
          align-items: center;
          gap: 10px;
          background: #f0fdf4;
          color: #064e3b;
          border: 1.5px solid #16a34a;
          border-radius: 999px;
          padding: 7px 14px;
          box-shadow: 0 10px 28px rgba(6, 78, 59, 0.22);
          font-size: 13px;
          z-index: 10;
          user-select: none;
        }
        .hud-dot {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: #16a34a;
          box-shadow: 0 0 0 3px #bbf7d0;
          flex-shrink: 0;
        }
        .hud-title { font-weight: 700; white-space: nowrap; }
        .hud-count {
          background: #dcfce7;
          color: #166534;
          border: 1px solid #86efac;
          padding: 2px 9px;
          border-radius: 999px;
          font-weight: 700;
          font-size: 12px;
          white-space: nowrap;
        }
        .hud-hint { font-size: 11px; color: #166534; opacity: 0.9; white-space: nowrap; }
        .hud-btn {
          border: none;
          border-radius: 999px;
          padding: 5px 13px;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .hud-btn-done { background: #16a34a; color: #ffffff; }
        .hud-btn-done:hover { background: #15803d; }
        .hud-btn-cancel { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }
        .hud-btn-cancel:hover { background: #bbf7d0; }
      </style>
      <div class="layer" id="boxes-layer"></div>
      <div class="layer" id="hover-layer"></div>
      <div class="hud" id="hud">
        <span class="hud-dot"></span>
        <span class="hud-title" id="hud-title">AltDownloader Picker</span>
        <span class="hud-count" id="hud-count">0 selected</span>
        <span class="hud-hint" id="hud-hint">Click any highlighted box</span>
        <button class="hud-btn hud-btn-done" id="hud-done" type="button">Done</button>
        <button class="hud-btn hud-btn-cancel" id="hud-cancel" type="button">Cancel</button>
      </div>
    `;

    boxesLayer = shadow.getElementById('boxes-layer');
    hoverLayer = shadow.getElementById('hover-layer');
    hudCountEl = shadow.getElementById('hud-count');
    hudHintEl = shadow.getElementById('hud-hint');

    const titleEl = shadow.getElementById('hud-title');
    const labels = {
      video: 'Pick Videos',
      audio: 'Pick Audio',
      image: 'Pick Images',
      text: 'Pick Text / Tables',
      document: 'Pick Files',
    };
    titleEl.textContent = labels[activeCategory] || 'AltDownloader Picker';
    if (activeCategory === 'text') {
      hudHintEl.textContent = 'Click text/table • ↑/↓ resize box • Esc cancel';
    } else {
      hudHintEl.textContent = 'Click highlighted items • Esc cancel';
    }

    shadow.getElementById('hud-done').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      finishPicker(false);
    });
    shadow.getElementById('hud-cancel').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      finishPicker(true);
    });

    document.documentElement.appendChild(rootHost);
  }

  function renderBoxes() {
    if (!active || !boxesLayer || !hoverLayer) return;

    const candidates = getCandidatesForCategory(activeCategory);
    const itemsById = getItemsById();
    const reg = getRegistry();

    boxesLayer.textContent = '';
    const frag = document.createDocumentFragment();

    // Draw candidate dashed boxes (unless already selected)
    for (const c of candidates) {
      if (selectedIds.has(c.id)) continue;
      if (c.rect.bottom < 0 || c.rect.top > window.innerHeight) continue;
      const div = document.createElement('div');
      div.className = 'candidate-box';
      div.style.left = `${c.rect.left}px`;
      div.style.top = `${c.rect.top}px`;
      div.style.width = `${c.rect.width}px`;
      div.style.height = `${c.rect.height}px`;
      frag.appendChild(div);
    }

    // Draw selected solid green boxes
    for (const selId of selectedIds) {
      const el = reg.get(selId);
      if (!el || !el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const div = document.createElement('div');
      div.className = 'selected-box';
      div.style.left = `${rect.left}px`;
      div.style.top = `${rect.top}px`;
      div.style.width = `${rect.width}px`;
      div.style.height = `${rect.height}px`;

      const badge = document.createElement('span');
      badge.className = 'selected-check';
      badge.textContent = '✓ Selected';
      div.appendChild(badge);
      frag.appendChild(div);
    }

    boxesLayer.appendChild(frag);
    hudCountEl.textContent = `${selectedIds.size} selected`;

    // Hover highlight
    hoverLayer.textContent = '';
    if (hoveredTarget && hoveredTarget.el && hoveredTarget.el.isConnected) {
      const rect = hoveredTarget.el.getBoundingClientRect();
      if (rect.width >= 2 && rect.height >= 2) {
        const hBox = document.createElement('div');
        hBox.className = 'hover-box';
        hBox.style.left = `${rect.left}px`;
        hBox.style.top = `${rect.top}px`;
        hBox.style.width = `${rect.width}px`;
        hBox.style.height = `${rect.height}px`;
        hoverLayer.appendChild(hBox);

        const isSel = hoveredTarget.id && selectedIds.has(hoveredTarget.id);
        const item = hoveredTarget.id ? itemsById.get(hoveredTarget.id) : null;
        const dims = item?.dimensions ? ` (${item.dimensions})` : '';
        const tagInfo = item?.badge || hoveredTarget.el.tagName.toLowerCase();
        const label = document.createElement('div');
        label.className = 'hover-label';
        label.textContent = `${isSel ? '✓ Deselect' : '+ Select'} • ${tagInfo}${dims}`;
        const labelTop = rect.top >= 34 ? rect.top - 30 : Math.min(window.innerHeight - 32, rect.bottom + 6);
        const labelLeft = Math.max(8, Math.min(window.innerWidth - 260, rect.left));
        label.style.top = `${labelTop}px`;
        label.style.left = `${labelLeft}px`;
        hoverLayer.appendChild(label);
      }
    }
  }

  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      renderBoxes();
    });
  }

  function isClickInsideHud(event) {
    if (!rootHost) return false;
    const path = event.composedPath ? event.composedPath() : [];
    return path.some((n) => n && n.id === 'hud');
  }

  function onPointerMove(e) {
    if (!active) return;
    if (isClickInsideHud(e)) {
      hoveredTarget = null;
      scheduleRender();
      return;
    }
    const found = findBestCandidateAtPoint(e.clientX, e.clientY);
    if (found?.el !== hoveredTarget?.el) {
      textExpandStack = [];
    }
    hoveredTarget = found;
    scheduleRender();
  }

  function onMouseDownOrUp(e) {
    if (!active) return;
    if (isClickInsideHud(e)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function onClickCapture(e) {
    if (!active) return;
    if (isClickInsideHud(e)) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = hoveredTarget || findBestCandidateAtPoint(e.clientX, e.clientY);
    if (!target || !target.el) return;

    let itemId = target.id;
    let addedCustomItem = null;

    if (!itemId && activeCategory === 'text' && window.__ALT_DOWNLOADER_REGISTER_CUSTOM_TEXT__) {
      addedCustomItem = window.__ALT_DOWNLOADER_REGISTER_CUSTOM_TEXT__(target.el);
      itemId = addedCustomItem?.id || null;
      target.id = itemId;
    }

    if (!itemId) return;

    if (selectedIds.has(itemId)) {
      selectedIds.delete(itemId);
    } else {
      selectedIds.add(itemId);
    }

    renderBoxes();
    chrome.runtime
      .sendMessage({
        type: 'PICKER_SELECTION_CHANGED',
        category: activeCategory,
        selectedIds: Array.from(selectedIds),
        addedItem: addedCustomItem,
      })
      .catch(() => {});
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finishPicker(true);
      return;
    }

    if (activeCategory === 'text' && hoveredTarget?.el) {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        const parent = hoveredTarget.el.parentElement;
        if (parent && parent !== document.body && parent !== document.documentElement) {
          e.preventDefault();
          textExpandStack.push(hoveredTarget);
          hoveredTarget = {
            id: findExistingIdForElement(parent, 'text'),
            el: parent,
            item: null,
            isCustomText: true,
          };
          scheduleRender();
        }
      } else if ((e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') && textExpandStack.length > 0) {
        e.preventDefault();
        hoveredTarget = textExpandStack.pop();
        scheduleRender();
      }
    }
  }

  function attachListeners() {
    window.addEventListener('mousemove', onPointerMove, true);
    window.addEventListener('mousedown', onMouseDownOrUp, true);
    window.addEventListener('mouseup', onMouseDownOrUp, true);
    window.addEventListener('click', onClickCapture, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', scheduleRender, true);
    window.addEventListener('resize', scheduleRender, true);
  }

  function detachListeners() {
    window.removeEventListener('mousemove', onPointerMove, true);
    window.removeEventListener('mousedown', onMouseDownOrUp, true);
    window.removeEventListener('mouseup', onMouseDownOrUp, true);
    window.removeEventListener('click', onClickCapture, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', scheduleRender, true);
    window.removeEventListener('resize', scheduleRender, true);
  }

  function cleanupOverlay() {
    active = false;
    hoveredTarget = null;
    textExpandStack = [];
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    detachListeners();
    if (rootHost) {
      rootHost.remove();
      rootHost = null;
      shadow = null;
      boxesLayer = null;
      hoverLayer = null;
    }
  }

  function finishPicker(cancelled) {
    const finalSelection = cancelled ? Array.from(initialSelectedIds) : Array.from(selectedIds);
    const cat = activeCategory;
    cleanupOverlay();
    chrome.runtime
      .sendMessage({
        type: cancelled ? 'PICKER_CANCELLED' : 'PICKER_DONE',
        category: cat,
        selectedIds: finalSelection,
      })
      .catch(() => {});
  }

  function startPicker(category, preselectedIds = []) {
    cleanupOverlay();
    active = true;
    activeCategory = category || 'image';
    selectedIds = new Set(Array.isArray(preselectedIds) ? preselectedIds : []);
    initialSelectedIds = new Set(selectedIds);
    createShadowOverlay();
    attachListeners();
    renderBoxes();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'START_PICKER') {
      startPicker(msg.category, msg.selectedIds);
      sendResponse({ ok: true, active: true, category: activeCategory });
      return false;
    }

    if (msg.type === 'STOP_PICKER') {
      cleanupOverlay();
      sendResponse({ ok: true, active: false });
      return false;
    }

    return false;
  });
})();
