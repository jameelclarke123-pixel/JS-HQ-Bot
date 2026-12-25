// Random chat messages so the bot feels alive: banter, polls, trivia and real club stats.
// Off by default. A manager turns it on per server with /chatter on.
const db = require('../db');
const { getSetting, setSetting } = require('../utils');
const { nowIn } = require('./schedule');

// Created here as well as in db.js, so the feature works even if an older db.js is deployed.
db.exec('CREATE TABLE IF NOT EXISTS chatter_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, text TEXT, created_by TEXT)');

const ACTIVE_FROM = 10; // local hours the bot is allowed to talk
const ACTIVE_TO = 22;
const MIN_GAP_MS = 90 * 60 * 1000;
const CHECKS_PER_DAY = ((ACTIVE_TO - ACTIVE_FROM) * 60) / 10; // the bot checks every 10 minutes

const BANTER = [
  'Quiet in here... who is getting on the sticks tonight? 🎮',
  'Reminder: a clean sheet starts with the strikers pressing. Just saying. 😤',
  'If you are reading this, you owe the team one hour of focus tonight. ⚽',
  'Daily reminder that passing is free. Use it. 🅿️',
  'Somebody say something. I am bored and I only know football facts. 🤖',
  'Hydrate, stretch your thumbs, then go score. 💧',
  'Good players take the shot. Great players pick out the right pass. Legends do both. 🏆',
  'Who is bringing the energy to the next match? Show me the hype! 🔥',
  'Tell me one thing you want to improve in your game this week. 👇',
  'Shoutout to everyone who actually responds to availability posts. You are the real MVPs. 🙌',
  'A defender somewhere is about to lunge in for no reason. Stay on your feet! 🛡️',
  'Late-game rule: keep the ball, take your time, no hero tackles. 🧠',
  'Hot take time: what is the most overrated position in Pro Clubs? Go. 🔥',
  'The best formation is the one where everyone does their job. Discuss. 📋',
  'Ping me if you want a lineup. I never get tired. 🫡',
  'Set pieces win games. Has anyone actually practiced theirs lately? 🎯',
];

const POLLS = [
  ['Would you rather score a last-minute winner or keep a clean sheet all season?', '🅰️ Last-minute winner', '🅱️ Clean sheet all season'],
  ['Would you rather play your best position forever or a different one every game?', '🅰️ Best position forever', '🅱️ A new position every game'],
  ['Pick your style:', '🅰️ Tiki-taka possession', '🅱️ Fast counter-attack'],
  ['Which is more satisfying?', '🅰️ A perfect through ball', '🅱️ A thunderbolt from 30 yards'],
  ['Would you rather have the best striker or the best goalkeeper on your team?', '🅰️ Best striker', '🅱️ Best goalkeeper'],
  ['Pre-match routine:', '🅰️ Warm up in a friendly first', '🅱️ Straight into the match'],
  ['Pick one for tonight:', '🅰️ Attack first', '🅱️ Defend first'],
  ['Would you rather win 5-4 or win 1-0?', '🅰️ 5-4 thriller', '🅱️ 1-0 grind'],
];

const TRIVIA = [
  ['Which country won the 2022 World Cup?', 'Argentina'],
  ['Who has won the most Ballon d\'Or awards?', 'Lionel Messi, with 8'],
  ['Who won the 2024 Ballon d\'Or?', 'Rodri'],
  ['Which country hosted the first ever World Cup, in 1930?', 'Uruguay'],
  ['Which English club went a whole league season unbeaten in 2003-04?', 'Arsenal'],
  ['Who scored 13 goals at a single World Cup in 1958, still the record?', 'Just Fontaine'],
  ['Which country has won the most World Cups?', 'Brazil, with 5'],
  ['Who won the Golden Boot at the 2022 World Cup?', 'Kylian Mbappé, with 8 goals'],
  ['Which club has won the most Champions League titles?', 'Real Madrid'],
  ['Who scored the fastest Premier League hat-trick, in 2 minutes 56 seconds?', 'Sadio Mané, for Southampton'],
  ['Who won Euro 2024?', 'Spain'],
  ['Which club won the first Champions League season, in 1992-93?', 'Marseille'],
];

// ---------- real club data ----------
function topStat(guildId, column, days) {
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  return db.prepare(
    `SELECT p.name AS name, SUM(p.${column}) AS n FROM ea_match_players p
     JOIN ea_matches m ON m.guild_id=p.guild_id AND m.match_id=p.match_id
     WHERE m.guild_id=? AND m.ts>=? GROUP BY LOWER(p.name) HAVING n>0 ORDER BY n DESC LIMIT 1`,
  ).get(guildId, since);
}

function recent(guildId, n = 5) {
  return db.prepare('SELECT result, goals_for gf, goals_against ga, opponent FROM ea_matches WHERE guild_id=? ORDER BY ts DESC LIMIT ?').all(guildId, n);
}

