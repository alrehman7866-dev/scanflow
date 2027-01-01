const $ = s => document.querySelector(s), app = $('#app');
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const btn = (t, onclick, className = '') => el('button', { textContent: t, onclick, className });
const row = (...k) => el('div', { className: 'row' }, ...k);
function toast(msg, action, fn) {
  const box = el('div', {}, msg); if (action) box.append(btn(action, () => { fn(); box.remove(); }));
  $('#toast').replaceChildren(box); setTimeout(() => box.remove(), 5000);
}
// Storage
const db = new Promise((res, rej) => { const r = indexedDB.open('scanflow', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const store = async (mode, fn) => { const t = (await db).transaction('docs', mode), q = fn(t.objectStore('docs'));
  return new Promise((res, rej) => { t.oncomplete = () => res(q.result); t.onabort = () => rej(t.error); }); };
// Worker
const w = new Worker('worker.js'), jobs = {}; let cvReady = false, seq = 0;
w.onmessage = ({ data }) => {
  if (data.ready) { cvReady = true; toast('Auto crop is ready'); }
  else if (data.failed) toast('Auto crop unavailable. You can still scan without it.');
  else { const j = jobs[data.id]; delete jobs[data.id]; data.err ? j.rej(data.err) : j.res(data.out); }
};
const ask = msg => new Promise((res, rej) => { jobs[++seq] = { res, rej }; w.postMessage({ ...msg, id: seq }); });
// Canvas
const canvas = (width, height) => el('canvas', { width, height });
const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
const toBlob = c => new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
async function load(blob, max = 2400) {
  const b = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(b.width, b.height)), c = canvas(Math.round(b.width * k), Math.round(b.height * k));
  c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}
async function render(page) {
  const sh = (page.sharp || 0) / 100;
  const c = await load(page.base), d = pixels(c), p = d.data, W = c.width, H = c.height, f = page.filter;
  const lum = i => .299 * p[i] + .587 * p[i+1] + .114 * p[i+2];
  let sum;
  if (f === 'B&W') { sum = new Float64Array((W+1) * (H+1));
    for (let y = 0; y < H; y++) for (let x = 0, r = 0; x < W; x++) { r += lum((y*W+x)*4); sum[(y+1)*(W+1)+x+1] = sum[y*(W+1)+x+1] + r; } }
  const R = Math.max(8, W >> 6), con = 1 + page.c / 100;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y*W+x)*4; let v = [p[i], p[i+1], p[i+2]];
    if (f === 'Gray') v.fill(lum(i));
    if (f === 'Lighten') v = v.map(n => n * .75 + 64);
    if (f === 'Magic') { const g = lum(i); v = v.map(n => ((g + (n - g) * 1.35) - 25) * 255 / 180); }
    if (sum) { const a = Math.max(0, x-R), b = Math.min(W, x+R), t = Math.max(0, y-R), u = Math.min(H, y+R), S = (X, Y) => sum[Y*(W+1)+X];
      v.fill(lum(i) < (S(b,u) - S(a,u) - S(b,t) + S(a,t)) / ((b-a)*(u-t)) * .88 ? 0 : 255); }
    for (let k = 0; k < 3; k++) p[i+k] = (v[k] - 128) * con + 128 + page.b * 1;
  }
  if (sh) { const o = p.slice(); for (let i = W*4; i < p.length - W*4; i++) if (i % 4 < 3) p[i] = o[i] + sh * (4*o[i] - o[i-4] - o[i+4] - o[i-W*4] - o[i+W*4]); }
  const g = c.getContext('2d'); g.putImageData(d, 0, 0);
  for (const s of page.sig || []) { const im = await image(s.url); g.drawImage(im, s.x*W, s.y*H, s.w*W, s.w*W*im.height/im.width); }
  if (doc?.wm) { g.save(); g.globalAlpha = (doc.wmA || 25) / 100; g.translate(W/2, H/2); g.rotate(-Math.atan2(H, W)); g.font = `bold ${W/9}px sans-serif`; g.textAlign = 'center'; g.fillStyle = '#6b7280'; g.fillText(doc.wm, 0, 0, Math.hypot(W, H)*.8); g.restore(); }
  return c;
}
// Crop screen
const inset = (c, m) => [[m,m],[1-m,m],[1-m,1-m],[m,1-m]].map(([x,y]) => ({ x: x*c.width, y: y*c.height }));
function crop(full, ratio = +cfg.ratio || 0) {
  return new Promise(done => {
    const k = Math.min(1, (Math.min(innerWidth, 900) - 32) / full.width, innerHeight * .65 / full.height);
    const view = canvas(full.width * k, full.height * k); view.className = 'crop';
    const g = view.getContext('2d'); let pts = inset(full, .08), drag = -1, pass = 0, last;
    const handles = () => [...pts, ...pts.map((p, i) => ({ x: (p.x + pts[(i+1)%4].x)/2, y: (p.y + pts[(i+1)%4].y)/2 }))];
    function draw() {
      g.drawImage(full, 0, 0, view.width, view.height);
      g.beginPath(); pts.forEach(p => g.lineTo(p.x*k, p.y*k)); g.closePath();
      g.fillStyle = '#6366f133'; g.strokeStyle = '#6366F1'; g.lineWidth = 3; g.fill(); g.stroke();
      handles().forEach((p, i) => { g.beginPath(); g.arc(p.x*k, p.y*k, i < 4 ? 10 : 7, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke(); });
      if (drag < 0) return;
      const p = handles()[drag], x = p.x*k, y = p.y*k, r = 60, cy = y > 150 ? y - 100 : y + 100, cx = Math.max(r, Math.min(view.width - r, x)), s = r / (2.5*k);
      g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fillStyle = '#000'; g.fill(); g.clip();
      g.drawImage(full, p.x-s, p.y-s, s*2, s*2, cx-r, cy-r, r*2, r*2); g.restore();
      g.beginPath(); g.arc(cx, cy, r, 0, 7); g.moveTo(cx-15, cy); g.lineTo(cx+15, cy); g.moveTo(cx, cy-15); g.lineTo(cx, cy+15); g.stroke();
    }
    const at = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX-r.left) * view.width/r.width / k, y: (e.clientY-r.top) * view.height/r.height / k }; };
    view.onpointerdown = e => { const m = at(e), d = handles().map(p => Math.hypot(p.x-m.x, p.y-m.y)); const i = d.indexOf(Math.min(...d)); if (d[i]*k < 44) { drag = i; last = m; view.setPointerCapture(e.pointerId); draw(); } };
    view.onpointermove = e => { if (drag < 0) return; const m = at(e); const fit = (x, y) => ({ x: Math.max(0, Math.min(full.width, x)), y: Math.max(0, Math.min(full.height, y)) });
      if (drag < 4) pts[drag] = fit(m.x, m.y);
      else for (const j of [drag-4, (drag-3)%4]) pts[j] = fit(pts[j].x + m.x - last.x, pts[j].y + m.y - last.y);
      last = m; draw(); };
    view.onpointerup = view.onpointercancel = () => { drag = -1; draw(); };
    async function detect() {
      if (!cvReady) return toast('Auto crop is still loading. Drag the corners.');
      const j = Math.min(1, 800 / full.width), small = canvas(full.width*j, full.height*j);
      small.getContext('2d').drawImage(full, 0, 0, small.width, small.height);
      const q = await ask({ op: 'detect', img: pixels(small), pass: pass++ % 2 });
      if (q) pts = q.map(p => ({ x: p.x/j, y: p.y/j }));
      else toast("Couldn't lock corners automatically — drag handles to adjust.");
      draw();
    }
    async function use() {
      if (!cvReady) return done(full);
      try { const out = await ask({ op: 'warp', img: pixels(full), pts, ratio }); const c = canvas(out.width, out.height); c.getContext('2d').putImageData(out, 0, 0); done(c); }
      catch { toast("Couldn't crop that shape. Adjust the corners."); }
    }
    app.replaceChildren(view, row(btn('Re-detect', detect), btn('Full frame', () => { pts = inset(full, 0); draw(); }), btn('Use page', use, 'pri'), btn('Skip', () => done())));
    draw(); detect();
  });
}
// Editor
const blank = () => ({ id: Date.now(), name: 'Scan ' + new Date().toLocaleDateString(), pages: [] });
let doc = null;
async function add(input) {
  stopCam();
  const list = [...input.files]; input.value = ''; doc ||= blank();
  for (const file of list) {
    try { const c = await crop(await load(file)); if (c) doc.pages.push({ base: await toBlob(c), filter: 'Original', b: 0, c: 0 }); }
    catch { toast('That image could not be opened. Try a JPG or PNG.'); }
  }
  edit();
}
cam.onchange = () => add(cam); files.onchange = () => add(files);
async function save() {
  if (!doc.pages.length) return toast('Add a page first');
  try { doc.date = Date.now(); doc.thumb = await toBlob(await render(doc.pages[0])); await store('readwrite', s => s.put(doc)); toast('Saved'); home(); }
  catch { toast('Not saved. Device storage may be full.'); }
}
async function pdf(share) {
  if (!doc.pages.length) return toast('Add a page first');
  toast('Building PDF…');
  const [size, q, max] = [$('#size').value, ...$('#quality').value.split(',').map(Number)]; let out;
  for (const page of doc.pages) {
    const full = await render(page), k = Math.min(1, max / Math.max(full.width, full.height)), c = canvas(full.width*k, full.height*k);
    c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
    const o = c.width > c.height ? 'l' : 'p', fmt = size === 'fit' ? [c.width, c.height] : size;
    const opt = { orientation: o, unit: size === 'fit' ? 'px' : 'pt', format: fmt, hotfixes: ['px_scaling'] };
    out ? out.addPage(fmt, o) : out = new jspdf.jsPDF(opt);
    const W = out.internal.pageSize.getWidth(), H = out.internal.pageSize.getHeight(), m = size === 'fit' ? 0 : 24;
    const s = Math.min((W-2*m)/c.width, (H-2*m)/c.height);
    out.addImage(c.toDataURL('image/jpeg', q), 'JPEG', (W-c.width*s)/2, (H-c.height*s)/2, c.width*s, c.height*s);
  }
  const name = doc.name + '.pdf', file = new File([out.output('blob')], name, { type: 'application/pdf' });
  if (share && navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
  else out.save(name);
}
const download = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
async function edit() {
  const grid = el('div', { className: 'grid' });
  const select = (id, opts) => el('select', { id }, ...opts.map(([t, v]) => el('option', { textContent: t, value: v })));
  app.replaceChildren(
    row(btn('Back', home), folderSelect(), el('input', { type: 'text', value: doc.name, ariaLabel: 'Document name', oninput: e => doc.name = e.target.value }), btn('Save', save, 'pri')),
    el('small', { textContent: doc.pages.length + ' page(s)' }),
    row(el('input', { type: 'text', placeholder: 'Watermark, e.g. COPY ONLY', value: doc.wm || '', onchange: e => { doc.wm = e.target.value; edit(); } }), el('input', { type: 'range', min: 5, max: 80, value: doc.wmA || 25, ariaLabel: 'Watermark opacity', onchange: e => { doc.wmA = +e.target.value; edit(); } })),
    row(btn('Print', print_), btn('Add from camera', () => camera()), btn('Add images', () => files.click())), grid,
    row(select('size', [['A4','a4'],['Letter','letter'],['Original fit','fit']]), select('quality', [['High quality','.92,2400'],['Balanced','.75,1754'],['Small email size','.55,1240']]), btn('Export PDF', () => pdf()), btn('Share', () => pdf(true))));
  for (const [i, page] of doc.pages.entries()) {
    const img = el('img', { alt: 'Page ' + (i+1) });
    const show = async () => { const u = URL.createObjectURL(await toBlob(await render(page))); img.onload = () => URL.revokeObjectURL(u); img.src = u; };
    const move = d => { const j = i+d; if (doc.pages[j]) { [doc.pages[i], doc.pages[j]] = [doc.pages[j], doc.pages[i]]; edit(); } };
    const filter = select('', ['Original','Magic','B&W','Gray','Lighten'].map(x => [x, x])); filter.value = page.filter;
    filter.onchange = () => { page.filter = filter.value; show(); };
    const slide = (key, label, min = -60, max = 60) => row(el('small', { textContent: label }), el('input', { type: 'range', min, max, value: page[key] || 0, ariaLabel: label, onchange: e => { page[key] = +e.target.value; show(); } }));
    grid.append(el('div', { className: 'card' }, img, row(filter), slide('b', 'Brightness'), slide('c', 'Contrast'), slide('sharp', 'Sharpness', 0, 100),
      row(btn('Sign', () => sign(page)), btn('Copy text', () => ocr(page)), btn('Retake', () => camera(i)), btn('PNG', async () => download(await new Promise(async r => (await render(page)).toBlob(r)), `${doc.name}-${i+1}.png`))),
      row(btn('◀', () => move(-1)), btn('▶', () => move(1)),
        btn('Rotate', async () => { const s = await load(page.base), c = canvas(s.height, s.width), g = c.getContext('2d'); g.translate(c.width, 0); g.rotate(Math.PI/2); g.drawImage(s, 0, 0); page.base = await toBlob(c); show(); }),
        btn('JPG', async () => download(await toBlob(await render(page)), `${doc.name}-${i+1}.jpg`)),
        btn('Remove', () => { doc.pages.splice(i, 1); edit(); }))));
    await show();
  }
}
// Home
async function home() {
  stopCam(); doc = null;
  app.replaceChildren(el('div', { className: 'grid' }, ...[1,2,3,4].map(() => el('div', { className: 'card skel' }))));
  const docs = await store('readonly', s => s.getAll()), grid = el('div', { className: cfg.list ? 'grid list' : 'grid' });
  const search = el('input', { type: 'search', placeholder: 'Search documents', oninput: () => list() });
  const sort = el('select', { ariaLabel: 'Sort', onchange: () => list() }, ...['Newest','Name','Size'].map(t => el('option', { textContent: t })));
  const size = d => d.pages.reduce((n, p) => n + p.base.size, 0);
  function list() {
    const found = docs.filter(d => d.name.toLowerCase().includes(search.value.toLowerCase()) && (!folder || d.folder === folder))
      .sort((a, b) => sort.value === 'Name' ? a.name.localeCompare(b.name) : sort.value === 'Size' ? size(b) - size(a) : b.date - a.date);
    grid.replaceChildren(...found.map(d => {
      const img = el('img', { alt: '', src: URL.createObjectURL(d.thumb) }); img.onload = () => URL.revokeObjectURL(img.src);
      return el('div', { className: 'card' }, img, el('b', { textContent: '● ', style: 'color:' + FOLDERS[d.folder || ''] }), el('b', { textContent: d.name }), el('br'),
        el('small', { textContent: `${d.pages.length} page(s), ${(size(d)/1048576).toFixed(1)} MB` }),
        row(btn('Open', () => { doc = d; edit(); }), btn('Delete', async () => { await store('readwrite', s => s.delete(d.id)); await home(); toast('Deleted', 'Undo', async () => { await store('readwrite', s => s.put(d)); home(); }); })));
    }));
  }
  app.replaceChildren(el('h1', { textContent: folder || 'Documents' }), row(search, sort, btn('Grid / list', () => { setCfg('list', !cfg.list); grid.classList.toggle('list'); }), btn('Import', () => files.click())), grid,
    docs.length ? '' : el('div', { className: 'empty' }, el('div', { textContent: '📄', style: 'font-size:64px' }), el('p', { textContent: 'No documents yet.' }), btn('Scan your first page', () => camera(), 'pri')));
  list();
}
navigator.serviceWorker?.register('sw.js');
