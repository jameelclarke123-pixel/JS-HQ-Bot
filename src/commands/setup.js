const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { setSetting, EPH } = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Configure the bot for this server (admins only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((o) => o.setName('club_name').setDescription('Project / club name shown in footers (e.g. JS HQ)'))
    .addStringOption((o) => o.setName('team_name').setDescription('Team name shown on the lineup graphic (e.g. Catalonia)'))
    .addRoleOption((o) => o.setName('management_role').setDescription('Role for managers / management'))
    .addChannelOption((o) => o.setName('management_channel').setDescription('Private staff channel for trial applications and private chats').addChannelTypes(ChannelType.GuildText))
    .addChannelOption((o) => o.setName('announcements_channel').setDescription('Where /announce posts go').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addRoleOption((o) => o.setName('trialist_role').setDescription('Role given to accepted trialists'))
    .addRoleOption((o) => o.setName('firstteam_role').setDescription('Role for First Team players')),
  async execute(i) {
    const g = i.guildId;
    const map = [
      ['club_name', i.options.getString('club_name')],
      ['team_name', i.options.getString('team_name')],
      ['management_role', (i.options.getRole('management_role') || {}).id],
      ['management_channel', (i.options.getChannel('management_channel') || {}).id],
      ['announcements_channel', (i.options.getChannel('announcements_channel') || {}).id],
      ['trialist_role', (i.options.getRole('trialist_role') || {}).id],
      ['firstteam_role', (i.options.getRole('firstteam_role') || {}).id],
    ].filter(([, v]) => v);
    for (const [k, v] of map) setSetting(g, k, v);
    await i.reply({
      content: map.length ? `Saved: ${map.map(([k]) => `\`${k}\``).join(', ')} ✅` : 'Nothing changed. Fill in at least one option.',
      flags: EPH,
    });
  },
};
