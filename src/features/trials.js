// Trial applications: players apply with a form, management accepts or declines.
const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const db = require('../db');
const { COLORS, THEMES } = require('../config');
const { bannerParts } = require('../banner');
const {
  getSetting, clubName, footer, isManager, EPH,
} = require('../utils');

// Slash command: /trials  (posts the "Apply for a trial" panel)
async function postPanel(i) {
  const embed = new EmbedBuilder()
    .setColor(THEMES.trials.embed)
    .setTitle('🎯 How to apply')
    .setDescription(
      'Want to trial with us? Press the button, fill in the short form and management will review it.\n\n' +
      'You will get a DM with the decision, and you can also check **/profile** for your application status.',
    )
    .setFooter(footer(i.guildId, 'recruitment'));
  const { file, embed: banner } = bannerParts('trials', {
    title: 'Trial applications', subtitle: `Join ${clubName(i.guildId)}`, club: clubName(i.guildId),
  });
  await i.channel.send({
    embeds: [banner, embed],
    files: [file],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('apply:open').setLabel('Apply for a trial').setStyle(ButtonStyle.Success),
    )],
  });
  return i.reply({ content: 'Trial panel posted ✅', flags: EPH });
}

function field(id, label, style, placeholder, required = true) {
  return new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setPlaceholder(placeholder)
      .setRequired(required).setMaxLength(style === TextInputStyle.Paragraph ? 800 : 60),
  );
}

// Buttons / modals: apply:<action>[:<id>]
async function handle(i, [action, id]) {
  const g = i.guildId;

  if (action === 'open') {
    const pending = db.prepare("SELECT id FROM applications WHERE guild_id=? AND user_id=? AND status='pending'").get(g, i.user.id);
    if (pending) return i.reply({ content: 'You already have an application waiting for review.', flags: EPH });
    return i.showModal(
      new ModalBuilder().setCustomId('apply:submit').setTitle('Trial application').addComponents(
        field('gamertag', 'Gamertag / EA ID', TextInputStyle.Short, 'Your in-game name'),
        field('position', 'Main position', TextInputStyle.Short, 'e.g. CAM'),
        field('experience', 'Pro Clubs experience', TextInputStyle.Paragraph, 'Previous clubs, how long you have played...'),
        field('availability', 'Days / times you can play', TextInputStyle.Short, 'e.g. Mon-Thu after 19:00 UK'),
      ),
    );
  }

  if (action === 'submit') {
    const chId = getSetting(g, 'management_channel');
    if (!chId) return i.reply({ content: 'Trials are not set up yet. Ask a manager to run /setup.', flags: EPH });
    const ch = await i.guild.channels.fetch(chId);
    const v = (k) => i.fields.getTextInputValue(k);
    const info = db.prepare(
      'INSERT INTO applications (guild_id,user_id,gamertag,position,experience,availability,created_at) VALUES (?,?,?,?,?,?,?)',
    ).run(g, i.user.id, v('gamertag'), v('position'), v('experience'), v('availability'), Date.now());
    const appId = Number(info.lastInsertRowid);

    const embed = new EmbedBuilder()
      .setColor(THEMES.trials.embed)
      .setTitle(`New trial application #${appId}`)
      .setThumbnail(i.user.displayAvatarURL({ extension: 'png' }))
      .addFields(
        { name: 'Applicant', value: `<@${i.user.id}>`, inline: true },
        { name: 'Gamertag', value: v('gamertag'), inline: true },
        { name: 'Position', value: v('position'), inline: true },
        { name: 'Availability', value: v('availability') },
        { name: 'Experience', value: v('experience') },
      );
    await ch.send({
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`apply:accept:${appId}`).setLabel('Accept').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`apply:decline:${appId}`).setLabel('Decline').setStyle(ButtonStyle.Danger),
      )],
    });
    return i.reply({ content: 'Application sent ✅ Watch your DMs or use /profile to see the decision.', flags: EPH });
  }

  if (action === 'accept' || action === 'decline') {
    if (!isManager(i.member)) return i.reply({ content: 'Only managers can review applications.', flags: EPH });
    const app = db.prepare('SELECT * FROM applications WHERE id=?').get(id);
    if (!app || app.status !== 'pending') return i.reply({ content: 'This application was already handled.', flags: EPH });

    const accepted = action === 'accept';
    db.prepare('UPDATE applications SET status=? WHERE id=?').run(accepted ? 'accepted' : 'declined', id);

    if (accepted) {
      const role = getSetting(g, 'trialist_role');
      if (role) {
        const member = await i.guild.members.fetch(app.user_id).catch(() => null);
        if (member) await member.roles.add(role).catch(console.error);
      }
    }
    const user = await i.client.users.fetch(app.user_id).catch(() => null);
    if (user) {
      user.send(
        accepted
          ? `🎉 Your trial application for **${i.guild.name}** was accepted! Open /profile and save your main position, then watch the availability channels.`
          : `Thanks for applying to **${i.guild.name}**. Unfortunately we cannot offer you a trial right now.`,
      ).catch(() => {});
    }
    const embed = EmbedBuilder.from(i.message.embeds[0])
      .setColor(accepted ? COLORS.green : COLORS.red)
      .addFields({ name: 'Decision', value: `${accepted ? '✅ Accepted' : '❌ Declined'} by <@${i.user.id}>` });
    return i.update({ embeds: [embed], components: [] });
  }
  return undefined;
}

module.exports = { postPanel, handle };
