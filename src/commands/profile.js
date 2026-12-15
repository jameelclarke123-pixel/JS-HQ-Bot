const { SlashCommandBuilder } = require('discord.js');
const { buildProfile } = require('../features/profile');
const { EPH } = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('profile')
    .setDescription('View your player profile (or another player\'s)')
    .addUserOption((o) => o.setName('player').setDescription('Another player')),
  async execute(i) {
    await i.deferReply({ flags: EPH });
    const user = i.options.getUser('player') || i.user;
    await i.editReply(await buildProfile(i.guild, user, i.user.id));
  },
};
