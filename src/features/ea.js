// EA Pro Clubs results & stats: polls EA for new matches, saves them, posts result cards,
// and answers /stats, /leaderboard and /ea commands.
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const db = require('../db');
const { THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  getSetting, setSetting, footer, activeSeason, isManager, EPH,
} = require('../utils');
const eaClient = require('../ea');
const fantasy = require('./fantasy');

const TYPES = ['leagueMatch', 'friendlyMatch', 'playoffMatch'];
const TYPE_LABEL = { leagueMatch: 'League', friendlyMatch: 'Friendly', playoffMatch: 'Playoff' };
const POS = {
  goalkeeper: 'GK', defender: 'DEF', midfielder: 'MID', forward: 'FWD',
};
const WORD = { win: 'Victory', draw: 'Draw', loss: 'Defeat' };
const FORM = { win: '🟩', draw: '⬜', loss: '🟥' };
const MEDALS = ['🥇', '🥈', '🥉'];
const status = new Map(); // guildId -> { at, ok, error, added }

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// EA sends event counters as comma-separated eventId:count pairs across four buckets.
// Event 0=tackles won and 6=interceptions are community-decoded, high-confidence mappings.
function decodeEventCount(player, wantedId) {
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const raw = String(player[`match_event_aggregate_${i}`] || '');
    for (const pair of raw.split(',')) {
      const [id, count] = pair.split(':');
      if (Number(id) === wantedId && count !== undefined) total += num(count);
    }
  }
  return total;
}

// ---------- reading EA's match format (defensive: EA sends numbers as strings) ----------
function parseMatch(m, ourId) {
  if (!m || m.matchId === undefined || m.matchId === null) return null;
  const clubs = m.clubs || {};
  const ours = clubs[String(ourId)];
  if (!ours) return null;
  const oppId = Object.keys(clubs).find((k) => k !== String(ourId));
  const opp = oppId ? clubs[oppId] : null;
  const gf = num(ours.goals ?? ours.score);
  const ga = num(ours.goalsAgainst ?? (opp && (opp.goals ?? opp.score)));
  let result = gf > ga ? 'win' : gf < ga ? 'loss' : 'draw';
  if (String(ours.wins) === '1') result = 'win';
  else if (String(ours.losses) === '1') result = 'loss';
  else if (String(ours.ties) === '1') result = 'draw';
  const opponent = (opp && ((opp.details && opp.details.name) || opp.name)) || 'Unknown opponent';
  const raw = (m.players && m.players[String(ourId)]) || {};
  const players = Object.entries(raw).map(([pid, p]) => ({
    name: String(p.playername ?? p.name ?? pid),
    pos: POS[String(p.pos || '').toLowerCase()] || String(p.pos || '').slice(0, 3).toUpperCase(),
    rating: num(p.rating),
    goals: num(p.goals),
    assists: num(p.assists),
    mom: String(p.mom) === '1' ? 1 : 0,
    saves: num(p.saves),
    tackles: (p.match_event_aggregate_0 !== undefined || p.match_event_aggregate_1 !== undefined || p.match_event_aggregate_2 !== undefined || p.match_event_aggregate_3 !== undefined)
      ? decodeEventCount(p, 0) : num(p.tacklesmade),
    interceptions: p.interceptions !== undefined ? num(p.interceptions) : decodeEventCount(p, 6),
    // Prefer EA's explicit redcards field. Event 96 is NOT used automatically: research
    // shows it can also indicate severe fouls and misses many actual red cards.
    redcards: num(p.redcards ?? p.redCards),
  }));
  let ts = num(m.timestamp);
  if (ts > 1e12) ts = Math.floor(ts / 1000);
  return {
    matchId: String(m.matchId), ts, opponent, gf, ga, result, players,
  };
}

