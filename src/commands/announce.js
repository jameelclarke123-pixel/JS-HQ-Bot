const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  isManager, getSetting, clubName, footer, pingParts, EPH,
} = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Post a club news embed (managers)')
    .addStringOption((o) => o.setName('title').setDescription('Headline').setRequired(true))
    .addStringOption((o) => o.setName('message').setDescription('Message (use \\n for a new line)').setRequired(true))
    .addStringOption((o) => o.setName('ping').setDescription('Who to tag (default: @everyone)').addChoices(
      { name: '@everyone (default)', value: 'everyone' },
      { name: '@here (online members)', value: 'here' },
      { name: 'No ping', value: 'none' },
    )),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    const chId = getSetting(i.guildId, 'announcements_channel');
    const ch = chId ? await i.guild.channels.fetch(chId) : i.channel;
    const title = i.options.getString('title');
    const { file, embed: banner } = bannerParts('news', { title, subtitle: 'Club news & updates', club: clubName(i.guildId) });
    const ping = pingParts(i.options.getString('ping'));
    await ch.send({
      content: ping.text || undefined,
      allowedMentions: ping.allowedMentions,
      embeds: [
        banner,
        new EmbedBuilder().setColor(THEMES.news.embed).setTitle(`📢 ${title}`)
          .setDescription(i.options.getString('message').replace(/\\n/g, '\n')).setFooter(footer(i.guildId, 'news')),
      ],
      files: [file],
    });
    return i.reply({ content: 'Announcement posted ✅', flags: EPH });
  },
};
