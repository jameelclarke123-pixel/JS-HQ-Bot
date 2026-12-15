const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy').setDescription('View the fantasy competition leaderboard'), execute: fantasy.leaderboard };
