const { SlashCommandBuilder } = require('discord.js');
const db = require('../db');
const { isManager, EPH } = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('link')
    .setDescription('Link your EA name so your match stats show on your profile')
    .addStringOption((o) => o.setName('gamertag').setDescription('Your EA / in-game name exactly as it appears').setRequired(true))
    .addUserOption((o) => o.setName('player').setDescription('Link someone else (managers only)')),
  async execute(i) {
    const target = i.options.getUser('player') || i.user;
    if (target.id !== i.user.id && !isManager(i.member)) return i.reply({ content: 'Only managers can link other players.', flags: EPH });
    const name = i.options.getString('gamertag').trim().slice(0, 40);
    const clash = db.prepare('SELECT user_id FROM ea_links WHERE guild_id=? AND LOWER(ea_name)=LOWER(?) AND user_id<>?').get(i.guildId, name, target.id);
    if (clash) return i.reply({ content: `That EA name is already linked to <@${clash.user_id}>.`, flags: EPH });
    db.prepare(
      'INSERT INTO ea_links (guild_id,user_id,ea_name) VALUES (?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET ea_name=excluded.ea_name',
    ).run(i.guildId, target.id, name);
    const seen = db.prepare('SELECT 1 x FROM ea_match_players WHERE guild_id=? AND LOWER(name)=LOWER(?) LIMIT 1').get(i.guildId, name);
    return i.reply({
      content: seen
        ? `Linked <@${target.id}> to EA name **${name}** ✅ Use \`/stats\` to see the numbers.`
        : `Linked <@${target.id}> to **${name}** ✅ I have not seen that name in your club's matches yet. Check the spelling matches your EA name; stats appear after your next match.`,
      flags: EPH,
      allowedMentions: { users: [] },
    });
  },
};
