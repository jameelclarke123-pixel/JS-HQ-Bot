// Availability posts: "Available / Unavailable / Unsure" buttons per match night.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../db');
const { THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  getSetting, clubName, footer, positionSelect, pingParts, EPH,
} = require('../utils');

async function buildMatchday(guild, id, { fresh = false } = {}) {
  const md = db.prepare('SELECT * FROM matchdays WHERE id=? AND guild_id=?').get(id, guild.id);
  if (!md) throw new Error('Availability post does not belong to this server.');
  const rows = db.prepare('SELECT user_id,status FROM availability WHERE matchday_id=?').all(id);
  const count = (s) => rows.filter((r) => r.status === s).length;

  // positions each player plays, e.g. RM/CAM/ST
  const players = new Map(
    db.prepare('SELECT user_id,main_pos,backup_pos FROM players WHERE guild_id=?').all(guild.id).map((r) => [r.user_id, r]),
  );
  const posOf = (uid) => {
    const p = players.get(uid);
    if (!p || !p.main_pos) return '';
    return [p.main_pos, ...(p.backup_pos ? p.backup_pos.split(',') : [])].filter((v, i, a) => a.indexOf(v) === i).join('/');
  };
  // Show real names instead of <@id> mentions: the Discord app only turns a mention into a
  // name if it has already loaded that user, so offline members showed as raw numbers.
  const labels = new Map();
  for (const r of rows) {
    if (labels.has(r.user_id)) continue;
    let m = guild.members.cache.get(r.user_id) || null;
    if (!m) { try { m = await guild.members.fetch(r.user_id); } catch { /* left the server */ } }
    labels.set(r.user_id, m ? `**${m.displayName.replace(/([\\*_`~|>])/g, '\\$1')}**` : '*Former member*');
  }
  const list = (s) => {
    const lines = rows.filter((r) => r.status === s).map((r) => {
      const pos = posOf(r.user_id);
      const who = labels.get(r.user_id);
      return pos ? `${who} · \`${pos}\`` : who;
    });
    if (!lines.length) return '—';
    let out = '';
    let shown = 0;
    for (const l of lines) {
      if (out.length + l.length + 1 > 960) { out += `…and ${lines.length - shown} more`; break; }
      out += `${l}\n`;
      shown++;
    }
    return out.trim();
  };

  // "awaiting response" = Trialists / First Team players who haven't answered yet
  let awaiting = null;
  const roleIds = ['trialist_role', 'firstteam_role'].map((k) => getSetting(guild.id, k)).filter(Boolean);
  if (roleIds.length) {
    try {
      const members = await guild.members.fetch();
      const responded = new Set(rows.map((r) => r.user_id));
      awaiting = members.filter(
        (m) => !m.user.bot && !responded.has(m.id) && roleIds.some((r) => m.roles.cache.has(r)),
      ).size;
    } catch { /* ignore */ }
  }

  const embed = new EmbedBuilder()
    .setColor(THEMES.availability.embed)
    .setTitle('📅 Availability')
    .setDescription(
      `Be on for **${md.kickoff}**\nManager: <@${md.created_by}>\n\nTell the team if you can play using the buttons below. You can change your answer any time.`,
    )
    .addFields(
      { name: `✅ Available (${count('available')})`, value: list('available') },
      { name: `❌ Unavailable (${count('unavailable')})`, value: list('unavailable') },
      { name: `❓ Unsure (${count('unsure')})`, value: list('unsure') },
    )
    .setFooter(footer(guild.id, 'availability'));
  if (awaiting !== null) embed.addFields({ name: '⚪ Awaiting response', value: String(awaiting) });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`avail:set:${id}:available`).setLabel('Available').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`avail:set:${id}:unavailable`).setLabel('Unavailable').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`avail:set:${id}:unsure`).setLabel('Unsure').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`avail:pos:${id}`).setLabel('My positions').setEmoji('🎽').setStyle(ButtonStyle.Primary),
  );
  // Always attach the banner (it is cached, so this is cheap). Edits replace the old
  // attachment with this one, so the banner can never disappear after a button press.
  const { file, embed: banner } = bannerParts('availability', {
    title: md.title, subtitle: `Be on for ${md.kickoff}`, club: clubName(guild.id),
  });
  return { embeds: [banner, embed], files: [file], components: [row], ...(fresh ? {} : { attachments: [] }) };
}

