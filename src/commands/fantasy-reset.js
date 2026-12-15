const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-reset').setDescription('Reset the fantasy competition for this server (managers)'), execute: fantasy.reset };
