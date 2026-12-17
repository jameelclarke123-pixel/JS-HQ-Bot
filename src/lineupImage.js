// "Starting XI" lineup graphic (2000x2400 JPEG): black chalk pitch in perspective, red fire glow,
// dark jerseys with red trim, shirt numbers and name plates. No avatars: just the lineup and names.
// Your logo is src/assets/logo.png (drawn small, top-left). Replace that file to change it.
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const {
  FONT, rr, fit, spaced, rng,
} = require('./draw');

const S = 2;
const W = 1000, H = 1200;
const RED = '#ff2536';

// ---------- logo ----------
let logo; let logoTried = false;
async function getLogo() {
  if (logoTried) return logo;
  logoTried = true;
  try { logo = await loadImage(path.join(__dirname, 'assets', 'logo.png')); } catch { logo = null; }
  return logo;
}

// ---------- shirt numbers (cosmetic) ----------
const NUMS = {
  GK: [1], RB: [2], LB: [3], LCB: [4, 5], RCB: [5, 4, 2], CB: [4, 5], CCB: [5, 4],
  CDM: [6, 8], LDM: [6, 8], RDM: [8, 6], LCM: [6, 8], RCM: [8, 6], CM: [8, 6],
  LM: [11, 7], RM: [7, 11], LW: [11, 10, 7], RW: [7, 11, 10],
  LAM: [10, 11], CAM: [10, 11], RAM: [7, 11], ST: [9], LS: [9, 10], RS: [11, 10], LST: [9, 10], RST: [11, 10],
};
function assignNumbers(codes) {
  const used = new Set();
  const out = {};
  let fallback = 14;
  for (const c of codes) {
    let n = (NUMS[c] || []).find((x) => !used.has(x));
    if (n === undefined) { while (used.has(fallback)) fallback++; n = fallback; }
    used.add(n);
    out[c] = n;
  }
  return out;
}

// ---------- pitch perspective ----------
const PT = {
  yT: 335, yB: 1085, xTL: 250, xTR: 750, xBL: 22, xBR: 978,
};
function P(u, v) {
  const y = PT.yT + (PT.yB - PT.yT) * v;
  const l = PT.xTL + (PT.xBL - PT.xTL) * v;
  const r = PT.xTR + (PT.xBR - PT.xTR) * v;
  return [l + u * (r - l), y];
}
function trace(ctx, pts, close = false) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
}
// points (in pitch units) along an ellipse
function ellUV(u0, v0, ru, rv, a0, a1, n = 56) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [u0 + ru * Math.cos(a), v0 + rv * Math.sin(a)];
  });
}
const toXY = (uv) => uv.map(([u, v]) => P(u, v));

