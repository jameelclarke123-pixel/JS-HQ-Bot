const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-pick').setDescription('Choose four players from the registered club roster'), execute: fantasy.pick };
