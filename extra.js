const FOLDERS = { '': '#9CA3AF', IDs: '#6366F1', Receipts: '#10B981', Forms: '#F59E0B', Contracts: '#EC4899' };
let cfg = {}, folder = '', stream, timer;
try { cfg = JSON.parse(localStorage.cfg || '{}'); } catch {}
const setCfg = (k, v) => { cfg[k] = v; try { localStorage.cfg = JSON.stringify(cfg); } catch {} };
const image = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const stopCam = () => { clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; };
const folderSelect = () => { const s = el('select', { ariaLabel: 'Folder', onchange: () => doc.folder = s.value }, ...Object.keys(FOLDERS).map(f => el('option', { value: f, textContent: f || 'No folder' }))); s.value = doc.folder || ''; return s; };
const check = (label, key) => { const i = el('input', { type: 'checkbox', checked: !!cfg[key], onchange: () => setCfg(key, i.checked) }); return el('label', { className: 'btn row' }, i, label); };
function beep() { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 900; o.start(); o.stop(a.currentTime + .07); o.onended = () => a.close(); }

// Live camera. retake = page index; id = ID card mode
async function camera(retake, id) {
  stopCam(); doc ||= blank();
  let facing = 'environment', torch = false, shots = [], shape, since = 0, anchor, locked;
  const video = el('video', { playsInline: true, muted: true }), over = el('canvas'), box = el('div', { className: 'view guide' }, video, over);
  const auto = check('Auto capture', 'auto'), done = btn('Done', finish, 'pri'), flash = btn('Torch', async () => { try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torch = !torch }] }); } catch { toast('Torch not supported'); } });
  app.replaceChildren(el('p', { textContent: id ? 'Capture the front, then the back' : 'Hold steady over your page' }), box,
    row(btn('Shutter', shoot, 'pri'), done, auto, flash, btn('Flip', () => { facing = facing === 'user' ? 'environment' : 'user'; open(); }), btn('Grid', () => box.classList.toggle('guide')), btn('Use a photo', () => { stopCam(); id ? idFiles() : cam.click(); })));
  async function open() {
    stopCam();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 2560 }, height: { ideal: 1920 } } });
      if (!box.isConnected) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; await video.play(); flash.disabled = !s.getVideoTracks()[0].getCapabilities?.().torch; tick();
    } catch { toast('Camera unavailable. Tap "Use a photo" instead.'); }
  }
  async function shoot() {
    if (!video.videoWidth) return;
    const c = canvas(video.videoWidth, video.videoHeight); c.getContext('2d').drawImage(video, 0, 0);
    box.classList.add('flash'); setTimeout(() => box.classList.remove('flash'), 120); if (cfg.sound) beep();
    locked = anchor; since = 0; shots.push(await toBlob(c)); done.textContent = `Done (${shots.length})`;
    if (retake !== undefined || (id && shots.length === 2)) finish();
  }
  async function tick() {
    auto.firstChild.disabled = !cvReady;
    const W = video.videoWidth, H = video.videoHeight, k = 480 / W;
    if (cvReady && W) {
      const s = canvas(480, Math.round(H*k)); s.getContext('2d').drawImage(video, 0, 0, s.width, s.height);
      const q = await ask({ op: 'detect', img: pixels(s), pass: 0 }).catch(() => null);
      if (!box.isConnected || !stream) return;
      const next = q?.map(p => ({ x: p.x/k, y: p.y/k })), moved = (a, b) => a && b ? Math.max(...a.map((p, i) => Math.hypot(p.x-b[i].x, p.y-b[i].y))) / W : 1;
      if (moved(next, locked) > .1) locked = null;
      if (moved(next, anchor) > .025) { anchor = next; since = Date.now(); }
      shape = next && (shape ? next.map((p, i) => ({ x: (p.x + shape[i].x)/2, y: (p.y + shape[i].y)/2 })) : next);
      over.width = W; over.height = H; const g = over.getContext('2d');
      if (shape) {
        g.beginPath(); shape.forEach(p => g.lineTo(p.x, p.y)); g.closePath(); g.fillStyle = '#6366f144'; g.strokeStyle = '#6366F1'; g.lineWidth = W/150; g.shadowColor = '#6366F1'; g.shadowBlur = 20; g.fill(); g.stroke();
        const t = (Date.now() - since) / 1200;
        if (cfg.auto && !locked) { g.beginPath(); g.arc(W/2, H/2, W/12, -1.57, -1.57 + 6.28*Math.min(1, t)); g.strokeStyle = '#10B981'; g.lineWidth = W/60; g.stroke(); if (t >= 1) await shoot(); }
      }
    }
    if (stream) timer = setTimeout(tick, 150);
  }
  async function finish() {
    stopCam(); const out = [];
    for (const b of shots) { const c = await crop(await load(b), id ? 85.6/54 : undefined); if (c) out.push(c); }
    if (id) return idCard(out);
    const pages = []; for (const c of out) pages.push({ base: await toBlob(c), filter: 'Original', b: 0, c: 0 });
    if (pages.length) retake === undefined ? doc.pages.push(...pages) : doc.pages[retake] = pages[0];
    doc.pages.length ? edit() : home();
  }
  open();
}
// ID card: both sides side by side on A4
async function idCard(sides) {
  if (sides.length < 2) { toast('ID card needs a front and a back'); return home(); }
  const a4 = canvas(1240, 1754), g = a4.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1240, 1754);
  sides.slice(0, 2).forEach((c, i) => { const s = Math.min(560/c.width, 560/c.height); g.drawImage(c, 40 + i*600, 120, c.width*s, c.height*s); });
  doc = { ...blank(), name: 'ID card', folder: 'IDs', pages: [{ base: await toBlob(a4), filter: 'Original', b: 0, c: 0 }] }; edit();
}
function idFiles() {
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, onchange: async () => { const out = []; for (const f of [...input.files].slice(0, 2)) { const c = await crop(await load(f), 85.6/54); if (c) out.push(c); } idCard(out); } });
  app.replaceChildren(el('p', { textContent: 'Choose two photos: front, then back.' }), row(input));
}
// Signature: draw or upload, then drag and size
function sign(page) {
  const pad = canvas(600, 240), g = pad.getContext('2d'); pad.className = 'crop'; pad.style.background = '#fff';
  g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#111'; let down = false, inked = false;
  const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX-r.left)*600/r.width, (e.clientY-r.top)*240/r.height]; };
  pad.onpointerdown = e => { down = inked = true; g.beginPath(); g.moveTo(...at(e)); };
  pad.onpointermove = e => { if (down) { g.lineTo(...at(e)); g.stroke(); } };
  pad.onpointerup = pad.onpointercancel = () => down = false;
  const up = el('input', { type: 'file', accept: 'image/*', ariaLabel: 'Upload signature', onchange: async () => {
    const c = await load(up.files[0], 600), d = pixels(c);
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i] + d.data[i+1] + d.data[i+2] > 560) d.data[i+3] = 0;
    c.getContext('2d').putImageData(d, 0, 0); place(page, c.toDataURL()); } });
  app.replaceChildren(el('p', { textContent: 'Draw your signature, or upload one' }), pad, row(btn('Place it', () => inked ? place(page, pad.toDataURL()) : toast('Draw first'), 'pri'), up, btn('Remove signatures', () => { page.sig = []; edit(); }), btn('Cancel', edit)));
}
async function place(page, url) {
  const s = { url, x: .3, y: .7, w: .35 }, base = await render(page); base.className = 'crop'; base.style.width = '100%';
  const im = el('img', { src: url, alt: 'Signature', draggable: false, style: 'position:absolute;touch-action:none;border:1px dashed #6366F1;cursor:move' });
  const box = el('div', { style: 'position:relative' }, base, im), put = () => Object.assign(im.style, { left: s.x*100 + '%', top: s.y*100 + '%', width: s.w*100 + '%' });
  im.onpointerdown = e => im.setPointerCapture(e.pointerId);
  im.onpointermove = e => { if (!im.hasPointerCapture(e.pointerId)) return; const r = box.getBoundingClientRect(); s.x = Math.max(0, Math.min(1-s.w, (e.clientX-r.left)/r.width - s.w/2)); s.y = Math.max(0, Math.min(.95, (e.clientY-r.top)/r.height)); put(); };
  app.replaceChildren(box, row(el('input', { type: 'range', min: 10, max: 80, value: 35, ariaLabel: 'Signature size', oninput: e => { s.w = e.target.value/100; put(); } }), btn('Apply', () => { (page.sig ||= []).push(s); edit(); }, 'pri'), btn('Cancel', edit))); put();
}
async function ocr(page) {
  toast('Reading text. The first run needs internet.');
  try {
    if (!window.Tesseract) await new Promise((res, rej) => document.head.append(el('script', { src: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', onload: res, onerror: rej })));
    const { data } = await Tesseract.recognize(await render(page), 'eng');
    const area = el('textarea', { value: data.text, rows: 14, style: 'width:100%' });
    app.replaceChildren(area, row(btn('Copy to clipboard', () => navigator.clipboard.writeText(area.value).then(() => toast('Copied'), () => { area.select(); toast('Select and copy manually'); }), 'pri'), btn('Back', edit)));
  } catch { toast('Text reading failed. Check your connection and retry.'); }
}
async function print_() {
  const imgs = []; for (const p of doc.pages) { const i = el('img', { src: (await render(p)).toDataURL('image/jpeg', .92) }); await i.decode(); imgs.push(i); }
  $('#print').replaceChildren(...imgs); window.print();
}
// Navigation screens
const screen = (title, ...kids) => { stopCam(); doc = null; app.replaceChildren(el('h1', { textContent: title }), ...kids); };
const folders = () => screen('Folders', ...['', ...Object.keys(FOLDERS).slice(1)].map(f => row(btn(f || 'All documents', () => { folder = f; home(); }), el('b', { textContent: '●', style: 'color:' + FOLDERS[f] }))));
const tools = () => screen('Tools', row(btn('ID card scan', () => { camera(undefined, true); }), btn('Import images', () => files.click())), el('p', { textContent: 'Signature and text reading are on each page of a document. Watermark and print are at the document level.' }));
function settings() {
  const r = el('select', { ariaLabel: 'Paper ratio', onchange: () => setCfg('ratio', r.value) }, ...[['Natural shape', 0], ['A4', 1.4142], ['Letter', 1.2941], ['ID card', 1.5852]].map(([t, v]) => el('option', { textContent: t, value: v })));
  r.value = cfg.ratio || 0;
  screen('Settings', row('Crop shape', r), row(check('Shutter sound', 'sound')), row(btn('Clear sample documents', async () => { for (const d of await store('readonly', s => s.getAll())) if (d.sample) await store('readwrite', s => s.delete(d.id)); toast('Samples cleared'); home(); })));
}
$('#nav').append(btn('☰ Collapse', () => $('#nav').classList.toggle('min'), 'fold'), btn('▤ Documents', () => { folder = ''; home(); }), btn('▣ Folders', folders), btn('＋ Scan', () => { doc = null; camera(); }, 'scan'), btn('✦ Tools', tools), btn('⚙ Settings', settings));
(async () => {
  if (!cfg.seeded && !(await store('readonly', s => s.count()))) {
    for (const [i, [name, folder]] of [['Sample receipt', 'Receipts'], ['Sample contract', 'Contracts']].entries()) {
      const c = canvas(600, 800), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 800); g.fillStyle = '#111'; g.font = 'bold 36px sans-serif'; g.fillText(name, 50, 80);
      g.font = '22px sans-serif'; for (let y = 150; y < 700; y += 45) g.fillText('This is example text for testing.', 50, y);
      const blob = await toBlob(c); await store('readwrite', s => s.put({ id: i+1, name, folder, sample: true, date: Date.now(), thumb: blob, pages: [{ base: blob, filter: 'Original', b: 0, c: 0 }] }));
    }
    setCfg('seeded', true);
  }
  home();
})();
