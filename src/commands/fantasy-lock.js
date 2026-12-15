const { SlashCommandBuilder } = require('discord.js');
const fantasy = require('../features/fantasy');
module.exports = { data: new SlashCommandBuilder().setName('fantasy-lock').setDescription('Lock fantasy picks when the friendly starts (managers)'), execute: fantasy.lock };
