const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-history').setDescription('Show previous fantasy friendly results'), execute: fantasy.history };
