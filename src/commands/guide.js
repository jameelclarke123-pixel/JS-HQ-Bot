const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { bannerParts } = require('../banner');
const {
  isManager, clubName, footer, EPH,
} = require('../utils');

// [section, title, text, colour]
const PAGES = [
  ['start', '🚀 Getting started', 'Open **/profile** and save your main position. You can browse the channels your server roles allow straight away.\n\n1. Respond to match-night availability, even if you cannot play.\n2. Check the Starting XI and confirm, decline or tell the team you will arrive late.\n3. After the games, vote for Player of the Night if you are eligible.', 0x2ecc71],
  ['availability', '📅 Availability — tell us when you can play', 'Look in the relevant matchday channel and press **Available**, **Unavailable** or **Unsure**. The first time, choose every position you can play (up to 4) and then your main. Your positions show next to your name (for example `RM/CAM/ST`), and the **My positions** button lets you change them. Keep your response up to date if plans change. Your response helps the team plan the Starting XI but does not guarantee selection.', 0x1abc9c],
  ['lineups', '⚽ Starting XI — check your selection', 'If you are selected you will be pinged. Press **Tell the team if you can play** to confirm, decline, or say what time you will arrive. Check for changes before kick-off.', 0xd4162c],
  ['awards', '🏆 Player of the Night', 'If you took part in the match, choose your nominee in the poll before voting closes. Your vote is private. Results are posted after voting closes; **/profile** shows your award record.', 0x9b59b6],
  ['squad', '👥 My Profile & squad roles', 'Open **/profile → My positions** to choose every position you can play (up to 4) and your main, and see your club record. Trialist (TRL) and First Team (1st) show your squad status. First Team takes priority if you hold both.', 0xf1c40f],
  ['recruitment', '🎯 Trial applications', 'Use the **Apply for a trial** button, fill in the form and management will review it. You will get a DM, and **/profile** shows your application status.', 0x3498db],
  ['results', '📊 Results & stats', 'After each match the bot posts the result with scorers, ratings and man of the match. Link your EA name once with **/link**, then use **/stats** for your numbers, **/leaderboard** for the top players, and **/profile** to see your season stats.', 0x2ecc71],
  ['conversations', '💬 Speak to Management', 'Need to discuss playing time, positions or anything personal? Open **/profile → Speak to Management** to start a private conversation. Only invited people and moderators with thread access can read it.', 0xe67e22],
];

module.exports = {
  data: new SlashCommandBuilder().setName('guide').setDescription('Post the player guide in this channel (managers)'),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    await i.reply({ content: 'Posting the guide…', flags: EPH });
    const { file, embed: banner } = bannerParts('guide', {
      title: 'Player guide', subtitle: 'How everything works', club: clubName(i.guildId),
    });
    await i.channel.send({ embeds: [banner], files: [file] });
    for (const [section, title, text, color] of PAGES) {
      await i.channel.send({
        embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(text).setFooter(footer(i.guildId, section))],
      });
    }
    return undefined;
  },
};
