// SNAP Content Script
// Injects Shadow DOM overlay toolbar, handles text selection, inline actions.

const SNAP_NS = 'snap-overlay';
let overlayRoot; // Shadow root
let toolbarEl;
let drawingManager;
let overlayCanvasHost; // host for drawing Shadow DOM
let overlayHostEl; // host element for toolbar
let overlayState = { mode: 'floating', dockSide: 'right', position: { x: 20, y: 20 } };
const AUTO_HIDE_ENABLED = true;
let currentLang = 'en';
let I18N = { en: {}, hi: {}, kn: {} };
function t(key) { return (I18N[currentLang] && I18N[currentLang][key]) || key; }

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res));
  });
}

async function loadSettings() {
  const res = await sendMessage({ type: 'getSettings' });
  if (res?.ok) {
    currentLang = res.settings.language || 'en';
    await loadI18n(currentLang);
    applyAccessibility(res.settings);
    setFocusModeActive(!!res.settings.focusMode, !!res.settings.readingRuler);
  }
}

async function loadI18n(lang){
  try {
    const url = chrome.runtime.getURL('ui/i18n/' + lang + '.json');
    const data = await fetch(url).then(r=>r.json());
    I18N[lang] = data;
  } catch(e) {}
}

function applyAccessibility(settings) {
  console.log('[SNAP] applyAccessibility', settings);
  document.documentElement.style.setProperty('--snap-font-scale', settings.fontScale || 1);
  const html = document.documentElement;
  html.classList.toggle('snap-easy-read', !!settings.easyRead);
  html.classList.toggle('snap-dyslexia', !!settings.dyslexiaFont);
  html.classList.toggle('snap-contrast', !!settings.highContrast);
  html.classList.toggle('snap-focus', !!settings.focusMode);
  html.classList.toggle('snap-ruler', !!settings.readingRuler);
}

function ensureStyleHost() {
  if (!document.getElementById('snap-global-style')) {
    const style = document.createElement('style');
    style.id = 'snap-global-style';
    style.textContent = `
      html { --snap-font-scale: 1; }
      body, body * { font-size: calc(var(--snap-font-scale) * 1em); }
      .snap-easy-read body, .snap-easy-read body * { line-height: 1.8 !important; letter-spacing: 0.02em !important; }
      .snap-dyslexia body, .snap-dyslexia body * { font-family: 'OpenDyslexic', Arial, sans-serif !important; }
      .snap-contrast body { filter: contrast(1.25); }
      .snap-ruler body { cursor: crosshair; }
    `;
    document.head.appendChild(style);
  }
}

