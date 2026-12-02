// VERIFICATION CHILD (Dec 2026). Pebbles are now drawn on the visitor's own device; for the e-mail the
// device uploads a 1920-px JPEG. This short-lived process checks that the upload really is the pebble
// named by {hash, genome, mint}, so the e-mail route can't be used to mail arbitrary images.
// It redraws that pebble at a tiny size WITHOUT the grain (2-5 s, ~250 MB) and compares colour on a
// 27x35 grid. The grain brightens a lot, so the checks are: chroma distance (R-G, B-G; grain barely
// moves hue) plus correlation of the brightness pattern or of the chroma pattern. Calibrated on 11
// pebbles (all sizes, incl. Craglet/Boulderette): genuine uploads cd 0-22.3 with lc >= 0.24 or kc >= 0.53;
// flat/noise/text/gradient images reach lc <= 0.04 and kc <= 0.12. See accept() in server.js.
const fs = require('fs');
const path = require('path');
const C = require('@napi-rs/canvas');
const { criarMotor } = require('./motor-seixos.js');
const GW = 27, GH = 35;
function grade(src){ const t = C.createCanvas(GW, GH), x = t.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, GW, GH); return x.getImageData(0, 0, GW, GH).data; }
function vecs(a){ const L = [], K = []; for (let i = 0; i < a.length; i += 4){ L.push(.3*a[i] + .59*a[i+1] + .11*a[i+2]); K.push(a[i]-a[i+1], a[i+2]-a[i+1]); } return { L, K }; }
function corr(x, y){ const n = x.length; let mx = 0, my = 0; for (let i = 0; i < n; i++){ mx += x[i]; my += y[i]; } mx /= n; my /= n;
  let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++){ const a = x[i]-mx, b = y[i]-my; sxy += a*b; sx += a*a; sy += b*b; }
  return (sx < 1e-6 || sy < 1e-6) ? 0 : sxy / Math.sqrt(sx*sy); }
function metrics(up, ref){ const a = vecs(up), b = vecs(ref); let s = 0; for (let i = 0; i < a.K.length; i++) s += Math.abs(a.K[i]-b.K[i]);
  return { cd: s / a.K.length, lc: corr(a.L, b.L), kc: corr(a.K, b.K) }; }
process.on('message', async (job) => {
  let out;
  try {
    const img = await C.loadImage(fs.readFileSync(job.file));
    const m = criarMotor({ script: fs.readFileSync(path.join(__dirname, 'pebbles_script.js'), 'utf8'), criarCanvas: (w, h) => C.createCanvas(w, h), Path2D: C.Path2D, DOMMatrix: C.DOMMatrix, nucleos: 1 });
    const r = await m.render(job.hash, job.genome, 140, { mint: job.mint || 'MemeMaxis', semGrao: true, semWorkers: true });
    try { m.encerrar(); } catch (e) {}
    if (!r || !r.canvas) throw new Error('check render produced no canvas');
    out = Object.assign({ ok: true, w: img.width, h: img.height, traits: r.traits || null }, metrics(grade(img), grade(r.canvas)));
  } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
  try { process.send(out, () => process.exit(0)); } catch (e) { process.exit(0); }
});
