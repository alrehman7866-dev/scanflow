let ready = false;
onmessage = e => queue = queue.then(() => handle(e.data));
let queue = (async () => {
  importScripts('https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js');
  let c = self.cv;
  if (c instanceof Promise) c = await c;
  else if (!c.Mat) await new Promise(r => c.onRuntimeInitialized = r);
  self.cv = c; ready = true; postMessage({ ready: true });
})().catch(() => postMessage({ failed: true }));

function handle({ id, op, img, pts, pass, ratio }) {
  const mats = [], M = m => (mats.push(m), m);
  try {
    if (!ready) throw 'not ready';
    const src = M(cv.matFromImageData(img));
    if (op === 'detect') {
      const gray = M(new cv.Mat()); cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
      const order = pass ? [canny, otsu] : [otsu, canny];
      let quad = null;
      for (const f of order) if ((quad = largestQuad(f(gray, M), M))) break;
      postMessage({ id, out: quad });
    } else {
      const [a, b, c, d] = pts, len = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      let w = Math.round(Math.max(len(a, b), len(d, c))), h = Math.round(Math.max(len(a, d), len(b, c)));
      if (ratio) { if (w > h) w = Math.round(h * ratio); else h = Math.round(w * ratio); }
      const mat = v => M(cv.matFromArray(4, 1, cv.CV_32FC2, v));
      const T = M(cv.getPerspectiveTransform(mat(pts.flatMap(p => [p.x, p.y])), mat([0,0, w,0, w,h, 0,h])));
      const out = M(new cv.Mat());
      cv.warpPerspective(src, out, T, new cv.Size(w, h), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
      postMessage({ id, out: new ImageData(new Uint8ClampedArray(out.data), w, h) });
    }
  } catch (err) { postMessage({ id, err: String(err) }); }
  finally { mats.forEach(m => m.delete()); }
}
function otsu(gray, M) {
  const o = M(new cv.Mat());
  cv.GaussianBlur(gray, o, new cv.Size(5, 5), 0);
  cv.threshold(o, o, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
  return o;
}
function canny(gray, M) {
  const f = M(new cv.Mat()), e = M(new cv.Mat());
  cv.bilateralFilter(gray, f, 9, 75, 75);
  const mean = cv.mean(f)[0];
  cv.Canny(f, e, mean * 0.66, Math.min(255, mean * 1.33));
  const k = M(cv.Mat.ones(5, 5, cv.CV_8U));
  cv.dilate(e, e, k); cv.morphologyEx(e, e, cv.MORPH_CLOSE, k);
  return e;
}
function largestQuad(bin, M) {
  const cs = M(new cv.MatVector()), hier = M(new cv.Mat());
  cv.findContours(bin, cs, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
  const total = bin.rows * bin.cols;
  let best = null, area = total * 0.15;
  for (let i = 0; i < cs.size(); i++) {
    const c = M(cs.get(i)), q = M(new cv.Mat());
    cv.approxPolyDP(c, q, 0.02 * cv.arcLength(c, true), true);
    if (q.rows !== 4 || !cv.isContourConvex(q)) continue;
    const a = cv.contourArea(q);
    if (a <= area || a > total * 0.98) continue;
    area = a;
    const p = [0,1,2,3].map(j => ({ x: q.data32S[j*2], y: q.data32S[j*2+1] }));
    const by = f => [...p].sort((m, n) => f(m) - f(n));
    const s = by(v => v.x + v.y), d = by(v => v.x - v.y);
    best = [s[0], d[3], s[3], d[0]]; // TL, TR, BR, BL
  }
  return best;
}
