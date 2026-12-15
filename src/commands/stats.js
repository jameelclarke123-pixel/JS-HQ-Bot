const { SlashCommandBuilder } = require('discord.js');
const { playerCard } = require('../features/ea');
const { EPH } = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stats')
    .setDescription('EA match stats for a player (season and all-time)')
    .addUserOption((o) => o.setName('player').setDescription('Another player (default: you)')),
  async execute(i) {
    const user = i.options.getUser('player') || i.user;
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    const card = playerCard(i.guild, member || user);
    if (!card) {
      return i.reply({ content: `${user.id === i.user.id ? 'You have' : 'They have'} not linked an EA name yet. Use \`/link gamertag:YourEAName\`.`, flags: EPH });
    }
    return i.reply(card);
  },
};