function saveMatch(guildId, type, pm, posted) {
  const season = activeSeason(guildId);
  const r = db.prepare(
    'INSERT OR IGNORE INTO ea_matches (guild_id,match_id,match_type,ts,opponent,goals_for,goals_against,result,season_id,posted) VALUES (?,?,?,?,?,?,?,?,?,?)',
  ).run(guildId, pm.matchId, type, pm.ts, pm.opponent, pm.gf, pm.ga, pm.result, season ? season.id : null, posted ? 1 : 0);
  if (!Number(r.changes)) return false;
  const ins = db.prepare(
    `INSERT INTO ea_match_players (guild_id,match_id,name,pos,rating,goals,assists,mom,saves,tackles,interceptions,redcards,manual_redcards)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(guild_id,match_id,name) DO UPDATE SET pos=excluded.pos,rating=excluded.rating,goals=excluded.goals,
       assists=excluded.assists,mom=excluded.mom,saves=excluded.saves,tackles=excluded.tackles,
       interceptions=excluded.interceptions,redcards=excluded.redcards+(ea_match_players.manual_redcards-excluded.manual_redcards),
       manual_redcards=excluded.manual_redcards`,
  );
  for (const p of pm.players) {
    const manual = db.prepare('SELECT count FROM ea_manual_redcards WHERE guild_id=? AND match_id=? AND LOWER(player_name)=LOWER(?)').get(guildId, pm.matchId, p.name);
    const manualCount = manual ? num(manual.count) : 0;
    ins.run(guildId, pm.matchId, p.name, p.pos, p.rating, p.goals, p.assists, p.mom, p.saves, p.tackles, p.interceptions, p.redcards + manualCount, manualCount);
  }
  return true;
}

// ---------- links between EA names and Discord members ----------
function linkMap(guildId) {
  const m = new Map();
  for (const r of db.prepare('SELECT user_id,ea_name FROM ea_links WHERE guild_id=?').all(guildId)) m.set(r.ea_name.toLowerCase(), r.user_id);
  return m;
}

function linkedName(guildId, userId) {
  const r = db.prepare('SELECT ea_name FROM ea_links WHERE guild_id=? AND user_id=?').get(guildId, userId);
  return r ? r.ea_name : null;
}

// ---------- stats ----------
function periodClause(guildId, period) {
  const season = period === 'all' ? null : activeSeason(guildId);
  return season ? { sql: ' AND m.season_id=?', args: [season.id], season } : { sql: '', args: [], season: null };
}

function aggregate(guildId, period) {
  const c = periodClause(guildId, period);
  const rows = db.prepare(
    `SELECT MIN(p.name) name, COUNT(*) games, SUM(p.goals) goals, SUM(p.assists) assists,
            AVG(CASE WHEN p.rating>0 THEN p.rating END) rating, SUM(p.mom) motm,
            SUM(p.tackles) tackles, SUM(p.interceptions) interceptions, SUM(p.redcards) redcards
     FROM ea_match_players p JOIN ea_matches m ON m.guild_id=p.guild_id AND m.match_id=p.match_id
     WHERE p.guild_id=?${c.sql} GROUP BY LOWER(p.name)`,
  ).all(guildId, ...c.args);
  return rows.map((r) => ({
    name: r.name, games: num(r.games), goals: num(r.goals), assists: num(r.assists), rating: num(r.rating), motm: num(r.motm),
    tackles: num(r.tackles), interceptions: num(r.interceptions), redcards: num(r.redcards),
  }));
}

function playerStats(guildId, eaName, period) {
  return aggregate(guildId, period).find((r) => r.name.toLowerCase() === eaName.toLowerCase()) || null;
}

function potnCount(guildId, userId, period) {
  const c = periodClause(guildId, period);
  const season = c.season ? ' AND season_id=?' : '';
  return num(db.prepare(`SELECT COUNT(*) c FROM awards WHERE guild_id=? AND user_id=? AND type='potn'${season}`)
    .get(guildId, userId, ...(c.season ? [c.season.id] : [])).c);
}

// ---------- result card ----------
function formString(guildId) {
  return db.prepare('SELECT result FROM ea_matches WHERE guild_id=? ORDER BY ts DESC LIMIT 5').all(guildId)
    .map((r) => FORM[r.result]).join(' ');
}

