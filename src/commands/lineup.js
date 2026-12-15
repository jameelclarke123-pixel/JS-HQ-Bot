const { SlashCommandBuilder } = require('discord.js');
const { FORMATIONS } = require('../config');
const { isManager, EPH } = require('../utils');
const lineup = require('../features/lineup');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lineup')
    .setDescription('Create a Starting XI post (managers)')
    .addStringOption((o) => o.setName('title').setDescription('e.g. UFL Tournament 12/12/2026').setRequired(true))
    .addStringOption((o) => o.setName('time').setDescription('e.g. 9:00 EST ').setRequired(true))
    .addStringOption((o) => o.setName('formation').setDescription('Formation').setRequired(true)
      .addChoices(...Object.keys(FORMATIONS).map((f) => ({ name: f, value: f })))),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    return lineup.create(i);
  },
};