const STATS = [
  (g) => { const t = topStat(g, 'goals', 14); return t && `📈 Top scorer over the last 2 weeks: **${t.name}** with **${t.n}** goal${t.n === 1 ? '' : 's'}. Can anyone catch them?`; },
  (g) => { const t = topStat(g, 'assists', 14); return t && `🎯 Most assists over the last 2 weeks: **${t.name}** with **${t.n}**. Somebody get that man a thank-you.`; },
  (g) => {
    const r = recent(g);
    if (r.length < 3) return null;
    const L = { win: 'W', draw: 'D', loss: 'L' };
    return `📊 Our last ${r.length} results (newest first): ${r.map((m) => `**${L[m.result] || '?'}**`).join(' ')}`;
  },
  (g) => {
    const r = recent(g, 10);
    let n = 0;
    for (const m of r) { if (m.result === 'win') n += 1; else break; }
    return n >= 3 ? `🔥 We are on a **${n}-game winning streak**! Keep it going!` : null;
  },
  (g) => {
    const m = recent(g, 1)[0];
    return m && `⏪ Last result: **${m.gf}-${m.ga}** vs ${m.opponent}. What was the key moment? 👇`;
  },
];

// ---------- building one message ----------
const lastKind = new Map(); // guild -> kind used last time, so it varies

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function buildMessage(guildId, wanted = null) {
  const custom = db.prepare('SELECT text FROM chatter_messages WHERE guild_id=?').all(guildId).map((r) => r.text);
  const all = ['banter', 'poll', 'trivia', 'stats', ...(custom.length ? ['custom'] : [])];
  const weights = { banter: 3, poll: 3, trivia: 2, stats: 3, custom: 4 };
  let kind = wanted;
  if (!kind) {
    const bag = all.filter((k) => k !== lastKind.get(guildId)).flatMap((k) => Array(weights[k]).fill(k));
    kind = pick(bag);
  }
  if (kind === 'custom' && !custom.length) kind = 'banter';
  if (kind === 'stats') {
    const lines = STATS.map((f) => { try { return f(guildId); } catch { return null; } }).filter(Boolean);
    if (lines.length) { lastKind.set(guildId, kind); return { content: pick(lines) }; }
    if (wanted) return { content: 'No match stats saved yet, so there is nothing to show.' };
    kind = 'banter';
  }
  lastKind.set(guildId, kind);
  if (kind === 'custom') return { content: pick(custom) };
  if (kind === 'poll') {
    const [q, a, b] = pick(POLLS);
    return { content: `🗳️ **${q}**\n${a}\n${b}\nReact below!`, reactions: ['🅰️', '🅱️'] };
  }
  if (kind === 'trivia') {
    const [q, a] = pick(TRIVIA);
    return { content: `🧠 **Football trivia:** ${q}\nGuess first, then tap to reveal: ||${a}||` };
  }
  return { content: pick(BANTER) };
}

async function postOne(client, guildId, { force = false, kind = null, text = null } = {}) {
  const channelId = getSetting(guildId, 'chatter_channel');
  if (!channelId) return false;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return false;
  if (!force) {
    // never talk to an empty room: if my message is still the newest, stay quiet
    const last = await channel.messages.fetch({ limit: 1 }).then((c) => c.first()).catch(() => null);
    if (last && last.author.id === client.user.id) return false;
  }
  const m = text ? { content: text } : buildMessage(guildId, kind);
  const msg = await channel.send({ content: m.content, allowedMentions: { parse: [] } });
  for (const r of m.reactions || []) await msg.react(r).catch(() => {});
  return true;
}

// called every 10 minutes
async function tick(client, now = new Date(), rng = Math.random) {
  const rows = db.prepare("SELECT guild_id FROM settings WHERE key='chatter_channel'").all();
  for (const { guild_id: g } of rows) {
    try {
      const perDay = Math.min(8, Math.max(1, Number(getSetting(g, 'chatter_per_day')) || 3));
      const tz = getSetting(g, 'chatter_tz') || 'America/New_York';
      const t = nowIn(tz, now);
      const hour = Number(t.hm.slice(0, 2));
      if (hour < ACTIVE_FROM || hour >= ACTIVE_TO) continue;
      const sameDay = getSetting(g, 'chatter_day') === t.ymd;
      const count = sameDay ? Number(getSetting(g, 'chatter_count')) || 0 : 0;
      if (count >= perDay) continue;
      if (now.getTime() - (Number(getSetting(g, 'chatter_last')) || 0) < MIN_GAP_MS) continue;
      if (rng() > perDay / CHECKS_PER_DAY) continue;
      if (await postOne(client, g)) {
        setSetting(g, 'chatter_day', t.ymd);
        setSetting(g, 'chatter_count', String(count + 1));
        setSetting(g, 'chatter_last', String(now.getTime()));
      }
    } catch (err) {
      console.error(`Chatter failed for ${g}:`, err.message);
    }
  }
}

module.exports = { tick, postOne, buildMessage };