function buildResult(guild, matchId) {
  const g = guild.id;
  const m = db.prepare('SELECT * FROM ea_matches WHERE guild_id=? AND match_id=?').get(g, matchId);
  const players = db.prepare('SELECT * FROM ea_match_players WHERE guild_id=? AND match_id=? ORDER BY rating DESC').all(g, matchId);
  const links = linkMap(g);
  const who = (p) => (links.has(p.name.toLowerCase()) ? `<@${links.get(p.name.toLowerCase())}>` : `**${p.name}**`);
  const club = getSetting(g, 'ea_club_name') || 'Our club';

  const embed = new EmbedBuilder()
    .setColor(THEMES[m.result].embed)
    .setTitle(`${club} ${m.goals_for} – ${m.goals_against} ${m.opponent}`)
    .setDescription(`${TYPE_LABEL[m.match_type] || 'Match'} · <t:${m.ts}:f>`)
    .setFooter(footer(g, 'results'));

  const scorers = players.filter((p) => p.goals > 0 || p.assists > 0)
    .map((p) => `${p.goals ? `⚽ ×${p.goals}` : ''}${p.goals && p.assists ? ' ' : ''}${p.assists ? `🅰️ ×${p.assists}` : ''} ${who(p)}`);
  if (scorers.length) embed.addFields({ name: 'Goals & assists', value: scorers.join('\n').slice(0, 1000) });
  const motm = players.find((p) => p.mom);
  if (motm) embed.addFields({ name: '⭐ Man of the match', value: `${who(motm)} · ${motm.rating.toFixed(1)}` });
  const defensive = players.filter((p) => p.tackles || p.interceptions || p.redcards);
  if (defensive.length) embed.addFields({ name: '🛡️ Defensive stats', value: defensive.slice(0, 15).map((p) => `${who(p)} — ${p.tackles || 0} tackles · ${p.interceptions || 0} interceptions · ${p.redcards || 0} red cards`).join('\n').slice(0, 1000) });
  if (players.length) {
    embed.addFields({
      name: 'Ratings',
      value: players.slice(0, 14).map((p) => `\`${p.rating.toFixed(1)}\` ${who(p)}${p.pos ? ` · ${p.pos}` : ''}`).join('\n').slice(0, 1000),
    });
  }
  const form = formString(g);
  if (form) embed.addFields({ name: 'Form (latest first)', value: form });

  const { file, embed: banner } = bannerParts(m.result, {
    title: `${m.goals_for} - ${m.goals_against}  vs ${m.opponent}`,
    subtitle: `${WORD[m.result]} · ${TYPE_LABEL[m.match_type] || 'Match'}`,
    club,
  });
  return { embeds: [banner, embed], files: [file] };
}

async function postResult(client, guildId, matchId) {
  const chId = getSetting(guildId, 'results_channel');
  if (!chId) return;
  const channel = await client.channels.fetch(chId).catch(() => null);
  if (!channel) return;
  await channel.send(buildResult(channel.guild, matchId));
  db.prepare('UPDATE ea_matches SET posted=1 WHERE guild_id=? AND match_id=?').run(guildId, matchId);
}

// ---------- syncing with EA ----------
const STALE_AFTER_SECONDS = 3 * 60 * 60; // matches older than 3 hours are never posted as "new"

async function syncGuild(client, guildId, { silent = false } = {}) {
  const clubId = getSetting(guildId, 'ea_club_id');
  if (!clubId) return { added: 0, errors: ['No EA club linked. Use /ea setclub first.'] };
  const platform = getSetting(guildId, 'ea_platform') || 'common-gen5';
  const added = [];
  const errors = [];
  for (const type of TYPES) {
    try {
      for (const raw of await eaClient.getMatches(clubId, platform, type)) {
        const pm = parseMatch(raw, clubId);
        if (!pm) continue;
        if (saveMatch(guildId, type, pm, silent)) added.push(pm);
        // Fantasy scoring must run after EA match data is saved. Run it for
        // existing friendly records too, so a previously saved match can be
        // scored after this integration is deployed. processFriendly is
        // idempotent and ignores matches without an eligible locked round.
        if (type === 'friendlyMatch') fantasy.processFriendly(guildId, pm);
      }
    } catch (err) {
      errors.push(`${TYPE_LABEL[type]}: ${err.message}`);
    }
    await eaClient.sleep(1500); // keep the request rate low
  }
  status.set(guildId, { at: Date.now(), ok: !errors.length, error: errors.join('; '), added: added.length });
  if (!silent && added.length) {
    added.sort((a, b) => a.ts - b.ts);
    // Only post recent matches. If the database was ever reset or restored from an old copy
    // (e.g. a redeploy), old matches look "new" again; they are saved but never re-posted.
    const nowSec = Math.floor(Date.now() / 1000);
    const toPost = added.filter((pm) => nowSec - pm.ts <= STALE_AFTER_SECONDS).slice(-5); // never flood the channel
    for (const pm of added) if (!toPost.includes(pm)) db.prepare('UPDATE ea_matches SET posted=1 WHERE guild_id=? AND match_id=?').run(guildId, pm.matchId);
    for (const pm of toPost) await postResult(client, guildId, pm.matchId).catch(console.error);
  }
  return { added: added.length, errors };
}

