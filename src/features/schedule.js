// Scheduled availability posts, e.g. every Tuesday and Thursday at 12:00.
const db = require('../db');
const { postMatchday } = require('./matchday');

// Created here as well as in db.js, so scheduling works even if an older db.js is deployed.
db.exec(`CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT,
  days TEXT, post_time TEXT, tz TEXT, title TEXT, kickoff TEXT, ping TEXT,
  created_by TEXT, last_run TEXT
)`);

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "tue,thu" / "Tuesday Thursday" / "weekdays" / "daily" -> [2,4]
function parseDays(text) {
  const t = String(text || '').toLowerCase();
  if (/daily|every ?day/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  if (/weekdays/.test(t)) return [1, 2, 3, 4, 5];
  if (/weekends?/.test(t)) return [0, 6];
  const found = new Set();
  for (const w of t.split(/[^a-z]+/).filter(Boolean)) {
    const idx = DAY_NAMES.findIndex((d) => w.startsWith(d.toLowerCase()));
    if (idx >= 0 && w.length >= 3) found.add(idx);
  }
  return [...found].sort();
}

// "12:00", "9pm", "9:30 pm" -> "21:00"; null if invalid
function parseTime(text) {
  const m = String(text || '').trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function validTimezone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

// Current weekday / date / time in a time zone
function nowIn(tz, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    dow: DAY_NAMES.indexOf(parts.weekday),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
    dmy: `${parts.day}/${parts.month}/${parts.year}`,
    hm: `${parts.hour}:${parts.minute}`,
  };
}

function describe(s) {
  const days = s.days.split(',').map((d) => DAY_NAMES[Number(d)]).join(' & ');
  return `${days} at ${s.post_time} (${s.tz})`;
}

async function runDue(client, now = new Date()) {
  const rows = db.prepare('SELECT * FROM schedules').all();
  for (const s of rows) {
    const t = nowIn(s.tz, now);
    if (!s.days.split(',').map(Number).includes(t.dow)) continue;
    if (t.hm < s.post_time || s.last_run === t.ymd) continue; // too early, or already posted today
    // mark first so a slow/failed send can never double post
    db.prepare('UPDATE schedules SET last_run=? WHERE id=?').run(t.ymd, s.id);
    try {
      const guild = client.guilds.cache.get(s.guild_id) || await client.guilds.fetch(s.guild_id);
      const channel = await guild.channels.fetch(s.channel_id);
      await postMatchday(channel, {
        title: s.title.replace(/\{date\}/gi, t.dmy),
        kickoff: s.kickoff,
        ping: s.ping,
        createdBy: s.created_by,
      });
    } catch (err) {
      console.error(`Scheduled availability #${s.id} failed:`, err.message);
    }
  }
}

module.exports = { DAY_NAMES, parseDays, parseTime, validTimezone, nowIn, describe, runDue };
