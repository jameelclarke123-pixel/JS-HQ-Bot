// "My Profile": positions, status, record, awards, Speak to Management.
const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
} = require('discord.js');
const db = require('../db');
const { THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  getSetting, clubName, footer, activeSeason, ensurePlayer, positionSelect, EPH,
} = require('../utils');
const { saveAvailability, refreshMatchday } = require('./matchday');
const eaStats = require('./ea');

async function buildProfile(guild, user, viewerId) {
  const g = guild.id;
  const p = db.prepare('SELECT * FROM players WHERE guild_id=? AND user_id=?').get(g, user.id);
  const appearances = db.prepare(
    `SELECT COUNT(*) c FROM attendance a JOIN lineups l ON l.id=a.lineup_id
     WHERE l.guild_id=? AND a.user_id=? AND a.status IN ('confirmed','late')`,
  ).get(g, user.id).c;
  const season = activeSeason(g);
  const awardsAll = db.prepare("SELECT COUNT(*) c FROM awards WHERE guild_id=? AND user_id=? AND type='potn'").get(g, user.id).c;
  const awardsSeason = season
    ? db.prepare("SELECT COUNT(*) c FROM awards WHERE guild_id=? AND user_id=? AND type='potn' AND season_id=?").get(g, user.id, season.id).c
    : 0;
  const app = db.prepare('SELECT status FROM applications WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 1').get(g, user.id);

  let status = 'Not registered';
  try {
    const m = await guild.members.fetch(user.id);
    const ft = getSetting(g, 'firstteam_role');
    const tr = getSetting(g, 'trialist_role');
    if (ft && m.roles.cache.has(ft)) status = 'First Team (1st)'; // First Team wins if both
    else if (tr && m.roles.cache.has(tr)) status = 'Trialist (TRL)';
  } catch { /* left the server */ }

  const embed = new EmbedBuilder()
    .setColor(THEMES.profile.embed)
    .setTitle('👤 Player profile')
    .setThumbnail(user.displayAvatarURL({ extension: 'png', size: 256 }))
    .addFields(
      { name: 'Main position', value: p && p.main_pos ? p.main_pos : 'Not saved yet', inline: true },
      { name: 'Backups', value: p && p.backup_pos ? p.backup_pos.split(',').join(', ') : '—', inline: true },
      { name: 'Squad status', value: status, inline: true },
      { name: 'Appearances', value: String(appearances), inline: true },
      { name: `🏆 Player of the Night${season ? ` (${season.name})` : ''}`, value: `${awardsSeason} this season · ${awardsAll} all-time`, inline: true },
    )
    .setFooter(footer(g, 'squad'));
  if (app) embed.addFields({ name: 'Trial application', value: app.status, inline: true });
  const eaName = eaStats.linkedName(g, user.id);
  const es = eaName ? eaStats.playerStats(g, eaName, 'season') : null;
  if (es) {
    embed.addFields({
      name: `📊 EA stats${season ? ` (${season.name})` : ''}`,
      value: `${es.games} games · ${es.goals} goals · ${es.assists} assists · ${es.rating ? es.rating.toFixed(2) : '–'} avg · ${es.motm} MOTM`,
    });
  }

  const components = [];
  if (viewerId === user.id) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('profile:pos').setLabel('My positions').setEmoji('🎽').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('profile:speak').setLabel('Speak to Management').setEmoji('💬').setStyle(ButtonStyle.Secondary),
    ));
  }
  const { file, embed: banner } = bannerParts('profile', {
    title: user.displayName || user.username, subtitle: status, club: clubName(g),
  });
  return { embeds: [banner, embed], files: [file], components };
}

function saveMain(guildId, userId, pos) {
  ensurePlayer(guildId, userId);
  db.prepare('UPDATE players SET main_pos=? WHERE guild_id=? AND user_id=?').run(pos, guildId, userId);
}

// main position + any other positions the player can play
function savePositions(guildId, userId, main, others) {
  ensurePlayer(guildId, userId);
  db.prepare('UPDATE players SET main_pos=?, backup_pos=? WHERE guild_id=? AND user_id=?')
    .run(main, others.length ? others.join(',') : null, guildId, userId);
}

