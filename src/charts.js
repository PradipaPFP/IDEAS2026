import { SEV } from './knowledge.js';

function prep(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

// Small trend chart of the last `win` samples ending at index i.
export function drawSpark(canvas, D, key, i, win, { color = '#38bdf8', cap = Infinity, floor0 = true } = {}) {
  const c = prep(canvas);
  if (!c) return;
  const { g, w, h } = c;
  const start = Math.max(0, i - win + 1);
  const arr = D[key];

  let lo = Infinity, hi = -Infinity;
  for (let k = start; k <= i; k++) {
    const v = arr[k];
    if (v == null || v > cap) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (floor0 && lo > 0) lo = 0;
  if (hi - lo < 1e-6) hi = lo + 1;
  const pad = 3;
  const X = k => ((k - start) / Math.max(1, win - 1)) * (w - 1);
  const Y = v => h - pad - ((v - lo) / (hi - lo)) * (h - pad * 2);

  // alert background bands
  for (let k = start; k <= i; k++) {
    const s = D.sev[k];
    if (s > 0) {
      g.fillStyle = SEV[s].color + '33';
      g.fillRect(X(k) - 0.5, 0, Math.max(1.5, w / win), h);
    }
  }

  g.lineWidth = 1.4;
  g.strokeStyle = color;
  g.beginPath();
  let pen = false;
  for (let k = start; k <= i; k++) {
    let v = arr[k];
    if (v == null) { pen = false; continue; }
    if (v > cap) v = cap;
    const x = X(k), y = Y(v);
    if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
  }
  g.stroke();

  // now marker
  g.fillStyle = color;
  const cv = arr[i];
  if (cv != null) {
    g.beginPath();
    g.arc(X(i), Y(Math.min(cv, cap)), 2.4, 0, Math.PI * 2);
    g.fill();
  }
}

// Whole-timeline severity heat strip (max severity per pixel column).
export function drawStrip(canvas, D, npt = [], wds = []) {
  const c = prep(canvas);
  if (!c) return;
  const { g, w, h } = c;
  const bins = Math.floor(w);
  const per = D.n / bins;
  g.fillStyle = '#a78bfa';
  npt.forEach(ep => {
    const x0 = Math.floor(ep.start / per), x1 = Math.max(x0 + 2, Math.ceil(ep.end / per));
    g.globalAlpha = 0.28;
    g.fillRect(x0, 0, x1 - x0, h);
    g.globalAlpha = 1;
    g.fillRect(x0, 0, x1 - x0, 3);
  });
  g.fillStyle = '#22d3ee';
  wds.forEach(wd => g.fillRect(Math.floor(wd.idx / per), 0, 2, h * 0.55));
  for (let b = 0; b < bins; b++) {
    const a = Math.floor(b * per), z = Math.min(D.n, Math.floor((b + 1) * per) + 1);
    let m = 0;
    for (let k = a; k < z; k++) if (D.sev[k] > m) m = D.sev[k];
    if (m > 0) {
      g.fillStyle = SEV[m].color;
      g.fillRect(b, h - (3 + m * 4), 1.2, 3 + m * 4);
    }
  }
}

// Depth-vs-time profile behind the heat strip (MD over replay).
export function drawDepthProfile(canvas, D) {
  const c = prep(canvas);
  if (!c) return;
  const { g, w, h } = c;
  let mx = 0;
  for (let k = 0; k < D.n; k++) if (D.md[k] > mx) mx = D.md[k];
  g.strokeStyle = '#3b5b7d';
  g.lineWidth = 1;
  g.beginPath();
  const bins = Math.floor(w);
  const per = D.n / bins;
  for (let b = 0; b < bins; b++) {
    const k = Math.min(D.n - 1, Math.floor(b * per));
    const y = h - (D.md[k] / mx) * (h - 2) - 1;
    if (b === 0) g.moveTo(b, y); else g.lineTo(b, y);
  }
  g.stroke();
}

// 10-second trace around a withdrawal (t = 0 at the first withdrawal sample).
export function drawTrace(canvas, tr, key, color) {
  const c = prep(canvas);
  if (!c) return;
  const { g, w, h } = c;
  const v = tr[key];
  let lo = Infinity, hi = -Infinity;
  v.forEach(x => { if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); } });
  if (!isFinite(lo)) return;
  if (hi - lo < 1e-6) { hi = lo + 1; }
  const t0 = tr.t[0], t1 = tr.t[tr.t.length - 1];
  const X = t => ((t - t0) / (t1 - t0)) * (w - 2) + 1;
  const Y = x => h - 4 - ((x - lo) / (hi - lo)) * (h - 8);
  g.fillStyle = '#f43f5e22';
  g.fillRect(X(0), 0, w - X(0), h);
  g.strokeStyle = '#f43f5e';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), h); g.stroke();
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  let pen = false;
  v.forEach((x, k) => {
    if (x == null) { pen = false; return; }
    if (pen) g.lineTo(X(tr.t[k]), Y(x)); else { g.moveTo(X(tr.t[k]), Y(x)); pen = true; }
  });
  g.stroke();
}
