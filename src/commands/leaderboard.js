const { SlashCommandBuilder } = require('discord.js');
const { leaderboard } = require('../features/ea');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Club leaderboards from EA match data')
    .addStringOption((o) => o.setName('stat').setDescription('What to rank').setRequired(true).addChoices(
      { name: 'Goals', value: 'goals' },
      { name: 'Assists', value: 'assists' },
      { name: 'Average rating (min 3 games)', value: 'rating' },
      { name: 'Appearances', value: 'appearances' },
      { name: 'Man of the match', value: 'motm' },
      { name: 'Player of the Night votes', value: 'potn' },
    ))
    .addStringOption((o) => o.setName('period').setDescription('Default: current season').addChoices(
      { name: 'Current season', value: 'season' },
      { name: 'All time', value: 'all' },
    )),
  async execute(i) {
    return i.reply(leaderboard(i.guild, i.options.getString('stat'), i.options.getString('period') || 'season'));
  },
};
