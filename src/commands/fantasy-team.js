const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-team').setDescription('View your four fantasy picks'), execute: fantasy.team };
