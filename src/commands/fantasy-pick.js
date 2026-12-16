const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-pick').setDescription('Choose your four players from the latest Starting XI'), execute: fantasy.pick };