async function pollAll(client) {
  const guilds = db.prepare("SELECT DISTINCT guild_id FROM settings WHERE key='ea_club_id'").all();
  for (const { guild_id: g } of guilds) {
    await syncGuild(client, g).catch((e) => console.error('EA sync failed:', e.message));
  }
}

function errorText(err) {
  if (err && err.status === 403) return 'EA refused the request (403). EA blocks some networks and servers, so this works best when the bot runs on your own PC at home.';
  if (err && /did not answer/.test(err.message)) return 'EA did not answer in time. Try again in a minute.';
  return `Could not reach EA: ${err && err.message}`;
}

// Save the club and do a silent first sync (so old matches count in stats but are not re-posted)
async function linkClub(client, guildId, clubId, name, platform) {
  setSetting(guildId, 'ea_club_id', clubId);
  setSetting(guildId, 'ea_club_name', name);
  setSetting(guildId, 'ea_platform', platform);
  const r = await syncGuild(client, guildId, { silent: true });
  const total = db.prepare('SELECT COUNT(*) c FROM ea_matches WHERE guild_id=?').get(guildId).c;
  return { ...r, total };
}

// Select menu: ea:pick:<platform>  (several clubs matched the name)
async function handle(i, [action, platform]) {
  if (action !== 'pick') return undefined;
  if (!isManager(i.member)) return i.reply({ content: 'Only managers can use this.', flags: EPH });
  const [clubId, ...rest] = i.values[0].split('|');
  await i.deferUpdate();
  const r = await linkClub(i.client, i.guildId, clubId, rest.join('|'), platform);
  return i.editReply({ content: linkedMessage(i.guildId, rest.join('|'), r), components: [] });
}

function linkedMessage(guildId, name, r) {
  const ch = getSetting(guildId, 'results_channel');
  return `Linked to **${name}** ✅ Saved ${r.total} recent matches. New results will be posted in ${ch ? `<#${ch}>` : 'the results channel'} about every 5 minutes after a match.`
    + (r.errors.length ? `\n⚠️ ${r.errors.join(' · ')}` : '');
}


function fantasyPoints(p) {
  return num(p.goals) * 5 + num(p.assists) * 3
    + Math.floor(num(p.tackles) / 5) * 2
    + Math.floor(num(p.interceptions) / 3) * 2
    - num(p.redcards) * 3;
}

function recordManualRedCard(guildId, matchId, playerName, count, enteredBy) {
  const match = db.prepare('SELECT match_type FROM ea_matches WHERE guild_id=? AND match_id=?').get(guildId, matchId);
  if (!match) throw new Error('Match ID not found in saved EA match history.');
  if (match.match_type !== 'friendlyMatch') throw new Error('Manual fantasy red cards can only be recorded for friendly matches.');
  const player = db.prepare('SELECT * FROM ea_match_players WHERE guild_id=? AND match_id=? AND LOWER(name)=LOWER(?)').get(guildId, matchId, playerName);
  if (!player) throw new Error('That player was not found in this match. Check the EA player name.');
  db.prepare(`INSERT INTO ea_manual_redcards (guild_id,match_id,player_name,count,entered_by,entered_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(guild_id,match_id,player_name) DO UPDATE SET count=excluded.count,entered_by=excluded.entered_by,entered_at=excluded.entered_at`)
    .run(guildId, matchId, player.name, count, enteredBy, Date.now());
  db.prepare('UPDATE ea_match_players SET manual_redcards=?, redcards=? WHERE guild_id=? AND match_id=? AND name=?')
    .run(count, num(player.redcards) - num(player.manual_redcards) + count, guildId, matchId, player.name);
  return { player: player.name, count, matchType: match.match_type };
}

