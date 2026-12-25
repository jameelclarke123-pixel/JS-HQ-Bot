const { SlashCommandBuilder, ChannelType } = require('discord.js');
const db = require('../db');
const { getSetting, setSetting, isManager, EPH } = require('../utils');
const { validTimezone } = require('../features/schedule');
const chatter = require('../features/chatter');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('chatter')
    .setDescription('Let the bot start random conversations in a channel (managers)')
    .addSubcommand((s) => s.setName('on').setDescription('Turn random messages on')
      .addChannelOption((o) => o.setName('channel').setDescription('Where the bot talks').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addIntegerOption((o) => o.setName('per_day').setDescription('Max messages per day (1-8, default 3)').setMinValue(1).setMaxValue(8))
      .addStringOption((o) => o.setName('timezone').setDescription('For the 10am-10pm window (default America/New_York)')))
    .addSubcommand((s) => s.setName('off').setDescription('Turn random messages off'))
    .addSubcommand((s) => s.setName('now').setDescription('Send one message right now (to test it)'))
    .addSubcommand((s) => s.setName('status').setDescription('Show the current setting')),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    const g = i.guildId;
    const sub = i.options.getSubcommand();

    if (sub === 'off') {
      db.prepare("DELETE FROM settings WHERE guild_id=? AND key='chatter_channel'").run(g);
      return i.reply({ content: 'Random messages are off ✅', flags: EPH });
    }
    if (sub === 'status') {
      const ch = getSetting(g, 'chatter_channel');
      return i.reply({
        content: ch
          ? `On in <#${ch}> · up to **${getSetting(g, 'chatter_per_day') || 3}** per day between 10am and 10pm (${getSetting(g, 'chatter_tz') || 'America/New_York'}). It stays quiet if its own message is still the latest in the channel.`
          : 'Random messages are off. Turn them on with `/chatter on`.',
        flags: EPH,
      });
    }
    if (sub === 'now') {
      if (!getSetting(g, 'chatter_channel')) return i.reply({ content: 'Turn it on first with `/chatter on`.', flags: EPH });
      await i.deferReply({ flags: EPH });
      const ok = await chatter.postOne(i.client, g, { force: true }).catch((e) => { console.error(e); return false; });
      return i.editReply(ok ? 'Sent ✅' : 'I could not post there. Check my permissions in that channel.');
    }

    const channel = i.options.getChannel('channel');
    const tz = i.options.getString('timezone') || 'America/New_York';
    if (!validTimezone(tz)) return i.reply({ content: 'Unknown time zone. Use a name like `America/New_York` or `America/Chicago`.', flags: EPH });
    const need = ['ViewChannel', 'SendMessages', 'AddReactions', 'ReadMessageHistory'];
    const missing = need.filter((p) => !channel.permissionsFor(i.guild.members.me)?.has(p));
    if (missing.length) return i.reply({ content: `I can't use <#${channel.id}> yet. Missing permissions: ${missing.join(', ')}.`, flags: EPH });
    setSetting(g, 'chatter_channel', channel.id);
    setSetting(g, 'chatter_per_day', String(i.options.getInteger('per_day') || 3));
    setSetting(g, 'chatter_tz', tz);
    return i.reply({ content: `Random messages are on in <#${channel.id}> ✅ Try one now with \`/chatter now\`. Turn them off any time with \`/chatter off\`.`, flags: EPH });
  },
};
