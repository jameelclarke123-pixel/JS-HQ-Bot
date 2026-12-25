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
    .addSubcommand((s) => s.setName('now').setDescription('Send a message right now')
      .addStringOption((o) => o.setName('kind').setDescription('Which type (default: random)').addChoices(
        { name: 'Banter', value: 'banter' }, { name: 'Poll (A or B)', value: 'poll' }, { name: 'Trivia', value: 'trivia' },
        { name: 'Club stats', value: 'stats' }, { name: 'One of our custom messages', value: 'custom' })))
    .addSubcommand((s) => s.setName('say').setDescription('Make the bot post exactly your message in the chatter channel')
      .addStringOption((o) => o.setName('text').setDescription('What the bot should say').setRequired(true).setMaxLength(1500)))
    .addSubcommand((s) => s.setName('add').setDescription('Add your own message to the random pool')
      .addStringOption((o) => o.setName('text').setDescription('The message').setRequired(true).setMaxLength(500)))
    .addSubcommand((s) => s.setName('list').setDescription('Show your custom messages'))
    .addSubcommand((s) => s.setName('remove').setDescription('Delete one of your custom messages')
      .addIntegerOption((o) => o.setName('id').setDescription('The number from /chatter list').setRequired(true)))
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
    if (sub === 'add') {
      const info = db.prepare('INSERT INTO chatter_messages (guild_id,text,created_by) VALUES (?,?,?)').run(g, i.options.getString('text'), i.user.id);
      return i.reply({ content: `Added as **#${info.lastInsertRowid}** ✅ It can now appear in the random messages. Use \`/chatter now kind:custom\` to see one.`, flags: EPH });
    }
    if (sub === 'list') {
      const rows = db.prepare('SELECT id,text FROM chatter_messages WHERE guild_id=? ORDER BY id').all(g);
      return i.reply({ content: rows.length ? rows.map((r) => `**#${r.id}** ${r.text}`).join('\n').slice(0, 1900) : 'No custom messages yet. Add one with `/chatter add`.', flags: EPH });
    }
    if (sub === 'remove') {
      const info = db.prepare('DELETE FROM chatter_messages WHERE id=? AND guild_id=?').run(i.options.getInteger('id'), g);
      return i.reply({ content: info.changes ? 'Removed ✅' : 'No custom message with that number.', flags: EPH });
    }
    if (sub === 'now' || sub === 'say') {
      if (!getSetting(g, 'chatter_channel')) return i.reply({ content: 'Turn it on first with `/chatter on`.', flags: EPH });
      await i.deferReply({ flags: EPH });
      const opts = sub === 'say' ? { force: true, text: i.options.getString('text') } : { force: true, kind: i.options.getString('kind') };
      const ok = await chatter.postOne(i.client, g, opts).catch((e) => { console.error(e); return false; });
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