function saveAvailability(id, userId, status, guildId) {
  const md = db.prepare('SELECT id FROM matchdays WHERE id=? AND guild_id=?').get(id, guildId);
  if (!md) throw new Error('That availability post belongs to a different server or no longer exists.');
  db.prepare(
    'INSERT INTO availability (matchday_id,user_id,status) VALUES (?,?,?) ON CONFLICT(matchday_id,user_id) DO UPDATE SET status=excluded.status',
  ).run(id, userId, status);
}

async function refreshMatchday(client, id) {
  const md = db.prepare('SELECT * FROM matchdays WHERE id=?').get(id);
  if (!md || !md.message_id) return;
  const channel = await client.channels.fetch(md.channel_id);
  const msg = await channel.messages.fetch(md.message_id);
  await msg.edit(await buildMatchday(channel.guild, id));
}

// Slash command: /matchday
// Posts one availability message. Used by /matchday and by scheduled posts.
async function postMatchday(channel, { title, kickoff, ping, createdBy }) {
  const guild = channel.guild;
  const info = db.prepare(
    'INSERT INTO matchdays (guild_id,channel_id,title,kickoff,created_by,created_at) VALUES (?,?,?,?,?,?)',
  ).run(guild.id, channel.id, title, kickoff, createdBy, Date.now());
  const id = Number(info.lastInsertRowid);
  const pp = pingParts(ping);
  const payload = await buildMatchday(guild, id, { fresh: true });
  const msg = await channel.send({
    ...payload,
    content: pp.text ? `${pp.text} 📅 **${title}** · be on for **${kickoff}**. Tell us if you can play below!` : undefined,
    allowedMentions: pp.allowedMentions,
  });
  db.prepare('UPDATE matchdays SET message_id=? WHERE id=?').run(msg.id, id);
  return msg;
}

async function create(i) {
  await i.deferReply({ flags: EPH });
  await postMatchday(i.channel, {
    title: i.options.getString('title'),
    kickoff: i.options.getString('time'),
    ping: i.options.getString('ping'),
    createdBy: i.user.id,
  });
  await i.editReply('Availability post created ✅');
}

const POSITIONS_PROMPT = { min: 1, max: 4, placeholder: 'Choose every position you play (up to 4)' };

// Buttons: avail:set:<id>:<status> | avail:pos:<id>
async function handle(i, [action, id, status]) {
  if (action === 'pos') {
    return i.reply({
      content: 'Choose **every position you can play** (up to 4). If you pick more than one, you will be asked which is your main.',
      components: [positionSelect(`profile:regmain:${id}:none`, POSITIONS_PROMPT)],
      flags: EPH,
    });
  }
  if (action !== 'set') return undefined;
  const p = db.prepare('SELECT main_pos FROM players WHERE guild_id=? AND user_id=?').get(i.guildId, i.user.id);
  if (!p || !p.main_pos) {
    // short private registration: pick the positions you play first
    return i.reply({
      content: 'Before you respond, choose **every position you can play** (up to 4):',
      components: [positionSelect(`profile:regmain:${id}:${status}`, POSITIONS_PROMPT)],
      flags: EPH,
    });
  }
  const md = db.prepare('SELECT id FROM matchdays WHERE id=? AND guild_id=?').get(id, i.guildId);
  if (!md) return i.reply({ content: 'That availability post belongs to a different server or no longer exists.', flags: EPH });
  saveAvailability(id, i.user.id, status, i.guildId);
  await i.deferUpdate();
  await i.editReply(await buildMatchday(i.guild, id));
  return undefined;
}

module.exports = { buildMatchday, refreshMatchday, saveAvailability, postMatchday, create, handle };
