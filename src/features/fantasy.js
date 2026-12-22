// Fantasy scoring is deliberately restricted to EA friendlyMatch records.
const {
  EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const db = require('../db');
const { isManager, EPH, getSetting } = require('../utils');

const num = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
const DEFENSIVE = new Set(['GK', 'DEF', 'CB', 'LCB', 'RCB', 'CCB', 'LB', 'RB']);

function latestLineup(guildId) {
  return db.prepare('SELECT * FROM lineups WHERE guild_id=? ORDER BY id DESC LIMIT 1').get(guildId);
}
function ensureRound(lineup) {
  db.prepare('INSERT OR IGNORE INTO fantasy_rounds (guild_id,lineup_id,created_at) VALUES (?,?,?)')
    .run(lineup.guild_id, lineup.id, Date.now());
  return db.prepare('SELECT * FROM fantasy_rounds WHERE lineup_id=?').get(lineup.id);
}
function rosterRows(guildId) {
  return db.prepare('SELECT user_id,main_pos FROM players WHERE guild_id=? ORDER BY user_id').all(guildId);
}
function roundForGuild(guildId) {
  const lineup = latestLineup(guildId);
  return lineup ? { lineup, round: ensureRound(lineup) } : null;
}
async function namesFor(guild, ids) {
  for (const id of ids) {
    if (guild.members.cache.has(id)) continue;
    try { await guild.members.fetch(id); } catch { /* member left or unavailable */ }
  }
  const map = new Map();
  for (const id of ids) {
    const member = guild.members.cache.get(id);
    map.set(id, member ? member.displayName : `Player ${id.slice(-4)}`);
  }
  return map;
}

async function pick(i) {
  const current = roundForGuild(i.guildId);
  if (!current) return i.reply({ content: 'There is no Starting XI yet. A manager must post `/lineup` first.', flags: EPH });
  const { lineup, round } = current;
  if (round.locked) return i.reply({ content: 'Fantasy picks are locked for this friendly.', flags: EPH });
  // Fantasy selections come from the club roster, not the current or previous Starting XI.
  const roster = rosterRows(i.guildId);
  if (roster.length < 4) return i.reply({ content: 'The club roster needs at least four registered players before fantasy picks can be made. Add players to the club roster first.', flags: EPH });
  const ids = roster.map((r) => r.user_id);
  const names = await namesFor(i.guild, ids);
  // Load previous choices before building the menu. Referencing `existing`
  // inside the map before its declaration throws a ReferenceError and makes
  // Discord display the generic “Something went wrong” interaction message.
  const existing = db.prepare('SELECT player_id FROM fantasy_picks WHERE round_id=? AND user_id=?').all(round.id, i.user.id).map((r) => r.player_id);
  const options = roster.slice(0, 25).map((r) => ({
    label: `${names.get(r.user_id)}${r.main_pos ? ` · ${r.main_pos}` : ''}`.slice(0, 100),
    value: r.user_id, default: existing.includes(r.user_id),
    description: 'Club roster player — does not need to be in a lineup'.slice(0, 100),
  }));
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`fantasy:pick:${round.id}`)
    .setPlaceholder('Choose exactly four club players')
    .setMinValues(4).setMaxValues(4).addOptions(options);
  // Mark the member's previous choices as defaults so the menu can be edited.
  return i.reply({ content: `Choose **four players** from the club roster for fantasy round **${lineup.title}**. They do not need to be in a Starting XI. Different members may select the same players.`, components: [new ActionRowBuilder().addComponents(menu)], flags: EPH });
}

async function handle(i, [action, roundId]) {
  if (action !== 'pick') return;
  const round = db.prepare('SELECT * FROM fantasy_rounds WHERE id=? AND guild_id=?').get(Number(roundId), i.guildId);
  if (!round) return i.reply({ content: 'That fantasy round no longer exists.', flags: EPH });
  if (round.locked) return i.reply({ content: 'This friendly is locked; picks cannot be changed.', flags: EPH });
  // Validate against the current registered club roster, not lineup_slots.
  const roster = rosterRows(i.guildId);
  const allowed = new Map(roster.map((r) => [r.user_id, r.main_pos || 'FLEX']));
  const values = [...new Set(i.values)];
  if (values.length !== 4 || values.some((id) => !allowed.has(id))) {
    return i.reply({ content: 'Select exactly four registered players from the club roster.', flags: EPH });
  }
  db.prepare('DELETE FROM fantasy_picks WHERE round_id=? AND user_id=?').run(round.id, i.user.id);
  const insert = db.prepare('INSERT INTO fantasy_picks (round_id,user_id,player_id,slot) VALUES (?,?,?,?)');
  for (const id of values) insert.run(round.id, i.user.id, id, allowed.get(id));
  return i.update({ content: 'Your four fantasy picks have been saved. You can change them until a manager locks the friendly.', components: [] });
}

