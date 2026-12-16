const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = {
  data: new SlashCommandBuilder()
    .setName('fantasy-preview')
    .setDescription('Preview player Fantasy points from recent saved friendlies (does not save points)'),
  execute: fantasy.preview,
};