const POSITIONS_PROMPT = { min: 1, max: 4, placeholder: 'Choose every position you play (up to 4)' };
const posText = (main, others) => `**${main}** (main)${others.length ? ` · ${others.join(', ')}` : ''}`;

// After positions are saved from an availability post: apply the answer (unless status is 'none') and refresh the post.
async function finishRegistration(i, matchdayId, status, main, others) {
  savePositions(i.guildId, i.user.id, main, others);
  if (status !== 'none') saveAvailability(matchdayId, i.user.id, status, i.guildId);
  await i.update({
    content: `Saved your positions: ${posText(main, others)} ✅${status !== 'none' ? ' Your response is in too.' : ''}`,
    components: [],
  });
  if (matchdayId !== '0') refreshMatchday(i.client, matchdayId).catch(console.error);
}

// Buttons / selects: profile:<action>[:...]
async function handle(i, [action, a, b, c]) {
  switch (action) {
    case 'pos':
      return i.reply({
        content: 'Choose **every position you can play** (up to 4). If you pick more than one, you will be asked which is your main.',
        components: [positionSelect('profile:regmain:0:none', POSITIONS_PROMPT)],
        flags: EPH,
      });

    case 'main':
      return i.reply({ content: 'Choose your main position:', components: [positionSelect('profile:setmain')], flags: EPH });

    case 'backup':
      return i.reply({
        content: 'Choose up to 3 backup positions (optional):',
        components: [positionSelect('profile:setbackup', { min: 1, max: 3, placeholder: 'Backup positions' })],
        flags: EPH,
      });

    case 'setmain':
      saveMain(i.guildId, i.user.id, i.values[0]);
      return i.update({ content: `Main position saved: **${i.values[0]}** ✅`, components: [] });

    case 'setbackup':
      ensurePlayer(i.guildId, i.user.id);
      db.prepare('UPDATE players SET backup_pos=? WHERE guild_id=? AND user_id=?').run(i.values.join(','), i.guildId, i.user.id);
      return i.update({ content: `Backup positions saved: **${i.values.join(', ')}** ✅`, components: [] });

    case 'regmain': { // positions chosen: profile:regmain:<matchdayId or 0>:<status or none>
      if (i.values.length === 1) return finishRegistration(i, a, b, i.values[0], []);
      return i.update({
        content: `You picked ${i.values.join(', ')}. Which one is your **main** position?`,
        components: [positionSelect(`profile:regpick:${a}:${b}:${i.values.join('-')}`, { placeholder: 'Choose your main position', only: i.values })],
      });
    }

    case 'regpick': { // main chosen: profile:regpick:<matchdayId>:<status>:<RM-CAM-ST>
      const main = i.values[0];
      return finishRegistration(i, a, b, main, c.split('-').filter((x) => x !== main));
    }

    case 'speak': {
      const role = getSetting(i.guildId, 'management_role');
      const chId = getSetting(i.guildId, 'management_channel');
      let parent = chId ? await i.guild.channels.fetch(chId) : i.channel;
      if (parent && parent.isThread()) parent = parent.parent;
      if (!parent || parent.type !== ChannelType.GuildText) {
        return i.reply({ content: 'Management has not set up a channel for conversations yet.', flags: EPH });
      }
      await i.deferReply({ flags: EPH });
      const thread = await parent.threads.create({
        name: `talk-${i.user.username}`.slice(0, 90),
        type: ChannelType.PrivateThread,
        invitable: false,
        reason: 'Speak to Management',
      });
      await thread.members.add(i.user.id);
      await thread.send(
        `${role ? `<@&${role}> ` : ''}<@${i.user.id}> would like to talk to management. Only people added to this thread (and moderators with thread access) can read it.`,
      );
      return i.editReply(`Private conversation opened: ${thread}`);
    }

    default:
      return undefined;
  }
}

module.exports = { buildProfile, handle };