// ---------- leaderboard ----------
const STATS = {
  goals: { label: 'Goals', val: (r) => r.goals, show: (r) => `${r.goals} ⚽` },
  assists: { label: 'Assists', val: (r) => r.assists, show: (r) => `${r.assists} 🅰️` },
  rating: { label: 'Average rating', val: (r) => r.rating, show: (r) => `${r.rating.toFixed(2)} avg (${r.games} games)`, min: 3 },
  appearances: { label: 'Appearances', val: (r) => r.games, show: (r) => `${r.games} games` },
  motm: { label: 'Man of the match', val: (r) => r.motm, show: (r) => `${r.motm} ⭐` },
  tackles: { label: 'Tackles won', val: (r) => r.tackles, show: (r) => `${r.tackles} 🛡️` },
  interceptions: { label: 'Interceptions', val: (r) => r.interceptions, show: (r) => `${r.interceptions} 🧠` },
};

function leaderboard(guild, stat, period) {
  const g = guild.id;
  const links = linkMap(g);
  const c = periodClause(g, period);
  let rows;
  if (stat === 'potn') {
    const q = c.season ? ' AND season_id=?' : '';
    rows = db.prepare(`SELECT user_id, COUNT(*) n FROM awards WHERE guild_id=? AND type='potn'${q} GROUP BY user_id ORDER BY n DESC LIMIT 10`)
      .all(g, ...(c.season ? [c.season.id] : []))
      .map((r) => ({ who: `<@${r.user_id}>`, text: `${r.n} 🏆` }));
  } else {
    const def = STATS[stat];
    rows = aggregate(g, period).filter((r) => r.games >= (def.min || 1) && def.val(r) > 0)
      .sort((a, b) => def.val(b) - def.val(a) || b.games - a.games).slice(0, 10)
      .map((r) => ({ who: links.has(r.name.toLowerCase()) ? `<@${links.get(r.name.toLowerCase())}>` : `**${r.name}**`, text: def.show(r) }));
  }
  const label = stat === 'potn' ? 'Player of the Night' : STATS[stat].label;
  const club = getSetting(g, 'ea_club_name') || 'Club';
  const when = c.season ? c.season.name : 'All time';
  const { file, embed: banner } = bannerParts('profile', { title: `${label} leaderboard`, subtitle: when, club });
  const embed = new EmbedBuilder().setColor(THEMES.profile.embed).setFooter(footer(g, 'stats'))
    .setDescription(rows.length ? rows.map((r, n) => `${MEDALS[n] || `**${n + 1}.**`} ${r.who} — ${r.text}`).join('\n')
      : 'No stats yet. They appear after matches are picked up from EA.');
  return { embeds: [banner, embed], files: [file] };
}

function playerCard(guild, user) {
  const g = guild.id;
  const ea = linkedName(g, user.id);
  if (!ea) return null;
  const line = (s) => (s ? `${s.games} games · ${s.goals} goals · ${s.assists} assists · ${s.rating ? s.rating.toFixed(2) : '–'} avg · ${s.motm} MOTM` : 'No matches yet');
  const season = activeSeason(g);
  const embed = new EmbedBuilder().setColor(THEMES.profile.embed).setFooter(footer(g, 'stats'))
    .setThumbnail(user.displayAvatarURL({ extension: 'png', size: 256 }))
    .addFields(
      { name: 'EA name', value: ea },
      { name: season ? `Season: ${season.name}` : 'This season', value: line(playerStats(g, ea, 'season')) },
      { name: 'All time', value: line(playerStats(g, ea, 'all')) },
      { name: '🏆 Player of the Night', value: `${potnCount(g, user.id, 'season')} this season · ${potnCount(g, user.id, 'all')} all-time` },
    );
  const { file, embed: banner } = bannerParts('profile', {
    title: user.displayName || user.username, subtitle: 'EA stats', club: getSetting(g, 'ea_club_name') || 'Club',
  });
  return { embeds: [banner, embed], files: [file] };
}

module.exports = {
  parseMatch, saveMatch, syncGuild, pollAll, linkClub, linkedMessage, errorText, buildResult, leaderboard, playerCard,
  playerStats, linkedName, linkMap, handle, status, STATS, TYPE_LABEL, TYPES, recordManualRedCard, fantasyPoints,
};