function createOverlay() {
  if (overlayHostEl) return;
  // Clean any stale hosts from previous versions
  document.querySelectorAll('#snap-overlay-host, #snap-canvas-host').forEach(n=>n.remove());
  const host = document.createElement('div');
  host.id = 'snap-overlay-host';
  host.setAttribute('aria-label', 'SNAP Toolbar');
  host.setAttribute('role', 'toolbar');
  host.style.position = 'fixed';
  host.style.zIndex = '2147483647';
  host.style.top = '0px';
  host.style.left = '0px';
  host.style.width = '360px';
  host.style.height = 'auto';
  host.style.transform = `translate(${overlayState.position.x}px, ${overlayState.position.y}px)`;

  overlayRoot = host.attachShadow({ mode: 'open' });
  toolbarEl = document.createElement('div');
  toolbarEl.id = 'snap-toolbar';
  toolbarEl.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, Arial; }
      :host(.floating) { cursor: grab; }
      :host(.floating.dragging) { cursor: grabbing; }
      :host(.floating) #snap-toolbar { transition: transform 0.25s ease; }
      :host(.docked) { top: 50vh; transform: translate(0, -50%); }
      :host(.docked.dock-right) { right: 0; left: auto; }
      :host(.docked.dock-left) { left: 0; right: auto; }
      :host(.docked) .wrap { border-top-left-radius: 12px; border-bottom-left-radius: 12px; }
      :host(.docked.dock-left) .wrap { border-top-right-radius: 12px; border-bottom-right-radius: 12px; border-top-left-radius: 0; border-bottom-left-radius: 0; }
      :host(.docked.dock-right) .wrap { border-top-left-radius: 12px; border-bottom-left-radius: 12px; border-top-right-radius: 0; border-bottom-right-radius: 0; }
      :host(.docked.auto-hide) { opacity: 0.96; }
      :host(.docked.auto-hide.dock-right) { transform: translate( calc(100% - 24px), -50% ); }
      :host(.docked.auto-hide.dock-left) { transform: translate( calc(-24px), -50% ); }
      :host(.docked.auto-hide:hover) { transform: translate(0, -50%); transition: transform 0.25s ease; }
      .wrap {
        background: #F0FDF4;
        color: #064E3B; border: 1px solid #86EFAC; border-radius: 14px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.15); padding: 12px;
      }
      .drag-handle { display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; cursor: grab; }
      .title { font-weight: 600; font-size: 13px; color: #14532D; }
      .top { display: flex; gap: 8px; flex-wrap: wrap; }
      button { background: #16A34A; color: #ECFDF5; border: 1px solid #4ADE80;
        border-radius: 10px; padding: 8px 10px; cursor: pointer; }
      button:hover { background: #15803D; }
      button:disabled { background: #A7F3D0; color: #14532D; border-color: #A7F3D0; cursor: not-allowed; }
      .row { margin-top: 10px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .label { font-size: 12px; opacity: 0.9; color: #14532D; }
      .dock { margin-left: auto; }
      input[type=range] { width: 120px; }
      input, select { background: #F0FDF4; color: #14532D; border: 1px solid #86EFAC; border-radius: 10px; padding: 6px 8px; }
      input[type=checkbox] { accent-color: #4ADE80; }
      .radio, .checkbox { display: flex; gap: 8px; align-items: center; }
      .sep { height: 1px; background: #86EFAC; margin: 10px 0; }
    </style>
    <div class="wrap" tabindex="0" aria-label="SNAP Floating Toolbar">
      <div class="drag-handle" id="drag-handle" aria-label="Drag Toolbar">
        <div class="title">SNAP</div>
        <button id="btn-dock" class="dock" aria-label="Dock">Dock</button>
      </div>
      <div class="top" aria-label="Primary AI actions">
        <button id="btn-simplify" aria-label="${t('simplify')}">${t('simplify')}</button>
        <button id="btn-explain" aria-label="${t('explain')}">${t('explain')}</button>
        <button id="btn-summarize" aria-label="${t('summarize')}">${t('summarize')}</button>
        <button id="btn-expand" aria-label="${t('expand')}">${t('expand')}</button>
        <div>
          <button id="btn-translate" aria-label="${t('translate')}">${t('translate')}</button>
          <div id="translate-menu" style="display:none; margin-top:6px;">
            <button id="btn-translate-hi">${t('translateHindi')}</button>
            <button id="btn-translate-kn">${t('translateKannada')}</button>
          </div>
        </div>
        <button id="btn-close" class="dock">${t('close')}</button>
      </div>
      <div class="sep"></div>
      <div class="row" aria-label="Read Aloud">
        <button id="btn-read">${t('readAloud')}</button>
        <button id="btn-stop">${t('stop')}</button>
        <span class="label">${t('rate')}</span><input id="rate" type="range" min="0.8" max="1.6" step="0.05" value="1">
        <span class="label">${t('pitch')}</span><input id="pitch" type="range" min="0.8" max="1.6" step="0.05" value="1">
      </div>
      <div class="row" aria-label="Accessibility Toggles">
        <label><input id="tog-easy" type="checkbox"> ${t('easyRead')}</label>
        <label><input id="tog-dys" type="checkbox"> ${t('dyslexia')}</label>
        <label><input id="tog-contrast" type="checkbox"> ${t('contrast')}</label>
        <label><input id="tog-focus" type="checkbox"> ${t('focus')}</label>
        <label><input id="tog-ruler" type="checkbox"> ${t('ruler')}</label>
      </div>
      <div class="row" aria-label="Size Control">
        <span class="label">${t('size')}</span>
        <input id="size" type="range" min="0.8" max="1.8" step="0.05" value="1">
      </div>
      <div class="sep"></div>
      <div class="row" aria-label="Drawing Tools">
        <button id="pen">Pen</button>
        <button id="highlighter">Highlighter</button>
        <button id="undo">Undo</button>
        <button id="clear">Clear</button>
        <button id="export">Export PDF</button>
      </div>
    </div>
  `;
  overlayRoot.appendChild(toolbarEl);
  document.documentElement.appendChild(host);
  overlayHostEl = host;

  restoreOverlayState();
  initDragAndDock(host);
  initEvents();
  initDrawing(host);

  // Sync control states with current settings
  sendMessage({ type: 'getSettings' }).then(res => {
    if (!res?.ok) return;
    syncOverlayControls(res.settings);
  });
}

function destroyOverlay() {
  try { overlayRoot?.host?.remove(); } catch(e) {}
  overlayRoot = null; toolbarEl = null; overlayHostEl = null;
  try { overlayCanvasHost?.remove(); } catch(e) {}
  overlayCanvasHost = null;
}

function toggleOverlay() {
  if (overlayHostEl) { destroyOverlay(); console.log('[SNAP] Overlay toggled OFF'); }
  else { createOverlay(); console.log('[SNAP] Overlay toggled ON'); }
}

function restoreOverlayState(){
  try {
    chrome.storage.local.get('snap.overlayState').then((res)=>{
      if (res && res['snap.overlayState']) overlayState = res['snap.overlayState'];
      applyOverlayState();
    });
  } catch(_) { applyOverlayState(); }
}

function saveOverlayState(){
  try { chrome.storage.local.set({ 'snap.overlayState': overlayState }); } catch(_) {}
}

function clampToViewport(pos){
  const w = Math.min(overlayHostEl.offsetWidth || 360, window.innerWidth);
  const h = Math.min(overlayHostEl.offsetHeight || 260, window.innerHeight);
  const maxX = Math.max(0, window.innerWidth - w);
  const maxY = Math.max(0, window.innerHeight - h);
  return { x: Math.min(Math.max(0, pos.x), maxX), y: Math.min(Math.max(0, pos.y), maxY) };
}

function applyOverlayState(){
  if (!overlayHostEl) return;
  overlayHostEl.classList.remove('floating','docked','dock-left','dock-right','auto-hide');
  if (overlayState.mode === 'docked'){
    overlayHostEl.classList.add('docked', `dock-${overlayState.dockSide}`);
    if (AUTO_HIDE_ENABLED) overlayHostEl.classList.add('auto-hide');
    // Center vertically
    overlayHostEl.style.top = '50vh'; overlayHostEl.style.left = '';
    overlayHostEl.style.transform = 'translate(0, -50%)';
  } else {
    overlayHostEl.classList.add('floating');
    const p = clampToViewport(overlayState.position);
    overlayState.position = p; // save clamped
    overlayHostEl.style.top = '0px'; overlayHostEl.style.left = '0px';
    overlayHostEl.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  updateDockButton();
}

function updateDockButton(){
  const btn = overlayRoot.getElementById('btn-dock');
  if (!btn) return;
  btn.textContent = overlayState.mode === 'docked' ? 'Undock' : 'Dock';
}

function initDragAndDock(host){
  const handle = overlayRoot.getElementById('drag-handle');
  let dragging = false; let sx=0, sy=0, start={x:0,y:0};
  const onDown = (e)=>{
    if (overlayState.mode !== 'floating') return;
    const interactive = e.target.closest('button, input, select, label, a, textarea');
    if (interactive) return;
    dragging = true; host.classList.add('dragging'); sx = e.clientX; sy = e.clientY; start = { ...overlayState.position };
    e.preventDefault();
  };
  const onMove = (e)=>{
    if (!dragging) return;
    const nx = start.x + (e.clientX - sx);
    const ny = start.y + (e.clientY - sy);
    const p = clampToViewport({ x: nx, y: ny });
    overlayState.position = p;
    host.style.transform = `translate(${p.x}px, ${p.y}px)`;
  };
  const onUp = ()=>{ if (dragging){ dragging=false; host.classList.remove('dragging'); saveOverlayState(); } };
  handle.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  // Keyboard support for dock toggle
  const dockBtn = overlayRoot.getElementById('btn-dock');
  dockBtn?.addEventListener('click', (e)=>{
    if (overlayState.mode === 'floating') setDocked(overlayState.dockSide);
    else setFloating();
  });
  dockBtn?.addEventListener('keydown', (e)=>{ if (e.key==='Enter'||e.key===' '){ e.preventDefault(); dockBtn.click(); }});
  // Alt-click toggles side when docked
  dockBtn?.addEventListener('auxclick', ()=>{});
  dockBtn?.addEventListener('contextmenu', (e)=>{ e.preventDefault(); overlayState.dockSide = overlayState.dockSide==='right'?'left':'right'; applyOverlayState(); saveOverlayState(); });
  // Resize clamp
  window.addEventListener('resize', ()=>{ if (overlayState.mode==='floating'){ const p = clampToViewport(overlayState.position); overlayState.position = p; host.style.transform = `translate(${p.x}px, ${p.y}px)`; saveOverlayState(); } });
}

function setDocked(side='right'){
  overlayState.mode = 'docked'; overlayState.dockSide = side==='left'?'left':'right';
  applyOverlayState(); saveOverlayState();
}

function setFloating(){
  overlayState.mode = 'floating'; applyOverlayState(); saveOverlayState();
}

function selectedTextOrMain() {
  const sel = window.getSelection();
  const text = sel && sel.toString().trim();
  if (text) return text;
  const article = document.querySelector('article') || document.querySelector('main') || document.body;
  return (article.innerText || '').trim().slice(0, 4000);
}

function highlightReplacement(originalNode, newText) {
  const span = document.createElement('span');
  span.setAttribute('data-original', originalNode.innerText);
  span.style.background = 'rgba(255, 196, 0, 0.15)';
  span.style.borderRadius = '6px';
  span.style.padding = '2px 2px';
  span.textContent = newText;
  originalNode.replaceWith(span);
}

// --- Output Panel (bottom-right, dark theme) ---
let outputPanelHost = null;
let outputPanelRoot = null;
let outputPanelContent = null;
function ensureOutputPanel() {
  if (outputPanelHost) return;
  const host = document.createElement('div');
  host.id = 'snap-output-host';
  host.style.position = 'fixed';
  host.style.right = '20px';
  host.style.bottom = '20px';
  host.style.zIndex = '2147483646';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, Arial; }
    .panel { width: 360px; max-height: 45vh; display: flex; flex-direction: column;
      background: #0F172A; color: #E5E7EB; border: 1px solid #1F2937; border-radius: 12px;
      box-shadow: 0 10px 24px rgba(0,0,0,0.5); overflow: hidden; }
    .hd { display:flex; align-items:center; justify-content:space-between; padding: 8px 10px; border-bottom: 1px solid #1F2937; }
    .title { font-size: 13px; color: #E5E7EB; }
    .btns { display:flex; gap:6px; }
    button { background:#0B1220; color:#E5E7EB; border:1px solid #334155; border-radius:8px; padding:4px 8px; cursor:pointer; }
    button:hover { background:#111827; }
    .body { padding: 10px; overflow:auto; }
    .mono { white-space: pre-wrap; line-height: 1.5; }
    .metrics { margin-top:8px; font-size: 12px; color:#93C5FD; }
  `;
  const wrap = document.createElement('div');
  wrap.className = 'panel';
  const hd = document.createElement('div');
  hd.className = 'hd';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'SNAP Output';
  const btns = document.createElement('div');
  btns.className = 'btns';
  const pdf = document.createElement('button'); pdf.textContent = 'Download PDF';
  const close = document.createElement('button'); close.textContent = 'Close';
  close.addEventListener('click', ()=> { try { host.remove(); } catch(e){} outputPanelHost=null; outputPanelRoot=null; outputPanelContent=null; });
  const copy = document.createElement('button'); copy.textContent = 'Copy';
  copy.addEventListener('click', ()=> { if (outputPanelContent) { navigator.clipboard.writeText(outputPanelContent.textContent || ''); } });
  pdf.addEventListener('click', async ()=> {
    try {
      const title = (outputPanelRoot.querySelector('.title')?.textContent || 'SNAP Output');
      const text = (outputPanelContent?.textContent || '').trim();
      const dataUrl = await buildPdfDataUrl(title, text);
      const res = await sendMessage({ type: 'downloadPdf', dataUrl, filename: 'snap-output.pdf' });
      if (!res?.ok) throw new Error(res?.error || 'Download failed');
    } catch(e) { console.error('[SNAP] PDF download failed', e); }
  });
  btns.append(copy, pdf, close);
  hd.append(title, btns);
  const body = document.createElement('div');
  body.className = 'body mono';
  style.setAttribute('data-snap', 'output-style');
  shadow.append(style, wrap);
  wrap.append(hd, body);
  document.documentElement.appendChild(host);
  outputPanelHost = host; outputPanelRoot = shadow; outputPanelContent = body;
}

function showOutputInPanel(titleText, text, metrics) {
  ensureOutputPanel();
  const titleEl = outputPanelRoot.querySelector('.title');
  const body = outputPanelContent;
  if (!titleEl || !body) return;
  titleEl.textContent = titleText || 'SNAP Output';
  body.textContent = text || '';
  if (metrics && (metrics.flesch || metrics.smog)) {
    const m = document.createElement('div'); m.className='metrics';
    m.textContent = `Flesch ${metrics.flesch ?? '-'}, SMOG ${metrics.smog ?? '-'}`;
    body.appendChild(m);
  }
}

// Build a minimal single/multi-page PDF data URL from plain text
async function buildPdfDataUrl(title, text) {
  function escPdf(str){
    return (str||'')
      .replace(/[\\\(\)\r\n]/g, m => ({ '\\':'\\\\', '(':'\\(', ')':'\\)', '\r':' ', '\n':'\\n' }[m]))
      .replace(/[^\x20-\x7E]/g,'?');
  }
  function wrapLines(s, max=90){
    const words = (s||'').split(/\s+/);
    const lines=[]; let cur='';
    for (const w of words){
      if (!w) continue; const add = cur? cur+" "+w : w;
      if (add.length > max) { if (cur) lines.push(cur); cur = w; }
      else { cur = add; }
    }
    if (cur) lines.push(cur);
    return lines;
  }
  const pageW = 595, pageH = 842; // A4 in points
  const marginL = 50, marginT = 812; // from bottom-left
  const leading = 14;
  const titleLines = wrapLines(title||'SNAP Output', 70);
  const bodyLines = wrapLines(text||'', 90);
  const linesPerPage = Math.max(1, Math.floor((marginT - 40) / leading) - titleLines.length - 1);
  const pages = [];
  for (let i=0;i<bodyLines.length;i+=linesPerPage) pages.push(bodyLines.slice(i, i+linesPerPage));
  if (pages.length === 0) pages.push([]);

  const objects = [];
  const pushObj = (s) => { objects.push(s + "\n"); };

  // Prepare content objects
  const contentObjs = pages.map((lines)=>{
    const parts = [];
    parts.push('BT');
    parts.push('/F1 16 Tf');
    parts.push(`${marginL} ${marginT} Td`);
    parts.push(`(${escPdf(titleLines.join(' '))}) Tj`);
    parts.push('0 -24 Td');
    parts.push('/F1 12 Tf');
    parts.push(`${leading} TL`);
    // add each body line
    for (const line of lines){
      parts.push('T*');
      parts.push(`(${escPdf(line)}) Tj`);
    }
    parts.push('ET');
    const content = parts.join('\n');
    return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });

  // Header with binary marker
  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';

  // 1: Catalog, 2: Pages, 3..: Page and Content pairs, last: Font
  const pageCount = contentObjs.length;
  pushObj('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
  pushObj(`2 0 obj << /Type /Pages /Kids [${Array.from({length:pageCount},(_,k)=>`${3 + k*2} 0 R`).join(' ')}] /Count ${pageCount} >> endobj`);
  for (let i=0;i<pageCount;i++){
    const pageObj = 3 + i*2;
    const contObj = 4 + i*2;
    pushObj(`${pageObj} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Contents ${contObj} 0 R /Resources << /Font << /F1 ${3+pageCount*2} 0 R >> >> >> endobj`);
    pushObj(`${contObj} 0 obj ${contentObjs[i]} endobj`);
  }
  pushObj(`${3+pageCount*2} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj`);

  // Compute xref offsets
  const encoder = new TextEncoder();
  const bodyStr = objects.join('');
  const offsets = [];
  let pos = header.length;
  for (const obj of objects){
    offsets.push(pos);
    pos += encoder.encode(obj).length;
  }

  let xref = `xref\n0 ${offsets.length+1}\n`;
  xref += '0000000000 65535 f \n';
  for (const off of offsets){ xref += `${String(off).padStart(10,'0')} 00000 n \n`; }
  const startXref = header.length + encoder.encode(bodyStr).length;
  const trailer = `trailer << /Size ${offsets.length+1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF`;
  const pdfStr = header + bodyStr + xref + trailer;
  const blob = new Blob([pdfStr], { type: 'application/pdf' });
  const dataUrl = await new Promise((resolve)=>{ const fr = new FileReader(); fr.onload = ()=> resolve(fr.result); fr.readAsDataURL(blob); });
  return dataUrl;
}

// Build a single-page PDF from an image data URL (fits image on page)
async function buildImagePdfDataUrlFromDataUrl(imgDataUrl) {
  // Load image to get dimensions and convert to JPEG for /DCTDecode
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = ()=> resolve(i); i.onerror = reject; i.src = imgDataUrl; });
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
  const jpegB64 = jpegUrl.split(',')[1];
  const jpegBin = atob(jpegB64);
  const jpegBytes = new Uint8Array(jpegBin.length);
  for (let i=0;i<jpegBin.length;i++) jpegBytes[i] = jpegBin.charCodeAt(i);

  const pageW = 595, pageH = 842; // A4
  const margin = 20; const maxW = pageW - margin*2; const maxH = pageH - margin*2;
  let drawW = maxW, drawH = Math.round(img.height * (maxW / img.width));
  if (drawH > maxH) { drawH = maxH; drawW = Math.round(img.width * (maxH / img.height)); }
  const drawX = Math.round((pageW - drawW)/2), drawY = Math.round((pageH - drawH)/2);

  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let lengthSoFar = 0;
  const pushStr = (s) => { const b = enc.encode(s); chunks.push(b); lengthSoFar += b.length; };
  const markObj = (s) => { offsets.push(lengthSoFar); pushStr(s + '\n'); };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  markObj('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
  markObj('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj');
  markObj(`3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >> endobj`);
  // Image object header
  offsets.push(lengthSoFar);
  pushStr(`4 0 obj << /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  // Image binary
  chunks.push(jpegBytes); lengthSoFar += jpegBytes.length;
  pushStr(`\nendstream\nendobj\n`);
  // Content stream
  const content = ['q', `${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm`, '/Im0 Do', 'Q'].join('\n');
  markObj(`5 0 obj << /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj`);

  // Build xref
  const bodyBytes = concatBytes(chunks);
  let xref = `xref\n0 ${offsets.length+1}\n`;
  xref += '0000000000 65535 f \n';
  for (const off of offsets){ xref += `${String(off).padStart(10,'0')} 00000 n \n`; }
  const trailer = `trailer << /Size ${offsets.length+1} /Root 1 0 R >>\nstartxref\n${bodyBytes.length}\n%%EOF`;
  const finalBytes = concatBytes([bodyBytes, enc.encode(xref), enc.encode(trailer)]);
  const blob = new Blob([finalBytes], { type: 'application/pdf' });
  const dataUrl = await new Promise((resolve)=>{ const fr = new FileReader(); fr.onload = ()=> resolve(fr.result); fr.readAsDataURL(blob); });
  return dataUrl;
}

function concatBytes(arrays){
  let total = 0; for (const a of arrays) total += a.length;
  const out = new Uint8Array(total); let off = 0; for (const a of arrays){ out.set(a, off); off += a.length; }
  return out;
}

function initEvents() {
  const $ = (id) => overlayRoot.getElementById(id);
  $('btn-translate').addEventListener('click', () => {
    const menu = $('translate-menu');
    menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
  });
  $('btn-close').addEventListener('click', () => { destroyOverlay(); console.log('[SNAP] Overlay closed'); });
  $('btn-dock').addEventListener('click', () => {
    // Dock to top-right
    if (overlayHostEl) {
      overlayHostEl.style.top = '20px';
      overlayHostEl.style.left = (window.innerWidth - 380) + 'px';
    }
  });

  async function ai(type, extra = {}) {
    const text = selectedTextOrMain();
    const res = await sendMessage({ type: 'aiRequest', actionType: type, payload: { text, ...extra } });
    if (!res?.ok) {
      const sel = window.getSelection();
      const rect = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : { left: 20, bottom: 60 };
      const tip = document.createElement('div');
      tip.textContent = 'AI error: ' + (res?.error || 'Unknown error');
      tip.style.position = 'fixed';
      tip.style.left = (rect.left || 20) + 'px';
      tip.style.top = ((rect.bottom || 60) + 6) + 'px';
      tip.style.background = 'rgba(100,0,0,0.9)';
      tip.style.color = '#fff'; tip.style.padding = '8px 10px'; tip.style.border = '1px solid #b00'; tip.style.borderRadius = '10px';
      tip.style.zIndex = '2147483647'; tip.style.maxWidth = '360px';
      document.body.appendChild(tip);
      setTimeout(() => tip.remove(), 6000);
      return;
    }
    const titles = { simplify: 'Simplified', explain: 'Explanation', summarize: 'Summary', expand: 'Expanded', translate: 'Translation' };
    showOutputInPanel(titles[type] || 'SNAP Output', res.output, res.metrics);
  }

  $('btn-simplify').addEventListener('click', () => ai('simplify'));
  $('btn-explain').addEventListener('click', () => ai('explain'));
  $('btn-summarize').addEventListener('click', () => ai('summarize'));
  $('btn-expand').addEventListener('click', () => ai('expand'));
  $('btn-translate-hi').addEventListener('click', () => ai('translate', { lang: 'hi' }));
  $('btn-translate-kn').addEventListener('click', () => ai('translate', { lang: 'kn' }));

  $('btn-read').addEventListener('click', () => {
    const text = selectedTextOrMain();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = parseFloat($('rate').value);
    utter.pitch = parseFloat($('pitch').value);
    // Try language detection: simple check for Devanagari/Kannada blocks
    if (/\p{Script=Devanagari}/u.test(text)) utter.lang = 'hi-IN';
    else if (/\p{Script=Kannada}/u.test(text)) utter.lang = 'kn-IN';
    else utter.lang = 'en-US';
    window.speechSynthesis.speak(utter);
  });
  $('btn-stop').addEventListener('click', () => {
    window.speechSynthesis.cancel();
  });

  // Accessibility toggles synced to storage
  $('tog-easy').addEventListener('change', async (e) => sendMessage({ type: 'setSettings', patch: { easyRead: e.target.checked } }).then(loadSettings));
  $('tog-dys').addEventListener('change', async (e) => sendMessage({ type: 'setSettings', patch: { dyslexiaFont: e.target.checked } }).then(loadSettings));
  $('tog-contrast').addEventListener('change', async (e) => sendMessage({ type: 'setSettings', patch: { highContrast: e.target.checked } }).then(loadSettings));
  $('tog-focus').addEventListener('change', async (e) => sendMessage({ type: 'setSettings', patch: { focusMode: e.target.checked } }).then(loadSettings));
  $('tog-ruler').addEventListener('change', async (e) => sendMessage({ type: 'setSettings', patch: { readingRuler: e.target.checked } }).then(loadSettings));

  $('size').addEventListener('input', async (e) => sendMessage({ type: 'setSettings', patch: { fontScale: parseFloat(e.target.value) } }).then(loadSettings));
}

function syncOverlayControls(settings){
  if (!overlayRoot) return;
  const get = (id) => overlayRoot.getElementById(id);
  try {
    const map = [
      ['tog-easy', !!settings.easyRead],
      ['tog-dys', !!settings.dyslexiaFont],
      ['tog-contrast', !!settings.highContrast],
      ['tog-focus', !!settings.focusMode],
      ['tog-ruler', !!settings.readingRuler]
    ];
    map.forEach(([id, val]) => { const el = get(id); if (el) el.checked = !!val; });
    const size = get('size'); if (size && typeof settings.fontScale === 'number') size.value = String(settings.fontScale);
  } catch(e){}
}

function initDrawing(host) {
  const canvasHost = document.createElement('div');
  canvasHost.id = 'snap-canvas-host';
  overlayCanvasHost = canvasHost;
  const shadow = canvasHost.attachShadow({ mode: 'open' });
  const canvas = document.createElement('canvas');
  const style = document.createElement('style');
  style.textContent = `
    :host { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 2147483646; }
    canvas { width: 100%; height: 100%; }
  `;
  shadow.append(style, canvas);
  document.documentElement.appendChild(canvasHost);

  const ctx = canvas.getContext('2d');
  let penColor = 'rgba(255, 220, 0, 0.9)';
  let penWidth = 3;
  let isDrawing = false;
  let paths = JSON.parse(localStorage.getItem('snap.paths.' + location.href) || '[]');

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.scale(dpr, dpr);
    redraw();
  }
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paths.forEach(p => {
      ctx.strokeStyle = p.color; ctx.lineWidth = p.width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      p.points.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
      ctx.stroke();
    });
  }
  resize();
  window.addEventListener('resize', resize);

  function pointer(el, enable) { el.style.pointerEvents = enable ? 'auto' : 'none'; }
  pointer(canvasHost, false);
  canvas.addEventListener('pointerdown', (e) => { isDrawing = true; const p = { color: penColor, width: penWidth, points: [{ x: e.offsetX, y: e.offsetY }] }; paths.push(p); });
  canvas.addEventListener('pointermove', (e) => { if (!isDrawing) return; const p = paths[paths.length - 1]; p.points.push({ x: e.offsetX, y: e.offsetY }); redraw(); });
  canvas.addEventListener('pointerup', () => { isDrawing = false; localStorage.setItem('snap.paths.' + location.href, JSON.stringify(paths)); });

  const $ = (id) => overlayRoot.getElementById(id);
  $('pen').addEventListener('click', () => { penColor = 'rgba(255, 220, 0, 0.9)'; penWidth = 3; pointer(canvasHost, true); });
  $('highlighter').addEventListener('click', () => { penColor = 'rgba(0, 196, 255, 0.25)'; penWidth = 16; pointer(canvasHost, true); });
  $('undo').addEventListener('click', () => { if (paths.length) { paths.pop(); redraw(); localStorage.setItem('snap.paths.' + location.href, JSON.stringify(paths)); } });
  $('clear').addEventListener('click', () => { paths = []; redraw(); localStorage.removeItem('snap.paths.' + location.href); });
  $('export').addEventListener('click', async () => {
    try {
      // Request background to capture the visible page (excludes overlay drawings)
      // Hide overlay UI so it's not captured in the screenshot
      await hideUiForCapture();
      const res = await sendMessage({ type: 'capturePage' });
      if (!res?.ok || !res.dataUrl) throw new Error(res?.error || 'Capture failed');
      const imgUrl = res.dataUrl;
      const pdfUrl = await buildImagePdfDataUrlFromDataUrl(imgUrl);
      const dl = await sendMessage({ type: 'downloadPdf', dataUrl: pdfUrl, filename: 'snap-page.pdf' });
      if (!dl?.ok) throw new Error(dl?.error || 'Download failed');
    } catch (e) {
      console.error('SNAP export PDF failed', e);
    }
    finally {
      // Restore overlay visibility
      restoreUiAfterCapture();
    }
  });
  window.addEventListener('keydown', (e)=>{ if(e.key==='Escape') pointer(canvasHost,false); });

  drawingManager = {
    getAnnotations: () => paths.slice()
  };
}

async function hideUiForCapture(){
  const ids = ['snap-overlay-host','snap-canvas-host','snap-output-host','snap-focus-host'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.dataset.snapOldDisplay = el.style.display || ''; el.style.display = 'none'; }
  });
  // Wait for style flush and paint
  await new Promise(r => requestAnimationFrame(()=> r()));
  await new Promise(r => setTimeout(r, 80));
}

function restoreUiAfterCapture(){
  const ids = ['snap-overlay-host','snap-canvas-host','snap-output-host','snap-focus-host'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.style.display = el.dataset.snapOldDisplay || ''; delete el.dataset.snapOldDisplay; }
  });
}

// Focus mode overlay: dims outside of a paragraph or a horizontal ruler band
let focusOverlayHost = null;
let focusOverlayRoot = null;
let focusHighlightEl = null;
let focusActive = false;
let focusUseRuler = false;
const FOCUS_Z = 2147483645;
const FOCUS_BAND_HEIGHT = 140; // px
let focusLastX = null;
let focusLastY = null;

function ensureFocusOverlay() {
  if (focusOverlayHost) return;
  const host = document.createElement('div');
  host.id = 'snap-focus-host';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { position: fixed; left:0; top:0; width:100vw; height:100vh; pointer-events:none; z-index:${FOCUS_Z}; }
    .spot { position: fixed; left:0; top:0; width:0; height:0; border-radius: 8px; box-shadow: 0 0 0 9999px rgba(0,0,0,0.35); }
  `;
  const spot = document.createElement('div');
  spot.className = 'spot';
  shadow.append(style, spot);
  document.documentElement.appendChild(host);
  focusOverlayHost = host;
  focusOverlayRoot = shadow;
  focusHighlightEl = spot;
}

function destroyFocusOverlay() {
  try { focusOverlayHost?.remove(); } catch(e) {}
  focusOverlayHost = null; focusOverlayRoot = null; focusHighlightEl = null;
}

function setFocusRect(rect) {
  if (!focusHighlightEl || !rect) return;
  focusHighlightEl.style.left = rect.left + 'px';
  focusHighlightEl.style.top = rect.top + 'px';
  focusHighlightEl.style.width = rect.width + 'px';
  focusHighlightEl.style.height = rect.height + 'px';
}

function rectForBand(y, height = FOCUS_BAND_HEIGHT) {
  const top = Math.max(0, Math.min(window.innerHeight - height, y - height / 2));
  return { left: 0, top, width: window.innerWidth, height };
}

function rectForBandInRect(y, containerRect, height = FOCUS_BAND_HEIGHT) {
  if (!containerRect) return rectForBand(y, height);
  const minTop = containerRect.top;
  const maxTop = containerRect.top + containerRect.height - height;
  const top = Math.max(minTop, Math.min(maxTop, y - height / 2));
  return { left: containerRect.left, top, width: containerRect.width, height };
}

function rectForElement(el) {
  const r = el?.getBoundingClientRect?.();
  if (!r) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function nearestTextContainer(el) {
  const isTarget = (n) => n && (
    ['P','LI','BLOCKQUOTE','PRE','H1','H2','H3','H4','H5','H6'].includes(n.tagName)
    || n.getAttribute('role') === 'article'
  );
  let n = el;
  while (n && n !== document.body) {
    if (isTarget(n)) return n;
    n = n.parentElement;
  }
  return document.querySelector('article, main, body');
}

function handleMouseMove(e) {
  if (!focusActive) return;
  focusLastX = e.clientX; focusLastY = e.clientY;
  if (focusUseRuler) {
    setFocusRect(rectForBand(e.clientY));
  } else {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const target = nearestTextContainer(el);
    const rect = rectForElement(target);
    if (!rect) return;
    const isLarge = rect.height > 300 || ((target?.innerText?.length) || 0) > 800;
    if (isLarge) {
      setFocusRect(rectForBandInRect(e.clientY, rect));
    } else {
      setFocusRect(rect);
    }
  }
}

function setFocusModeActive(enabled, useRuler) {
  focusActive = !!enabled; focusUseRuler = !!useRuler;
  if (!focusActive) {
    window.removeEventListener('mousemove', handleMouseMove, true);
    window.removeEventListener('scroll', handleScrollReposition, true);
    window.removeEventListener('resize', handleScrollReposition, true);
    destroyFocusOverlay();
    return;
  }
  ensureFocusOverlay();
  window.addEventListener('mousemove', handleMouseMove, true);
  window.addEventListener('scroll', handleScrollReposition, true);
  window.addEventListener('resize', handleScrollReposition, true);
  // Initialize position
  const initY = Math.floor(window.innerHeight / 3);
  if (focusUseRuler) setFocusRect(rectForBand(initY));
  else setFocusRect(rectForElement(nearestTextContainer(document.elementFromPoint(window.innerWidth/2, initY))));
}

function handleScrollReposition() {
  if (!focusActive) return;
  const x = focusLastX ?? Math.floor(window.innerWidth / 2);
  const y = focusLastY ?? Math.floor(window.innerHeight / 3);
  if (focusUseRuler) {
    setFocusRect(rectForBand(y));
    return;
  }
  const el = document.elementFromPoint(x, y);
  const target = nearestTextContainer(el);
  const rect = rectForElement(target);
  if (!rect) return;
  const isLarge = rect.height > 300 || ((target?.innerText?.length) || 0) > 800;
  if (isLarge) setFocusRect(rectForBandInRect(y, rect));
  else setFocusRect(rect);
}

(async function main() {
  ensureStyleHost();
  await loadSettings();
  // Do not auto-open; use Alt+X or popup Toggle Overlay
  window.addEventListener('keydown', (e)=>{ if (e.key === 'Escape') { destroyOverlay(); console.log('[SNAP] Overlay closed via ESC'); } });
  window.addEventListener('pagehide', () => { destroyOverlay(); });
  window.addEventListener('beforeunload', () => { destroyOverlay(); });
})();

// React to settings updates from popup/options via storage changes
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    console.log('[SNAP] storage.onChanged', changes);
    if (
      'easyRead' in changes ||
      'dyslexiaFont' in changes ||
      'highContrast' in changes ||
      'focusMode' in changes ||
      'readingRuler' in changes ||
      'fontScale' in changes ||
      'language' in changes
    ) {
      loadSettings();
      // Also reflect in overlay controls when open
      sendMessage({ type: 'getSettings' }).then(res => { if (res?.ok) syncOverlayControls(res.settings); });
      if ('focusMode' in changes || 'readingRuler' in changes) {
        const fm = 'focusMode' in changes ? changes.focusMode.newValue : undefined;
        const rr = 'readingRuler' in changes ? changes.readingRuler.newValue : undefined;
        // When either changes, recompute activation using latest settings
        sendMessage({ type: 'getSettings' }).then(res => { if (res?.ok) setFocusModeActive(!!res.settings.focusMode, !!res.settings.readingRuler); });
      }
    }
  });
} catch (e) {
  // Ignore if storage not available in this context
}

// Listen for popup commands (TTS, AI proxy)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'tts') {
        if (msg.cmd === 'start') {
          const text = selectedTextOrMain();
          const u = new SpeechSynthesisUtterance(text);
          u.rate = msg.rate || 1; u.pitch = msg.pitch || 1;
          if (/\p{Script=Devanagari}/u.test(text)) u.lang = 'hi-IN';
          else if (/\p{Script=Kannada}/u.test(text)) u.lang = 'kn-IN';
          else u.lang = 'en-US';
          window.speechSynthesis.speak(u);
          sendResponse({ ok: true });
        } else if (msg.cmd === 'stop') {
          window.speechSynthesis.cancel();
          sendResponse({ ok: true });
        }
      } else if (msg.type === 'aiProxy') {
        const { actionType, payload } = msg;
        const text = selectedTextOrMain();
        const res = await new Promise(r=> chrome.runtime.sendMessage({ type: 'aiRequest', actionType, payload: { text, ...(payload||{}) } }, rr=> r(rr)));
        sendResponse(res);
      }
    } catch (e) {
      sendResponse({ ok: false, error: e.message || String(e) });
    }
  })();
  return true;
});

// Receive toggle from background/popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'toggleOverlay') { toggleOverlay(); sendResponse?.({ ok: true }); return true; }
});
