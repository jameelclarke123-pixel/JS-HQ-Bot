require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Collection, Events, MessageFlags } = require('discord.js');

require('./src/db');
const matchday = require('./src/features/matchday');
const profile = require('./src/features/profile');
const lineup = require('./src/features/lineup');
const potn = require('./src/features/potn');
const trials = require('./src/features/trials');
const ea = require('./src/features/ea');
const fantasy = require('./src/features/fantasy');
const schedule = require('./src/features/schedule');
const chatter = require('./src/features/chatter');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });

const commands = new Collection();
for (const file of fs.readdirSync(path.join(__dirname, 'src/commands')).filter((f) => f.endsWith('.js'))) {
  const cmd = require(`./src/commands/${file}`);
  commands.set(cmd.data.name, cmd);
}

// customId prefix -> handler
const handlers = { avail: matchday.handle, profile: profile.handle, lineup: lineup.handle, potn: potn.handle, apply: trials.handle, ea: ea.handle, fantasy: fantasy.handle };

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  potn.closeDue(client).catch(console.error);
  setInterval(() => potn.closeDue(client).catch(console.error), 60 * 1000); // close finished polls
  // scheduled availability posts (checked every minute)
  schedule.runDue(client).catch(console.error);
  setInterval(() => schedule.runDue(client).catch(console.error), 60 * 1000);
  // random chat messages (off unless a manager runs /chatter on)
  setInterval(() => chatter.tick(client).catch(console.error), 10 * 60 * 1000);
  // check EA for new matches (about every 5 minutes, only if a club is linked with /ea setclub)
  setTimeout(() => ea.pollAll(client).catch(console.error), 20 * 1000);
  setInterval(() => ea.pollAll(client).catch(console.error), 5 * 60 * 1000);
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (!i.inGuild()) return;
    if (i.isChatInputCommand()) {
      const cmd = commands.get(i.commandName);
      if (cmd) await cmd.execute(i);
      return;
    }
    if (i.isMessageComponent() || i.isModalSubmit()) {
      const [prefix, ...parts] = i.customId.split(':');
      if (handlers[prefix]) await handlers[prefix](i, parts);
    }
  } catch (err) {
    console.error(err);
    const msg = { content: 'Something went wrong. Please try again.', flags: MessageFlags.Ephemeral };
    if (i.replied || i.deferred) await i.followUp(msg).catch(() => {});
    else await i.reply(msg).catch(() => {});
  }
});

client.login(process.env.DISCORD_TOKEN);