function lock(i) {
  if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
  const current = roundForGuild(i.guildId);
  if (!current) return i.reply({ content: 'Post a Starting XI with `/lineup` before locking fantasy picks.', flags: EPH });
  if (current.round.locked) return i.reply({ content: `Fantasy picks are already locked for **${current.lineup.title}**.`, flags: EPH });
  db.prepare('UPDATE fantasy_rounds SET locked=1,locked_at=? WHERE id=?').run(Date.now(), current.round.id);
  const picks = db.prepare('SELECT COUNT(*) c FROM fantasy_picks WHERE round_id=?').get(current.round.id).c;
  return i.reply({ content: `🔒 Fantasy picks locked for **${current.lineup.title}**. ${picks} member team(s) submitted. The bot will score this round when EA records a friendly result.`, flags: EPH });
}

async function team(i) {
  const current = roundForGuild(i.guildId);
  if (!current) return i.reply({ content: 'No Starting XI is available for fantasy yet.', flags: EPH });
  const rows = db.prepare('SELECT player_id,slot FROM fantasy_picks WHERE round_id=? AND user_id=? ORDER BY slot').all(current.round.id, i.user.id);
  const ptsOf = db.prepare('SELECT COALESCE(SUM(points),0) AS pts, COUNT(*) AS games FROM fantasy_player_scores WHERE round_id=? AND player_id=?');
  let total = 0;
  const labels = await Promise.all(rows.map(async (r) => {
    const m = await i.guild.members.fetch(r.player_id).catch(() => null);
    const { pts, games } = ptsOf.get(current.round.id, r.player_id);
    total += pts;
    const linked = db.prepare('SELECT 1 FROM ea_links WHERE guild_id=? AND user_id=?').get(i.guildId, r.player_id);
    const note = !linked ? ' · ⚠️ no EA name linked (/link)' : games ? ` · ${games} match${games === 1 ? '' : 'es'}` : ' · no match scored yet';
    return `**${r.slot}** – ${m ? m.displayName : 'Unknown player'} — **${pts} pts**${note}`;
  }));
  const body = labels.length ? `${labels.join('\n')}\n\n**Total: ${total} pts**` : 'You have not selected your four players yet.';
  return i.reply({ content: `**Your fantasy team · ${current.lineup.title}**\n${body}\n\nStatus: ${current.round.locked ? '🔒 Locked' : '🟢 Picks open'}`, flags: EPH });
}

function memberTotals(guildId) {
  return db.prepare(`SELECT p.user_id, SUM(s.points) points
    FROM fantasy_picks p JOIN fantasy_player_scores s
      ON s.round_id=p.round_id AND s.player_id=p.player_id
    JOIN fantasy_rounds r ON r.id=p.round_id
    WHERE r.guild_id=? GROUP BY p.user_id ORDER BY points DESC`).all(guildId);
}
function leaderboard(i) {
  const rows = memberTotals(i.guildId);
  const body = rows.length ? rows.slice(0, 20).map((r, n) => `${['🥇','🥈','🥉'][n] || `**${n + 1}.**`} <@${r.user_id}> — **${num(r.points)} pts**`).join('\n') : 'No fantasy points yet. Lock a friendly and wait for its EA result.';
  return i.reply({ embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle('🏆 Fantasy Leaderboard').setDescription(body)], flags: EPH });
}

