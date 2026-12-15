const {
  SlashCommandBuilder, ChannelType, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const db = require('../db');
const eaClient = require('../ea');
const ea = require('../features/ea');
const { getSetting, setSetting, isManager, EPH } = require('../utils');

const RESULT_ICON = { win: '🟩', draw: '⬜', loss: '🟥' };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ea')
    .setDescription('EA Pro Clubs results and stats')
    .addSubcommand((s) => s.setName('setclub').setDescription('Link your EA club (managers)')
      .addStringOption((o) => o.setName('name').setDescription('Your club name exactly as in the game, e.g. Catalonia').setRequired(true))
      .addStringOption((o) => o.setName('platform').setDescription('Default: PS5 / Xbox Series / PC')
        .addChoices({ name: 'PS5 / Xbox Series / PC', value: 'common-gen5' }, { name: 'Nintendo Switch', value: 'nx' }))
      .addChannelOption((o) => o.setName('channel').setDescription('Where results are posted (default: this channel)').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((s) => s.setName('check').setDescription('Test the connection to EA (managers)'))
    .addSubcommand((s) => s.setName('sync').setDescription('Check EA for new matches right now (managers)'))
    .addSubcommand((s) => s.setName('results').setDescription('Show the latest results')
      .addIntegerOption((o) => o.setName('count').setDescription('How many (1-10, default 5)').setMinValue(1).setMaxValue(10)))
    .addSubcommand((s) => s.setName('redcard').setDescription('Manager: record/correct a red card for a saved friendly')
      .addStringOption((o) => o.setName('match_id').setDescription('EA match ID (shown in /ea results details)').setRequired(true))
      .addStringOption((o) => o.setName('player').setDescription('Exact EA player name').setRequired(true))
      .addIntegerOption((o) => o.setName('count').setDescription('Total red cards for this player in this match (0-2)').setMinValue(0).setMaxValue(2).setRequired(true))),

  async execute(i) {
    const sub = i.options.getSubcommand();
    const g = i.guildId;
    if (sub !== 'results' && !isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });

    if (sub === 'redcard') {
      try {
        const r = ea.recordManualRedCard(g, i.options.getString('match_id').trim(), i.options.getString('player').trim(), i.options.getInteger('count'), i.user.id);
        return i.reply({ content: `🟥 Recorded ${r.count} red card(s) for **${r.player}** in friendly ${i.options.getString('match_id')}. This manual value is retained through future EA syncs.`, flags: EPH });
      } catch (err) { return i.reply({ content: `Could not record red card: ${err.message}`, flags: EPH }); }
    }

    if (sub === 'setclub') {
      await i.deferReply({ flags: EPH });
      const name = i.options.getString('name').trim();
      const platform = i.options.getString('platform') || 'common-gen5';
      const channel = i.options.getChannel('channel') || i.channel;
      setSetting(g, 'results_channel', channel.id);
      let found;
      try { found = await eaClient.searchClub(name, platform); } catch (err) { return i.editReply(ea.errorText(err)); }
      if (!found.length) {
        return i.editReply(`I could not find a club called **${name}** on that platform. Check the spelling (it must match the in-game name) and the platform.`);
      }
      const exact = found.filter((c) => c.name.toLowerCase() === name.toLowerCase());
      const pick = exact.length === 1 ? exact[0] : (found.length === 1 ? found[0] : null);
      if (pick) {
        const r = await ea.linkClub(i.client, g, pick.clubId, pick.name, platform);
        return i.editReply(ea.linkedMessage(g, pick.name, r));
      }
      const list = (exact.length ? exact : found).slice(0, 25);
      return i.editReply({
        content: 'Several clubs match. Which one is yours?',
        components: [new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder().setCustomId(`ea:pick:${platform}`).setPlaceholder('Choose your club')
            .addOptions(list.map((c) => ({ label: c.name.slice(0, 100) || c.clubId, description: `Club ID ${c.clubId}`, value: `${c.clubId}|${c.name}`.slice(0, 100) }))),
        )],
      });
    }

    if (sub === 'check') {
      await i.deferReply({ flags: EPH });
      const clubId = getSetting(g, 'ea_club_id');
      if (!clubId) return i.editReply('No EA club linked yet. Run `/ea setclub name:Catalonia` first.');
      const platform = getSetting(g, 'ea_platform') || 'common-gen5';
      const lines = [`Club: ${getSetting(g, 'ea_club_name')} (ID ${clubId}, ${platform})`];
      try {
        const matches = await eaClient.getMatches(clubId, platform, 'leagueMatch', 3);
        lines.push('EA connection: OK', `League matches returned: ${matches.length}`);
        if (matches.length) {
          const first = matches[0];
          lines.push(`Match fields: ${Object.keys(first).join(', ')}`);
          lines.push(`Clubs in match: ${Object.keys(first.clubs || {}).join(', ')}`);
          const pm = ea.parseMatch(first, clubId);
          lines.push(pm ? `Read OK: ${pm.gf}-${pm.ga} vs ${pm.opponent} (${pm.result}), ${pm.players.length} players` : 'Could NOT read this match (format differs). Send this message to your developer.');
          const sample = Object.values((first.players || {})[clubId] || {})[0];
          if (sample) lines.push(`Player fields: ${Object.keys(sample).join(', ')}`);
        } else lines.push('No league matches yet (friendlies and playoffs are checked too).');
      } catch (err) {
        lines.push(`EA connection: FAILED. ${ea.errorText(err)}`);
      }
      const st = ea.status.get(g);
      if (st) lines.push(`Last automatic check: ${Math.round((Date.now() - st.at) / 60000)} min ago, ${st.ok ? 'OK' : `problem: ${st.error}`}`);
      return i.editReply(`\`\`\`\n${lines.join('\n')}\n\`\`\``.slice(0, 1990));
    }

    if (sub === 'sync') {
      await i.deferReply({ flags: EPH });
      const r = await ea.syncGuild(i.client, g);
      return i.editReply(`Checked EA: ${r.added} new match${r.added === 1 ? '' : 'es'} found.${r.errors.length ? `\n⚠️ ${r.errors.join(' · ')}` : ''}`);
    }

    // results
    const count = i.options.getInteger('count') || 5;
    const rows = db.prepare('SELECT * FROM ea_matches WHERE guild_id=? ORDER BY ts DESC LIMIT ?').all(g, count);
    if (!rows.length) return i.reply({ content: 'No results saved yet.', flags: EPH });
    return i.reply({
      content: rows.map((m) => `${RESULT_ICON[m.result]} **${m.goals_for}–${m.goals_against}** vs ${m.opponent} · ${ea.TYPE_LABEL[m.match_type] || 'Match'} · <t:${m.ts}:R>`).join('\n'),
      flags: EPH,
    });
  },
};
