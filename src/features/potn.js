// Player of the Night: private voting, results when the poll closes.
const {
  EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const db = require('../db');
const { THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  footer, nameOf, clubName, EPH,
} = require('../utils');

function eligiblePlayers(lineupId) {
  const rows = db.prepare('SELECT DISTINCT user_id FROM lineup_slots WHERE lineup_id=?').all(lineupId);
  const declined = new Set(
    db.prepare("SELECT user_id FROM attendance WHERE lineup_id=? AND status='declined'").all(lineupId).map((r) => r.user_id),
  );
  return rows.map((r) => r.user_id).filter((u) => !declined.has(u));
}

// Called from the lineup "Manager options" menu
async function start(i, lineup, hours = 24) {
  const players = eligiblePlayers(lineup.id);
  if (players.length < 2) {
    return i.update({ content: 'You need at least 2 players in the lineup to run a vote.', components: [] });
  }
  const closesAt = Date.now() + hours * 3600 * 1000;
  const info = db.prepare(
    'INSERT INTO polls (guild_id,channel_id,lineup_id,closes_at,season_id) VALUES (?,?,?,?,?)',
  ).run(lineup.guild_id, i.channelId, lineup.id, closesAt, lineup.season_id);
  const pollId = Number(info.lastInsertRowid);

  const options = [];
  for (const uid of players.slice(0, 25)) options.push({ label: (await nameOf(i.guild, uid)).slice(0, 100), value: uid });

  const embed = new EmbedBuilder()
    .setColor(THEMES.potn.embed)
    .setTitle('🏆 Vote now')
    .setDescription(
      `**${lineup.title}**\n\nPlayers who took part can vote for their Player of the Night (not yourself).\n` +
      `Your vote is **private** and you can change it until voting closes <t:${Math.floor(closesAt / 1000)}:R>.\nResults are posted after voting closes.`,
    )
    .setFooter(footer(lineup.guild_id, 'awards'));

  const { file, embed: banner } = bannerParts('potn', {
    title: 'Player of the Night', subtitle: lineup.title, club: clubName(lineup.guild_id),
  });
  const msg = await i.channel.send({
    embeds: [banner, embed],
    files: [file],
    components: [new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`potn:vote:${pollId}`).setPlaceholder('Choose your nominee').addOptions(options),
    )],
  });
  db.prepare('UPDATE polls SET message_id=? WHERE id=?').run(msg.id, pollId);
  return i.update({ content: 'Player of the Night poll started ✅', components: [] });
}

async function closePoll(client, poll) {
  db.prepare('UPDATE polls SET closed=1 WHERE id=?').run(poll.id);
  const channel = await client.channels.fetch(poll.channel_id).catch(() => null);
  if (!channel) return;

  const tally = new Map();
  for (const v of db.prepare('SELECT nominee_id FROM votes WHERE poll_id=?').all(poll.id)) {
    tally.set(v.nominee_id, (tally.get(v.nominee_id) || 0) + 1);
  }
  const lineup = db.prepare('SELECT title FROM lineups WHERE id=?').get(poll.lineup_id);

  let result;
  let winners = [];
  if (!tally.size) {
    result = 'Nobody voted this time.';
  } else {
    const max = Math.max(...tally.values());
    winners = [...tally.entries()].filter(([, n]) => n === max).map(([u]) => u);
    for (const u of winners) {
      db.prepare('INSERT INTO awards (guild_id,user_id,type,season_id,lineup_id,created_at) VALUES (?,?,?,?,?,?)')
        .run(poll.guild_id, u, 'potn', poll.season_id, poll.lineup_id, Date.now());
    }
    const board = [...tally.entries()].sort((a, b) => b[1] - a[1])
      .map(([u, n]) => `<@${u}> — ${n} vote${n === 1 ? '' : 's'}`).join('\n');
    result = `${winners.length > 1 ? 'Joint winners' : 'Winner'}: ${winners.map((u) => `<@${u}>`).join(' & ')} 🏆\n\n${board}`;
  }

  const winnerNames = [];
  for (const u of winners) winnerNames.push(await nameOf(channel.guild, u));
  const { file, embed: banner } = bannerParts('potn', {
    title: winners.length ? 'We have a winner!' : 'Results',
    subtitle: winners.length ? `🏆 ${winnerNames.join(' & ')}` : 'No votes this time',
    club: clubName(poll.guild_id),
  });
  await channel.send({
    embeds: [
      banner,
      new EmbedBuilder().setColor(THEMES.potn.embed).setTitle('🏆 Player of the Night — results')
        .setDescription(`**${lineup ? lineup.title : 'Match'}**\n\n${result}`)
        .setFooter(footer(poll.guild_id, 'awards')),
    ],
    files: [file],
    allowedMentions: { users: winners },
  });
  if (poll.message_id) {
    const msg = await channel.messages.fetch(poll.message_id).catch(() => null);
    if (msg) await msg.edit({ components: [] }).catch(() => {});
  }
}

async function closeDue(client) {
  const due = db.prepare('SELECT * FROM polls WHERE closed=0 AND closes_at<=?').all(Date.now());
  for (const p of due) await closePoll(client, p).catch(console.error);
}

// Select menu: potn:vote:<pollId>
async function handle(i, [action, pollId]) {
  if (action !== 'vote') return undefined;
  const poll = db.prepare('SELECT * FROM polls WHERE id=?').get(pollId);
  if (!poll || poll.closed) return i.reply({ content: 'Voting has closed.', flags: EPH });
  if (!eligiblePlayers(poll.lineup_id).includes(i.user.id)) {
    return i.reply({ content: 'Only players who took part in this match can vote.', flags: EPH });
  }
  const nominee = i.values[0];
  if (nominee === i.user.id) return i.reply({ content: 'You cannot vote for yourself.', flags: EPH });
  db.prepare(
    'INSERT INTO votes (poll_id,voter_id,nominee_id) VALUES (?,?,?) ON CONFLICT(poll_id,voter_id) DO UPDATE SET nominee_id=excluded.nominee_id',
  ).run(pollId, i.user.id, nominee);
  return i.reply({ content: 'Vote saved. It is private, and you can change it until voting closes ✅', flags: EPH });
}

module.exports = { start, closeDue, handle };