function latestResults(guildId) {
  const r = db.prepare(`SELECT s.player_name, SUM(s.points) points
    FROM fantasy_player_scores s JOIN fantasy_rounds fr ON fr.id=s.round_id
    WHERE fr.guild_id=? AND s.match_id=(SELECT s2.match_id FROM fantasy_player_scores s2 JOIN fantasy_rounds fr2 ON fr2.id=s2.round_id WHERE fr2.guild_id=? ORDER BY s2.rowid DESC LIMIT 1)
    GROUP BY s.player_id ORDER BY points DESC LIMIT 5`).all(guildId, guildId);
  return r;
}
function results(i) {
  const rows = latestResults(i.guildId);
  return i.reply({ content: rows.length ? `**Top fantasy players – latest friendly**\n${rows.map((r, n) => `${n + 1}. **${r.player_name}** — ${r.points} pts`).join('\n')}` : 'No fantasy results have been recorded yet.', flags: EPH });
}
function history(i) {
  const rows = db.prepare(`SELECT em.match_id, em.opponent, em.ts, em.goals_for, em.goals_against, fr.lineup_id,
      COUNT(DISTINCT fps.player_id) players
    FROM fantasy_processed_matches fpm JOIN fantasy_rounds fr ON fr.id=fpm.round_id
    JOIN ea_matches em ON em.guild_id=fr.guild_id AND em.match_id=fpm.match_id
    LEFT JOIN fantasy_player_scores fps ON fps.round_id=fr.id AND fps.match_id=fpm.match_id
    WHERE fr.guild_id=? GROUP BY em.match_id ORDER BY em.ts DESC LIMIT 10`).all(i.guildId);
  const body = rows.length ? rows.map((r) => `• **${r.goals_for}–${r.goals_against} vs ${r.opponent}** · <t:${r.ts}:d> · ${r.players} fantasy players scored`).join('\n') : 'No completed fantasy friendlies yet.';
  return i.reply({ content: `**Fantasy history**\n${body}`, flags: EPH });
}
function reset(i) {
  if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
  db.prepare('DELETE FROM fantasy_player_scores WHERE round_id IN (SELECT id FROM fantasy_rounds WHERE guild_id=?)').run(i.guildId);
  db.prepare('DELETE FROM fantasy_processed_matches WHERE round_id IN (SELECT id FROM fantasy_rounds WHERE guild_id=?)').run(i.guildId);
  db.prepare('DELETE FROM fantasy_picks WHERE round_id IN (SELECT id FROM fantasy_rounds WHERE guild_id=?)').run(i.guildId);
  db.prepare('DELETE FROM fantasy_rounds WHERE guild_id=?').run(i.guildId);
  return i.reply({ content: 'Fantasy competition reset. All fantasy picks, rounds and fantasy scores for this server have been cleared. EA match history is unchanged.', flags: EPH });
}

