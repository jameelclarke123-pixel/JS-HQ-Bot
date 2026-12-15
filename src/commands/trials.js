const { SlashCommandBuilder } = require('discord.js');
const { isManager, EPH } = require('../utils');
const trials = require('../features/trials');

module.exports = {
  data: new SlashCommandBuilder().setName('trials').setDescription('Post the trial application panel (managers)'),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    return trials.postPanel(i);
  },
};
