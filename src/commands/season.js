const { SlashCommandBuilder } = require('discord.js');
const db = require('../db');
const { isManager, activeSeason, EPH } = require('../utils');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('season')
    .setDescription('Manage seasons (managers)')
    .addSubcommand((s) => s.setName('start').setDescription('Start a new season (ends the current one)')
      .addStringOption((o) => o.setName('name').setDescription('e.g. Season 2').setRequired(true)))
    .addSubcommand((s) => s.setName('end').setDescription('End the current season')),
  async execute(i) {
    if (!isManager(i.member)) return i.reply({ content: 'Managers only.', flags: EPH });
    if (i.options.getSubcommand() === 'start') {
      db.prepare('UPDATE seasons SET active=0 WHERE guild_id=?').run(i.guildId);
      const name = i.options.getString('name');
      db.prepare('INSERT INTO seasons (guild_id,name,created_at) VALUES (?,?,?)').run(i.guildId, name, Date.now());
      return i.reply({ content: `Season **${name}** started. Previous seasons stay in player records ✅`, flags: EPH });
    }
    const s = activeSeason(i.guildId);
    if (!s) return i.reply({ content: 'There is no active season.', flags: EPH });
    db.prepare('UPDATE seasons SET active=0 WHERE id=?').run(s.id);
    return i.reply({ content: `Season **${s.name}** ended ✅`, flags: EPH });
  },
};
