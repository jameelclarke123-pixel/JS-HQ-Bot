// Run once (and again whenever you change commands):  npm run deploy
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { REST, Routes } = require('discord.js');

const body = fs.readdirSync(path.join(__dirname, 'src/commands'))
  .filter((f) => f.endsWith('.js'))
  .map((f) => require(`./src/commands/${f}`).data.toJSON());

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
const rest = new REST().setToken(DISCORD_TOKEN);
const route = GUILD_ID ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID) : Routes.applicationCommands(CLIENT_ID);

rest.put(route, { body })
  .then((r) => console.log(`Registered ${r.length} commands ${GUILD_ID ? 'to your server (instant)' : 'globally (can take up to an hour)'}`))
  .catch(console.error);