// ---------- background: black with red fire glow ----------
function drawBackground(ctx) {
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, W, H);
  [[960, 110, 560, 0.62], [40, 800, 380, 0.5], [985, 860, 380, 0.46], [30, 1190, 430, 0.55],
    [975, 1195, 400, 0.5], [300, 30, 300, 0.2]].forEach(([x, y, r, a]) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(225,22,36,${a})`);
    g.addColorStop(0.5, `rgba(140,8,20,${a * 0.45})`);
    g.addColorStop(1, 'rgba(120,0,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  });

  // flame streaks (deterministic)
  const rand = rng(11);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const zones = [[600, 1000, 0, 320, 26], [0, 170, 560, 1130, 22], [830, 1000, 520, 1130, 22], [0, 260, 1090, 1200, 12], [760, 1000, 1090, 1200, 12]];
  zones.forEach(([x0, x1, y0, y1, count]) => {
    for (let k = 0; k < count; k++) {
      const x = x0 + rand() * (x1 - x0);
      const y = y0 + rand() * (y1 - y0);
      const len = 70 + rand() * 190;
      const sway = (rand() - 0.5) * 120;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + sway, y - len * 0.35, x - sway * 0.8, y - len * 0.7, x + sway * 0.5, y - len);
      ctx.strokeStyle = `rgba(255,${30 + Math.floor(rand() * 70)},24,${0.08 + rand() * 0.38})`;
      ctx.lineWidth = 1.4 + rand() * 4.2;
      ctx.shadowColor = 'rgba(255,30,40,0.9)';
      ctx.shadowBlur = 18;
      ctx.stroke();
    }
  });
  ctx.restore();

  // claw slashes behind the title
  ctx.save();
  [[640, 0, 120, 1], [760, 0, 90, 0.7], [860, 0, 70, 0.5]].forEach(([x, , w, a]) => {
    const g = ctx.createLinearGradient(x, 0, x + 200, 300);
    g.addColorStop(0, `rgba(255,40,50,${0.34 * a})`);
    g.addColorStop(1, 'rgba(255,40,50,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + w, 0); ctx.lineTo(x + w - 230, 300); ctx.lineTo(x - 250, 300);
    ctx.closePath(); ctx.fill();
  });
  ctx.restore();
}

// ---------- pitch ----------
function chalk(ctx, pts, close = false, w = 3) {
  const rand = rng(Math.round(pts[0][0] * 7 + pts[0][1] * 3 + pts.length));
  for (let pass = 0; pass < 3; pass++) {
    ctx.save();
    ctx.strokeStyle = pass === 2 ? 'rgba(240,240,240,0.92)' : 'rgba(255,255,255,0.26)';
    ctx.lineWidth = pass === 2 ? w : w + 2.4;
    ctx.lineJoin = 'round';
    ctx.translate((rand() - 0.5) * 1.5, (rand() - 0.5) * 1.5);
    trace(ctx, pts, close);
    ctx.stroke();
    ctx.restore();
  }
}

function drawPitch(ctx) {
  const corners = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)];
  ctx.save();
  trace(ctx, corners, true);
  ctx.shadowColor = 'rgba(255,30,40,0.35)';
  ctx.shadowBlur = 34;
  ctx.fillStyle = '#08080a';
  ctx.fill();
  ctx.restore();

  ctx.save();
  trace(ctx, corners, true);
  ctx.clip();
  for (let i = 0; i < 14; i++) {
    trace(ctx, [P(0, i / 14), P(1, i / 14), P(1, (i + 1) / 14), P(0, (i + 1) / 14)], true);
    ctx.fillStyle = i % 2 ? '#0c0c10' : '#060608';
    ctx.fill();
  }
  const rand = rng(3);
  for (let k = 0; k < 6000; k++) {
    const [x, y] = P(rand(), rand());
    ctx.fillStyle = `rgba(255,255,255,${0.02 + rand() * 0.05})`;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  const [cx, cy] = P(0.5, 0.5);
  const lg = ctx.createRadialGradient(cx, cy, 20, cx, cy, 330);
  lg.addColorStop(0, 'rgba(255,255,255,0.06)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, PT.yT, W, PT.yB - PT.yT);
  ctx.restore();

  // chalk markings
  chalk(ctx, corners, true, 3.4);
  chalk(ctx, [P(0, 0.5), P(1, 0.5)]);
  chalk(ctx, toXY(ellUV(0.5, 0.5, 0.13, 0.105, 0, Math.PI * 2, 64)), true);
  [[0, 1], [1, -1]].forEach(([edge, dir]) => {
    const at = (v) => (edge === 0 ? v : 1 - v);
    chalk(ctx, [P(0.21, at(0)), P(0.21, at(0.155)), P(0.79, at(0.155)), P(0.79, at(0))]);
    chalk(ctx, [P(0.37, at(0)), P(0.37, at(0.055)), P(0.63, at(0.055)), P(0.63, at(0))]);
    const sv = at(0.105);
    const arc = ellUV(0.5, sv, 0.13, 0.105, 0, Math.PI * 2, 96).filter(([, v]) => (dir === 1 ? v > 0.157 : v < 0.843));
    if (arc.length > 2) chalk(ctx, toXY(arc));
    const [spx, spy] = P(0.5, sv);
    ctx.fillStyle = 'rgba(240,240,240,0.9)';
    ctx.beginPath(); ctx.arc(spx, spy, 3.4, 0, Math.PI * 2); ctx.fill();
  });
  const [mx, my] = P(0.5, 0.5);
  ctx.fillStyle = 'rgba(240,240,240,0.9)';
  ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.fill();
  [[0, 0, 0], [1, 0, Math.PI / 2], [1, 1, Math.PI], [0, 1, -Math.PI / 2]].forEach(([u, v, a]) => {
    chalk(ctx, toXY(ellUV(u, v, 0.035, 0.03, a, a + Math.PI / 2, 12)), false, 2.6);
  });
}

// ---------- jersey + player ----------
function jerseyPath(ctx, x, y, w, h) {
  const pts = [[9, 13], [33, 3], [67, 3], [91, 13], [100, 40], [82, 49], [82, 96], [18, 96], [18, 49], [0, 40]];
  const m = ([px, py]) => [x + (px * w) / 100, y + (py * h) / 100];
  ctx.beginPath();
  ctx.moveTo(...m(pts[0]));
  ctx.lineTo(...m(pts[1]));
  ctx.quadraticCurveTo(...m([50, 16]), ...m(pts[2]));
  for (let i = 3; i < pts.length; i++) ctx.lineTo(...m(pts[i]));
  ctx.closePath();
  return m;
}

function drawPlayer(ctx, s, num) {
  const [X, Y] = P(s.x, s.y);
  const sc = 0.74 + 0.2 * s.y;
  const filled = !!s.name;
  const gk = s.code === 'GK';
  const jw = 120 * sc, jh = 107 * sc;
  const jx = X - jw / 2, jy = Y - 63 * sc;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
  const m = jerseyPath(ctx, jx, jy, jw, jh);
  if (!filled) ctx.fillStyle = 'rgba(255,255,255,0.06)';
  else {
    const g = ctx.createLinearGradient(0, jy, 0, jy + jh);
    if (gk) { g.addColorStop(0, '#1fd058'); g.addColorStop(1, '#0a6a27'); } else { g.addColorStop(0, '#2a2a30'); g.addColorStop(1, '#050506'); }
    ctx.fillStyle = g;
  }
  ctx.fill();
  ctx.restore();

  ctx.save();
  jerseyPath(ctx, jx, jy, jw, jh);
  if (filled) {
    ctx.strokeStyle = gk ? '#5dff95' : RED;
    ctx.shadowColor = gk ? '#2eff78' : '#ff1426';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2.6 * sc;
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.setLineDash([7, 6]);
    ctx.lineWidth = 2;
  }
  ctx.stroke();
  ctx.restore();

  const trim = gk ? '#c6ffd8' : RED;
  if (filled) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = trim; ctx.shadowColor = trim; ctx.shadowBlur = 6;
    ctx.lineWidth = 3.2 * sc;
    ctx.beginPath(); ctx.moveTo(...m([33, 3])); ctx.quadraticCurveTo(...m([50, 16]), ...m([67, 3])); ctx.stroke();
    [[[0, 40], [18, 49]], [[100, 40], [82, 49]]].forEach(([a, b]) => {
      ctx.lineWidth = 5 * sc; ctx.beginPath(); ctx.moveTo(...m(a)); ctx.lineTo(...m(b)); ctx.stroke();
    });
    ctx.shadowBlur = 0; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.6 * sc;
    [18, 82].forEach((x) => { ctx.beginPath(); ctx.moveTo(...m([x, 54])); ctx.lineTo(...m([x, 95])); ctx.stroke(); });
    ctx.restore();
  }

  // shirt number
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `900 ${41 * sc}px ${FONT}`;
  ctx.fillStyle = filled ? '#ffffff' : 'rgba(255,255,255,0.28)';
  ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 6;
  const [nx, ny] = m([50, 66]);
  ctx.fillText(filled ? String(num) : '?', nx, ny);
  ctx.restore();

  // name plate. Set the complete canvas text state explicitly: other pitch
  // drawing helpers use save/restore and compositing, so do not rely on inherited state.
  const py = Y + 37 * sc, ph = 27 * sc;
  const rawName = typeof s.name === 'string' ? s.name.trim() : '';
  const displayName = rawName || 'Unassigned';
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.font = `800 ${16.5 * sc}px ${FONT}`;
  const label = fit(ctx, displayName.toUpperCase(), 124 * sc);
  const pw = Math.max(ctx.measureText(label).width + 22 * sc, 70 * sc);
  rr(ctx, X - pw / 2, py, pw, ph, 5 * sc);
  ctx.fillStyle = filled ? '#050505' : 'rgba(5,5,5,0.82)';
  ctx.fill();
  ctx.strokeStyle = filled ? RED : 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2 * sc;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${16.5 * sc}px ${FONT}`;
  ctx.fillStyle = filled ? '#ffffff' : '#c4c8ce';
  ctx.shadowColor = '#000000';
  ctx.shadowBlur = 3 * sc;
  ctx.fillText(label, X, py + ph / 2);
  ctx.shadowBlur = 0;
  ctx.font = `700 ${15 * sc}px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.9)';
  ctx.strokeText(s.code, X, py + ph + 16 * sc);
  ctx.fillStyle = '#b8bec6';
  ctx.fillText(s.code, X, py + ph + 16 * sc);
  ctx.restore();
}

// ---------- title, slogans, bottom text, logo ----------
function spacedWidth(ctx, text, gap) {
  return [...text].reduce((a, c) => a + ctx.measureText(c).width, 0) + gap * (text.length - 1);
}

function drawTitle(ctx, teamName, subtitle) {
  const w1 = 'STARTING', w2 = 'XI';
  const measure = (size) => {
    ctx.font = `italic 900 ${size}px ${FONT}`;
    const a = ctx.measureText(w1).width;
    ctx.font = `italic 900 ${size * 1.3}px ${FONT}`;
    return a + ctx.measureText(w2).width + 16;
  };
  let size = 104;
  while (size > 56 && measure(size) > 730) size -= 4;
  const total = measure(size);
  const cx = 575;
  const left = cx - total / 2;
  const base = 202;

  ctx.save();
  ctx.transform(1, 0, -0.2, 1, 0.2 * base, 0);
  ctx.textAlign = 'left';
  ctx.font = `italic 900 ${size}px ${FONT}`;
  ctx.shadowColor = 'rgba(255,30,45,0.8)'; ctx.shadowBlur = 22;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(w1, left, base);
  const wA = ctx.measureText(w1).width;
  ctx.font = `italic 900 ${size * 1.3}px ${FONT}`;
  ctx.fillStyle = '#e3182a';
  ctx.fillText(w2, left + wA + 16, base);
  ctx.restore();

  ctx.save();
  ctx.font = `700 30px ${FONT}`;
  const t = teamName.toUpperCase();
  const tw = spacedWidth(ctx, t, 14);
  ctx.fillStyle = '#d4d4d4';
  spaced(ctx, t, cx, 258, 14);
  ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.shadowColor = '#ff1426'; ctx.shadowBlur = 8;
  [[cx - tw / 2 - 110, cx - tw / 2 - 24], [cx + tw / 2 + 24, cx + tw / 2 + 110]].forEach(([a, b]) => {
    ctx.beginPath(); ctx.moveTo(a, 249); ctx.lineTo(b, 249); ctx.stroke();
  });
  ctx.restore();

  if (subtitle) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillStyle = '#9a9fa8';
    ctx.fillText(fit(ctx, subtitle, 720), cx, 298);
    ctx.restore();
  }
}

function drawSlogans(ctx) {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = `700 22px ${FONT}`;
  ['DISCIPLINE', 'UNITY', 'PROGRESS', 'VICTORY'].forEach((t, i) => {
    ctx.fillStyle = t === 'VICTORY' ? '#ff2536' : '#bdbdbd';
    spaced(ctx, t, 44, 400 + i * 32, 2, 'left');
  });
  ctx.strokeStyle = RED; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(44, 548); ctx.lineTo(124, 548); ctx.stroke();
  ctx.fillStyle = '#bdbdbd';
  ['MORE', 'THAN A TEAM', 'A FAMILY'].forEach((t, i) => spaced(ctx, t, 812, 400 + i * 30, 1.5, 'left'));
  ctx.beginPath(); ctx.moveTo(812, 508); ctx.lineTo(892, 508); ctx.stroke();
  ctx.restore();
}

function drawBottom(ctx, formation, teamName) {
  ctx.save();
  ctx.strokeStyle = RED; ctx.lineWidth = 4; ctx.shadowColor = '#ff1426'; ctx.shadowBlur = 8;
  [1118, 1186].forEach((y) => { ctx.beginPath(); ctx.moveTo(44, y); ctx.lineTo(344, y); ctx.stroke(); });
  ctx.beginPath(); ctx.moveTo(660, 1128); ctx.lineTo(960, 1128); ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.textAlign = 'center';
  const ftxt = formation.split('-').join(' - ');
  let fsz = 58;
  ctx.font = `900 ${fsz}px ${FONT}`;
  while (fsz > 34 && spacedWidth(ctx, ftxt, 4) > 280) { fsz -= 2; ctx.font = `900 ${fsz}px ${FONT}`; }
  ctx.fillStyle = '#ffffff';
  spaced(ctx, ftxt, 194, 1168, 4);
  ctx.font = `700 28px ${FONT}`;
  ctx.fillStyle = '#e6e6e6';
  spaced(ctx, teamName.toUpperCase(), 810, 1166, 12);
  ctx.restore();
}

async function drawLogo(ctx) {
  const img = await getLogo();
  if (!img) return;
  const x = 30, y = 28, size = 112;
  ctx.save();
  ctx.shadowColor = 'rgba(255,30,45,0.7)'; ctx.shadowBlur = 20;
  rr(ctx, x, y, size, size, 22);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
  ctx.save();
  rr(ctx, x, y, size, size, 22);
  ctx.clip();
  ctx.drawImage(img, x, y, size, size);
  ctx.restore();
  ctx.save();
  rr(ctx, x, y, size, size, 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

// slots: [{ code, x, y, name? }]  (extra fields such as avatarUrl/status are ignored)
async function renderLineup({
  teamName, formation, subtitle, slots,
}) {
  const canvas = createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);

  drawBackground(ctx);
  drawPitch(ctx);
  const nums = assignNumbers(slots.map((s) => s.code));
  [...slots].sort((a, b) => a.y - b.y).forEach((s) => drawPlayer(ctx, s, nums[s.code]));
  drawTitle(ctx, teamName, subtitle);
  drawSlogans(ctx);
  drawBottom(ctx, formation, teamName);
  await drawLogo(ctx);

  return canvas.toBuffer('image/jpeg', 92);
}

module.exports = { renderLineup };
