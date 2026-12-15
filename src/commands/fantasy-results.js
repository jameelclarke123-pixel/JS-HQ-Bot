const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-results').setDescription('Show the top five fantasy players from the latest friendly'), execute: fantasy.results };
