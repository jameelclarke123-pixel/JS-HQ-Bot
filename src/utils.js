const {
  PermissionFlagsBits, ActionRowBuilder, StringSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const db = require('./db');
const { POSITIONS, VERSION } = require('./config');

const EPH = MessageFlags.Ephemeral;

function getSetting(guildId, key) {
  const r = db.prepare('SELECT value FROM settings WHERE guild_id=? AND key=?').get(guildId, key);
  return r ? r.value : null;
}

function setSetting(guildId, key, value) {
  db.prepare(
    'INSERT INTO settings (guild_id,key,value) VALUES (?,?,?) ON CONFLICT(guild_id,key) DO UPDATE SET value=excluded.value',
  ).run(guildId, key, value);
}

function clubName(guildId) {
  return getSetting(guildId, 'club_name') || 'JS HQ';
}

// The name shown on the lineup graphic (e.g. "CATALONIA LINEUP")
// Falls back to the server's own name when /setup team_name has not been used.
function teamName(guild) {
  return getSetting(guild.id, 'team_name') || guild.name || 'Catalonia';
}

function footer(guildId, section) {
  return { text: `${clubName(guildId)} · Player guide · ${section} · v${VERSION}` };
}

function isManager(member) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const role = getSetting(member.guild.id, 'management_role');
  return !!role && member.roles.cache.has(role);
}

function activeSeason(guildId) {
  return db.prepare('SELECT * FROM seasons WHERE guild_id=? AND active=1 ORDER BY id DESC').get(guildId);
}

function ensurePlayer(guildId, userId) {
  db.prepare('INSERT OR IGNORE INTO players (guild_id,user_id,joined_at) VALUES (?,?,?)').run(guildId, userId, Date.now());
}

function positionSelect(customId, {
  min = 1, max = 1, placeholder = 'Choose a position', only = null,
} = {}) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .setMinValues(min)
      .setMaxValues(max)
      .addOptions(POSITIONS.filter((p) => !only || only.includes(p.code)).map((p) => ({ label: p.label, value: p.code }))),
  );
}

// '@everyone' (default), '@here' or nothing. Returns the text to put at the start of a message
// and the allowedMentions that let it actually ping.
function pingParts(choice) {
  if (choice === 'none') return { text: '', allowedMentions: { parse: [] } };
  return { text: choice === 'here' ? '@here' : '@everyone', allowedMentions: { parse: ['everyone'] } };
}

async function nameOf(guild, id) {
  try { return (await guild.members.fetch(id)).displayName; } catch { return 'Unknown player'; }
}

module.exports = {
  EPH, getSetting, setSetting, clubName, teamName, footer, isManager, activeSeason, ensurePlayer, positionSelect, nameOf, pingParts,
};
