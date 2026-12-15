// Colourful header banners for bot messages (availability, Player of the Night, trials, news...).
const { createCanvas } = require('@napi-rs/canvas');
const { AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { THEMES } = require('./config');
const {
  FONT, fit, spaced, ball,
} = require('./draw');

const cache = new Map();

function renderBanner(theme, { title, subtitle, club }) {
  const t = THEMES[theme];
  const W = 800, H = 220, S = 2;
  const canvas = createCanvas(W * S, H * S);
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, t.a);
  g.addColorStop(1, t.b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // soft light from the top corner
  const glow = ctx.createRadialGradient(W * 0.15, -20, 10, W * 0.15, -20, 420);
  glow.addColorStop(0, 'rgba(255,255,255,0.35)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // speed stripes
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  [300, 400, 520].forEach((x) => {
    ctx.beginPath();
    ctx.moveTo(x, H); ctx.lineTo(x + 150, 0); ctx.lineTo(x + 190, 0); ctx.lineTo(x + 40, H);
    ctx.closePath(); ctx.fill();
  });

  // pitch markings + big faded ball on the right
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(W - 130, H / 2, 105, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 130, 0); ctx.lineTo(W - 130, H); ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ball(ctx, W - 130, H / 2, 62);
  ctx.restore();

  // bottom shine line
  const line = ctx.createLinearGradient(0, 0, W, 0);
  line.addColorStop(0, 'rgba(255,255,255,0.9)');
  line.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = line;
  ctx.fillRect(0, H - 5, W, 5);

  // text
  const maxW = W - 250;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `bold 15px ${FONT}`;
  spaced(ctx, (club || '').toUpperCase().slice(0, 40), 40, 52, 4, 'left');

  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#ffffff';
  const big = (title || '').toUpperCase();
  let size = 52;
  ctx.font = `italic 900 ${size}px ${FONT}`;
  while (size > 30 && ctx.measureText(big).width > maxW) { size -= 2; ctx.font = `italic 900 ${size}px ${FONT}`; }
  ctx.fillText(fit(ctx, big, maxW), 40, 118);
  ctx.shadowColor = 'transparent';

  if (subtitle) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText(fit(ctx, subtitle, maxW), 40, 164);
  }
  return canvas.toBuffer('image/png');
}

// Returns { file, embed }: put `embed` FIRST in the message's embeds and send `file` with the message.
function bannerParts(theme, opts) {
  const key = JSON.stringify([theme, opts.title, opts.subtitle, opts.club]);
  let buf = cache.get(key);
  if (!buf) {
    buf = renderBanner(theme, opts);
    if (cache.size > 60) cache.clear();
    cache.set(key, buf);
  }
  return { file: new AttachmentBuilder(buf, { name: 'banner.png' }), embed: bannerEmbed(theme) };
}

// Just the embed (used when editing a message whose banner file is already attached)
function bannerEmbed(theme) {
  return new EmbedBuilder().setColor(THEMES[theme].embed).setImage('attachment://banner.png');
}

module.exports = { bannerParts, bannerEmbed };
