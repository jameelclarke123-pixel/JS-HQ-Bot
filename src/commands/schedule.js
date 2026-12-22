const { SlashCommandBuilder } = require('discord.js');
const db = require('../db');
const { isManager, EPH } = require('../utils');
const sch = require('../features/schedule');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('schedule')
    .setDescription('Automatic availability posts, e.g. every Tuesday and Thursday (managers)')
    .addSubcommand((s) => s.setName('add').setDescription('Create a repeating availability post')
      .addStringOption((o) => o.setName('days').setDescription('e.g. Tue,Thu  or  weekdays  or  daily').setRequired(true))
      .addStringOption((o) => o.setName('post_at').setDescription('When the bot posts it, e.g. 12:00 or 3pm').setRequired(true))
      .addStringOption((o) => o.setName('title').setDescription('Use {date} for the day, e.g. UFL Tournament {date}').setRequired(true))
      .addStringOption((o) => o.setName('time').setDescription('Kickoff shown on the post, e.g. 9pm EST').setRequired(true))
      .addStringOption((o) => o.setName('timezone').setDescription('Time zone for post_at (default America/New_York), e.g. America/Chicago'))
      .addStringOption((o) => o.setName('ping').setDescription('Who to tag (default: @everyone)').addChoices(
        { name: '@everyone (default)', value: 'everyone' },
        { name: '@here (online members)', value: 'here' },
        { name: 'No ping', value: 'none' },
      ))
      .addChannelOption((o) => o.setName('channel').setDescription('Where to post (default: this channel)')))
    .addSubcommand((s) => s.setName('list').setDescription('Show this server\'s scheduled availability posts'))
    .addSubcommand((s) => s.setName('remove').setDescription('Delete a scheduled post')
      .addIntegerOption((o) => o.setName('id').setDescription('The number from /schedule list').setRequired(true))),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    const sub = i.options.getSubcommand();

    if (sub === 'list') {
      const rows = db.prepare('SELECT * FROM schedules WHERE guild_id=? ORDER BY id').all(i.guildId);
      if (!rows.length) return i.reply({ content: 'No scheduled availability posts yet. Create one with `/schedule add`.', flags: EPH });
      return i.reply({
        content: rows.map((s) => `**#${s.id}** · ${sch.describe(s)} → <#${s.channel_id}>\n${s.title} · be on for ${s.kickoff}`).join('\n\n'),
        flags: EPH,
      });
    }

    if (sub === 'remove') {
      const info = db.prepare('DELETE FROM schedules WHERE id=? AND guild_id=?').run(i.options.getInteger('id'), i.guildId);
      return i.reply({ content: info.changes ? 'Schedule removed ✅' : 'No schedule with that number in this server.', flags: EPH });
    }

    const days = sch.parseDays(i.options.getString('days'));
    if (!days.length) return i.reply({ content: 'I couldn\'t read those days. Try `Tue,Thu`, `weekdays` or `daily`.', flags: EPH });
    const at = sch.parseTime(i.options.getString('post_at'));
    if (!at) return i.reply({ content: 'I couldn\'t read that post time. Try `12:00` or `3pm`.', flags: EPH });
    const tz = i.options.getString('timezone') || 'America/New_York';
    if (!sch.validTimezone(tz)) return i.reply({ content: 'Unknown time zone. Use a name like `America/New_York` or `America/Chicago`.', flags: EPH });
    const channel = i.options.getChannel('channel') || i.channel;
    const me = i.guild.members.me;
    const need = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'];
    const missing = need.filter((p) => !channel.permissionsFor(me)?.has(p));
    if (missing.length) return i.reply({ content: `I can't post in <#${channel.id}> yet. Missing permissions: ${missing.join(', ')}.`, flags: EPH });

    const info = db.prepare(
      'INSERT INTO schedules (guild_id,channel_id,days,post_time,tz,title,kickoff,ping,created_by) VALUES (?,?,?,?,?,?,?,?,?)',
    ).run(i.guildId, channel.id, days.join(','), at, tz, i.options.getString('title'), i.options.getString('time'),
      i.options.getString('ping') || 'everyone', i.user.id);
    const row = db.prepare('SELECT * FROM schedules WHERE id=?').get(info.lastInsertRowid);
    return i.reply({ content: `Scheduled ✅ **#${row.id}** · ${sch.describe(row)} → <#${channel.id}>\nIt will post "${row.title}" with kickoff ${row.kickoff}. Remove it any time with \`/schedule remove id:${row.id}\`.`, flags: EPH });
  },
};
