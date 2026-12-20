// Small drawing helpers shared by the lineup image and the colourful banners.
const path = require('path');
const { GlobalFonts } = require('@napi-rs/canvas');

// Servers such as Railway have no system fonts, so text would be invisible.
// Bundle a font and register it under the name "JS Sans".
const FONT_DIR = path.join(__dirname, 'assets', 'fonts');
const FONT_FILES = [
  ['DejaVuSans.ttf', 'JS Sans'], ['DejaVuSans-Bold.ttf', 'JS Sans'],
  ['DejaVuSans-Oblique.ttf', 'JS Sans'], ['DejaVuSans-BoldOblique.ttf', 'JS Sans'],
];
for (const [file, family] of FONT_FILES) {
  try { GlobalFonts.registerFromPath(path.join(FONT_DIR, file), family); } catch (e) { console.error('Font load failed:', file, e.message); }
}
const FONT = "'JS Sans', 'Segoe UI', Arial, 'DejaVu Sans', sans-serif";

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fit(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

// Text with extra letter gap. align: 'center' | 'left'
function spaced(ctx, text, x, y, gap, align = 'center') {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => { ctx.fillText(c, cx, y); cx += widths[i] + gap; });
  ctx.textAlign = prev;
}

// Deterministic random numbers so the grass texture is the same every time.
function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function pentagon(x, y, r, rot = -90) {
  return Array.from({ length: 5 }, (_, i) => [
    x + r * Math.cos(((rot + 72 * i) * Math.PI) / 180),
    y + r * Math.sin(((rot + 72 * i) * Math.PI) / 180),
  ]);
}

function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
  ctx.closePath();
}

// A football
function ball(ctx, cx, cy, R, { fill = '#ffffff', ink = '#1a1a1a' } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineWidth = R * 0.05;
  const center = pentagon(cx, cy, R * 0.35);
  center.forEach(([vx, vy], i) => {
    const a = ((-90 + 72 * i) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
    ctx.stroke();
  });
  for (let i = 0; i < 5; i++) {
    const a = ((-90 + 72 * i) * Math.PI) / 180;
    poly(ctx, pentagon(cx + R * 0.94 * Math.cos(a), cy + R * 0.94 * Math.sin(a), R * 0.35, -90 + 72 * i + 36));
    ctx.fill();
  }
  poly(ctx, center);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = ink;
  ctx.lineWidth = R * 0.05;
  ctx.stroke();
}

module.exports = { FONT, rr, fit, spaced, rng, ball };