// Read-only preview of Fantasy points from the five most recent saved friendlies.
// It deliberately does not require a locked round, picks, or write to Fantasy tables.
function preview(i) {
  const matches = db.prepare(`SELECT match_id, ts, opponent, goals_for, goals_against
    FROM ea_matches WHERE guild_id=? AND match_type='friendlyMatch'
    ORDER BY ts DESC LIMIT 5`).all(i.guildId);
  if (!matches.length) {
    return i.reply({ content: 'No saved friendly results found yet. Run `/ea sync` first.', flags: EPH });
  }
  const totals = new Map();
  const perMatch = [];
  for (const match of matches) {
    const players = db.prepare(`SELECT name, pos, rating, goals, assists, mom, saves, tackles, interceptions
      FROM ea_match_players WHERE guild_id=? AND match_id=? ORDER BY rating DESC`).all(i.guildId, match.match_id);
    const scoredRows = [];
    for (const p of players) {
      const scored = scorePlayer(p, num(match.goals_against), p.pos);
      if (!totals.has(p.name)) totals.set(p.name, { points: 0, games: 0, goals: 0, assists: 0 });
      const total = totals.get(p.name);
      total.points += scored.points;
      total.games += 1;
      total.goals += num(p.goals);
      total.assists += num(p.assists);
      if (scored.points > 0) scoredRows.push({ name: p.name, points: scored.points });
    }
    perMatch.push({ ...match, scoredRows });
  }
  const ranking = [...totals.entries()].sort((a, b) => b[1].points - a[1].points || a[0].localeCompare(b[0]));
  const lines = ranking.slice(0, 25).map(([name, t], n) =>
    `${n + 1}. **${name.replace(/([_*`~|])/g, '\\$1')}** — **${t.points} pts** · ${t.goals}G ${t.assists}A · ${t.games} matches`);
  const matchLines = perMatch.map((m) => {
    const top = m.scoredRows.sort((a, b) => b.points - a.points).slice(0, 3)
      .map((r) => `${r.name}: ${r.points}`).join(', ');
    return `• **${m.goals_for}–${m.goals_against} vs ${m.opponent}** · <t:${m.ts}:d>${top ? ` · ${top}` : ' · no positive scores'}`;
  });
  const embed = new EmbedBuilder().setColor(0x5865f2)
    .setTitle('🔎 Fantasy Points Preview')
    .setDescription(`**Read-only estimate** · latest ${matches.length} saved friendlies\n\n${lines.join('\n') || 'No player stats found.'}`)
    .addFields({ name: 'Matches included', value: matchLines.join('\n').slice(0, 1024) })
    .setFooter({ text: 'Preview only — does not save points or change Fantasy picks.' });
  return i.reply({ embeds: [embed], flags: EPH });
}

function scorePlayer(p, goalsAgainst, slot) {
  const parts = [];
  const add = (label, pts) => { if (pts) parts.push({ label, pts }); };
  add(`${p.goals} goal(s)`, num(p.goals) * 5);
  add(`${p.assists} assist(s)`, num(p.assists) * 3);
  const tackleBonus = Math.floor(num(p.tackles) / 5) * 2;
  const interceptionBonus = Math.floor(num(p.interceptions) / 3) * 2;
  add(`${Math.floor(num(p.tackles) / 5) * 5} tackles bonus`, tackleBonus);
  add(`${Math.floor(num(p.interceptions) / 3) * 3} interceptions bonus`, interceptionBonus);
  if (goalsAgainst === 0 && DEFENSIVE.has(slot)) add('Clean sheet', 4);
  add(`${Math.floor(num(p.saves) / 3)} save bonus`, Math.floor(num(p.saves) / 3) * 2);
  if (num(p.rating) >= 9) add(`Rating ${num(p.rating).toFixed(1)}`, 4);
  else if (num(p.rating) >= 8) add(`Rating ${num(p.rating).toFixed(1)}`, 2);
  if (num(p.mom)) add('Man of the match', 3);
  return { points: parts.reduce((sum, x) => sum + x.pts, 0), parts };
}

// Called only after a newly discovered friendlyMatch has been saved by the EA syncer.
function processFriendly(guildId, match) {
  // Associate the result with the newest locked Starting XI that existed before this match.
  // This also prevents a first-time EA sync from awarding old friendlies to a new fantasy round.
  const round = db.prepare(`SELECT fr.* FROM fantasy_rounds fr
    JOIN lineups l ON l.id=fr.lineup_id
    WHERE fr.guild_id=? AND fr.locked=1 AND l.created_at<=?
    ORDER BY l.created_at DESC LIMIT 1`).get(guildId, num(match.ts) * 1000);
  if (!round) return false;
  // Recalculate even when this match was processed before. A player may have
  // linked their EA name after the first pass, or the scoring integration may
  // have been installed after the match was saved. Replacing this match's
  // scores makes repeated syncs safe and prevents duplicate points.
  const picks = db.prepare(`SELECT DISTINCT fp.player_id, fp.slot, el.ea_name
    FROM fantasy_picks fp LEFT JOIN ea_links el ON el.guild_id=? AND el.user_id=fp.player_id
    WHERE fp.round_id=?`).all(guildId, round.id);
  const byName = new Map(match.players.map((p) => [String(p.name).toLowerCase(), p]));
  // Remove only this match's scores for this round before rebuilding them.
  db.prepare('DELETE FROM fantasy_player_scores WHERE round_id=? AND match_id=?').run(round.id, match.matchId);
  const insert = db.prepare('INSERT OR REPLACE INTO fantasy_player_scores (round_id,match_id,player_id,player_name,points,breakdown) VALUES (?,?,?,?,?,?)');
  for (const pick of picks) {
    if (!pick.ea_name) continue; // needs /link to associate Discord member with EA player
    const p = byName.get(pick.ea_name.toLowerCase());
    if (!p) continue;
    const scored = scorePlayer(p, match.ga, pick.slot);
    insert.run(round.id, match.matchId, pick.player_id, p.name, scored.points, JSON.stringify(scored.parts));
  }
  db.prepare(`INSERT INTO fantasy_processed_matches (round_id,match_id,processed_at) VALUES (?,?,?)
    ON CONFLICT(round_id,match_id) DO UPDATE SET processed_at=excluded.processed_at`).run(round.id, match.matchId, Date.now());
  return true;
}

module.exports = { pick, handle, lock, team, leaderboard, results, history, reset, preview, processFriendly };
