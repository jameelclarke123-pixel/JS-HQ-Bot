const { SlashCommandBuilder } = require('discord.js');
const { isManager, EPH } = require('../utils');
const matchday = require('../features/matchday');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('matchday')
    .setDescription('Post an availability message for a match night (managers)')
    .addStringOption((o) => o.setName('title').setDescription('e.g. UFL Tournament 12/12/2026 12/12/2026').setRequired(true))
    .addStringOption((o) => o.setName('time').setDescription('e.g. 9:00 EST ').setRequired(true))
    .addStringOption((o) => o.setName('ping').setDescription('Who to tag (default: @everyone)').addChoices(
      { name: '@everyone (default)', value: 'everyone' },
      { name: '@here (online members)', value: 'here' },
      { name: 'No ping', value: 'none' },
    )),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    return matchday.create(i);
  },
};
