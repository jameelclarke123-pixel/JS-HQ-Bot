// Starting XI posts: built from the players who ticked "Available", managers assign positions,
// players confirm attendance.
const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder,
  StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const db = require('../db');
const {
  THEMES, FORMATIONS, SUB_SLOTS, SLOT_POS, VERSION,
} = require('../config');
const {
  clubName, teamName, isManager, activeSeason, EPH,
} = require('../utils');
const { renderLineup } = require('../lineupImage');
const potn = require('./potn');

const ICON = { confirmed: '✅', declined: '❌', late: '🕒', pending: '⚪' };

function slotMap(id) {
  const m = new Map();
  for (const r of db.prepare('SELECT slot,user_id FROM lineup_slots WHERE lineup_id=?').all(id)) m.set(r.slot, r.user_id);
  return m;
}

function attendanceMap(id) {
  const m = new Map();
  for (const r of db.prepare('SELECT user_id,status,late_time FROM attendance WHERE lineup_id=?').all(id)) m.set(r.user_id, r);
  return m;
}

// ---------- players who ticked on the linked availability post ----------
function positionsOf(guildId, userId) {
  const p = db.prepare('SELECT main_pos,backup_pos FROM players WHERE guild_id=? AND user_id=?').get(guildId, userId);
  if (!p || !p.main_pos) return { main: null, backups: [], text: '' };
  const backups = p.backup_pos ? p.backup_pos.split(',') : [];
  return { main: p.main_pos, backups, text: [p.main_pos, ...backups].filter((v, i, a) => a.indexOf(v) === i).join('/') };
}

function fitScore(guildId, userId, slot) {
  if (slot.startsWith('SUB')) return 1;
  const want = SLOT_POS[slot] || [];
  const pos = positionsOf(guildId, userId);
  if (pos.main && pos.main === want[0]) return 4; // exact fit
  if (pos.main && want.includes(pos.main)) return 3;
  if (pos.backups.some((b) => want.includes(b))) return 2;
  return 0;
}

// everyone who ticked Available (then Unsure) and is not already placed in this lineup
function ticked(l) {
  if (!l.matchday_id) return [];
  const placed = new Set(slotMap(l.id).values());
  const rows = db.prepare("SELECT user_id,status FROM availability WHERE matchday_id=? AND status IN ('available','unsure')").all(l.matchday_id);
  return rows.filter((r) => !placed.has(r.user_id));
}

function candidatesFor(l, slot) {
  return ticked(l)
    .map((r) => ({ uid: r.user_id, status: r.status, fit: fitScore(l.guild_id, r.user_id, slot) }))
    .sort((a, b) => (b.status === 'available') - (a.status === 'available') || b.fit - a.fit);
}

// Plan an automatic XI: best-fitting available players first, unsure players only if needed
function planAutoFill(l) {
  const formation = FORMATIONS[l.formation];
  const filled = slotMap(l.id);
  const pool = ticked(l);
  const plan = [];
  const take = (slotCode, pred) => {
    const options = pool.filter(pred)
      .map((r) => ({ r, fit: fitScore(l.guild_id, r.user_id, slotCode) }))
      .sort((a, b) => (b.fit - a.fit));
    if (!options.length) return false;
    const best = options[0].r;
    pool.splice(pool.indexOf(best), 1);
    plan.push([slotCode, best.user_id]);
    return true;
  };
  const open = formation.map((s) => s.code).filter((c) => !filled.has(c));
  const left = [];
  // pass 1: players who actually fit the position
  for (const c of open) if (!take(c, (r) => r.status === 'available' && fitScore(l.guild_id, r.user_id, c) > 0)) left.push(c);
  // pass 2: any remaining available player, pass 3: unsure players
  const left2 = [];
  for (const c of left) if (!take(c, (r) => r.status === 'available')) left2.push(c);
  for (const c of left2) take(c, () => true);
  return plan;
}

// ---------- building the post ----------
async function buildLineup(guild, id) {
  const l = db.prepare('SELECT * FROM lineups WHERE id=?').get(id);
  const formation = FORMATIONS[l.formation];
  const slots = slotMap(id);
  const att = attendanceMap(id);
  const statusOf = (uid) => (att.get(uid) ? att.get(uid).status : 'pending');

  const ids = [...new Set([...slots.values()].filter(Boolean))];
  // Fetch each guild member by ID. Passing an array as { user: ids } is not
  // supported consistently by discord.js and can leave the rendered names blank.
  const members = new Map();
  for (const uid of ids) {
    let member = guild.members.cache.get(uid) || null;
    if (!member) {
      try { member = await guild.members.fetch(uid); } catch { /* member may have left the server */ }
    }
    if (member) members.set(uid, member);
  }

  const image = await renderLineup({
    teamName: teamName(guild),
    clubName: clubName(guild.id),
    formation: l.formation,
    subtitle: `${l.title}  ·  ${l.kickoff}`,
    slots: formation.map((s) => {
      const uid = slots.get(s.code);
      const m = uid ? members.get(uid) : null;
      return {
        ...s,
        name: m ? (m.displayName || m.user.username) : uid ? 'Member unavailable' : null,
        avatarUrl: m ? m.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }) : null,
        status: uid ? statusOf(uid) : null,
      };
    }),
  });

  const line = (code) => {
    const uid = slots.get(code);
    if (!uid) return `— **${code}** · Unassigned`;
    const a = att.get(uid);
    const late = a && a.status === 'late' && a.late_time ? ` (arriving ${a.late_time})` : '';
    return `${ICON[statusOf(uid)]} **${code}** — <@${uid}>${late}`;
  };

  const starters = formation.filter((s) => slots.has(s.code)).length;
  const reserves = SUB_SLOTS.filter((c) => slots.has(c));
  const assigned = ids;
  const n = (s) => assigned.filter((u) => statusOf(u) === s).length;
  const confirmed = n('confirmed');

  const description = [
    `**${l.title}**`,
    `Be on for **${l.kickoff}**`,
    `Manager: <@${l.manager_id}>`,
    '',
    `**Attendance** · ${confirmed}/${assigned.length} confirmed · ${n('pending')} awaiting response`,
    '',
    `**${l.formation}  ·  ${starters}/${formation.length} selected**`,
    ...formation.map((s) => line(s.code)),
    ...(reserves.length ? ['', `**Available reserves (${reserves.length})**`, ...reserves.map(line)] : []),
    '',
    '**Attendance**',
    `✅ ${confirmed} confirmed · ❌ ${n('declined')} declined`,
    `🕒 ${n('late')} running late · ⚪ ${n('pending')} awaiting response`,
  ].join('\n');

  const embed = new EmbedBuilder()
    .setColor(THEMES.lineup.embed)
    .setTitle(`⚽ ${teamName(guild)} · Starting XI`)
    .setDescription(description.slice(0, 4000))
    .setImage('attachment://lineup.jpg')
    .setFooter({ text: `LINEUP #${id} · v${VERSION} / Tell the team if you can play · One save per match` });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lineup:att:${id}`).setLabel('Tell the team if you can play').setEmoji('📣').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`lineup:mgr:${id}`).setLabel('Manager options').setEmoji('⚙️').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], files: [new AttachmentBuilder(image, { name: 'lineup.jpg' })], components: [row] };
}

async function refreshLineup(client, id) {
  const l = db.prepare('SELECT * FROM lineups WHERE id=?').get(id);
  if (!l || !l.message_id) return;
  const channel = await client.channels.fetch(l.channel_id);
  const msg = await channel.messages.fetch(l.message_id);
  const payload = await buildLineup(channel.guild, id);
  await msg.edit({ ...payload, attachments: [] });
}

// Slash command: /lineup
async function create(i) {
  await i.deferReply({ flags: EPH });
  const season = activeSeason(i.guildId);
  // use the latest availability post from this channel (or, failing that, from the server)
  const md = db.prepare('SELECT * FROM matchdays WHERE guild_id=? AND channel_id=? ORDER BY id DESC LIMIT 1').get(i.guildId, i.channelId)
    || db.prepare('SELECT * FROM matchdays WHERE guild_id=? ORDER BY id DESC LIMIT 1').get(i.guildId);
  const info = db.prepare(
    'INSERT INTO lineups (guild_id,channel_id,title,kickoff,formation,manager_id,season_id,created_at,matchday_id) VALUES (?,?,?,?,?,?,?,?,?)',
  ).run(i.guildId, i.channelId, i.options.getString('title'), i.options.getString('time'),
    i.options.getString('formation'), i.user.id, season ? season.id : null, Date.now(), md ? md.id : null);
  const id = Number(info.lastInsertRowid);
  const msg = await i.channel.send(await buildLineup(i.guild, id));
  db.prepare('UPDATE lineups SET message_id=? WHERE id=?').run(msg.id, id);
  const avail = md ? ticked({ id, matchday_id: md.id }).filter((r) => r.status === 'available').length : 0;
  await i.editReply(
    md
      ? `Lineup posted ✅ Linked to **${md.title}** (${avail} ticked Available). Press **Manager options → Auto-fill** to build the XI from them.`
      : 'Lineup posted ✅ No availability post found, so use **Manager options** to assign any member.',
  );
}

function managerOnly(i) {
  return i.reply({ content: 'Only managers can use this.', flags: EPH });
}

async function nameMap(guild, ids) {
  // Fetch each member by ID; a bulk fetch can fail or time out and leave every name blank.
  const out = new Map();
  for (const uid of ids) {
    let m = guild.members.cache.get(uid) || null;
    if (!m) { try { m = await guild.members.fetch(uid); } catch { /* left the server */ } }
    if (m) out.set(uid, m);
  }
  return out;
}

// Assign one player to a slot, refresh the post and ping them
async function assign(i, l, slot, uid) {
  db.prepare('DELETE FROM lineup_slots WHERE lineup_id=? AND user_id=?').run(l.id, uid); // one slot per player
  db.prepare(
    'INSERT INTO lineup_slots (lineup_id,slot,user_id) VALUES (?,?,?) ON CONFLICT(lineup_id,slot) DO UPDATE SET user_id=excluded.user_id',
  ).run(l.id, slot, uid);
  db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(l.id, uid); // must confirm again
  await i.update({ content: `Assigned <@${uid}> to **${slot}** ✅`, components: [] });
  await refreshLineup(i.client, l.id).catch(console.error);
  const isSub = slot.startsWith('SUB');
  const jump = `https://discord.com/channels/${l.guild_id}/${l.channel_id}/${l.message_id}`;
  await i.channel.send({
    content: `<@${uid}> — you have been ${isSub ? 'named as a reserve' : `selected at **${slot}**`} for **${l.title}**. Please confirm your attendance on the lineup post.`,
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Open post').setStyle(ButtonStyle.Link).setURL(jump))],
    allowedMentions: { users: [uid] },
  }).catch(console.error);
}


// ---------- "Set whole lineup": every position in one list ----------
const panelBase = new Map(); // lineupId -> Map(uid -> slot) when the panel was opened (to know who to ping)
const refreshTimers = new Map();

// refresh the lineup post a few seconds after the last change (so many quick changes = one image)
function scheduleRefresh(client, id) {
  clearTimeout(refreshTimers.get(id));
  refreshTimers.set(id, setTimeout(() => {
    refreshTimers.delete(id);
    refreshLineup(client, id).catch(console.error);
  }, 4000));
}

function slotsByUser(id) {
  const m = new Map();
  for (const [slot, uid] of slotMap(id)) m.set(uid, slot);
  return m;
}

// put a player in a slot (moving them if they were elsewhere); returns nothing
function placePlayer(id, slot, uid) {
  const now = slotMap(id);
  const prev = now.get(slot);
  const wasIn = [...now.values()].includes(uid);
  db.prepare('DELETE FROM lineup_slots WHERE lineup_id=? AND user_id=?').run(id, uid);
  db.prepare('INSERT INTO lineup_slots (lineup_id,slot,user_id) VALUES (?,?,?) ON CONFLICT(lineup_id,slot) DO UPDATE SET user_id=excluded.user_id').run(id, slot, uid);
  if (!wasIn) db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, uid); // new to the XI: must confirm
  if (prev && prev !== uid) db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, prev);
}

function clearSlot(id, slot) {
  const uid = slotMap(id).get(slot);
  db.prepare('DELETE FROM lineup_slots WHERE lineup_id=? AND slot=?').run(id, slot);
  if (uid) db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, uid);
}

// 5 rows per message is Discord's limit, so the list is split over a few messages
async function buildPanel(guild, l) {
  const formation = FORMATIONS[l.formation].map((s) => s.code);
  const slotsNow = slotMap(l.id);
  const byUser = slotsByUser(l.id);
  const pool = l.matchday_id
    ? db.prepare("SELECT user_id,status FROM availability WHERE matchday_id=? AND status IN ('available','unsure')").all(l.matchday_id)
    : [];
  const ids = [...new Set([...pool.map((r) => r.user_id), ...slotsNow.values()])];
  const members = ids.length ? await nameMap(guild, ids) : new Map();
  const nameOf = (uid) => (members.get(uid) || {}).displayName || 'Unknown player';
  const status = new Map(pool.map((r) => [r.user_id, r.status]));

  const label = (code, uid) => {
    const pos = positionsOf(l.guild_id, uid).text;
    const at = byUser.get(uid);
    return `${code} · ${nameOf(uid)}${pos ? ` — ${pos}` : ''}${at && at !== code ? ` · now ${at}` : ''}`.slice(0, 100);
  };

  const starterRows = formation.map((code) => {
    const current = slotsNow.get(code);
    const cands = pool.map((r) => ({ uid: r.user_id, fit: fitScore(l.guild_id, r.user_id, code), avail: r.status === 'available' }))
      .filter((c) => c.uid !== current)
      .sort((a, b) => b.fit - a.fit || (b.avail - a.avail) || nameOf(a.uid).localeCompare(nameOf(b.uid)))
      .slice(0, current ? 22 : 23);
    const options = [{ label: `${code} · — empty —`, value: 'none' }];
    if (current) options.push({ label: label(code, current), value: current, default: true, ...(status.get(current) ? { emoji: { name: status.get(current) === 'available' ? '✅' : '❓' } } : {}) });
    for (const c of cands) options.push({ label: label(code, c.uid), value: c.uid, emoji: { name: c.avail ? '✅' : '❓' } });
    return new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`lineup:pset:${l.id}:${code}`).setPlaceholder(`${code} · choose a player`).addOptions(options),
    );
  });

  // reserves: one multi-select (up to 5)
  const subsNow = SUB_SLOTS.map((c) => slotsNow.get(c)).filter(Boolean);
  const startersNow = new Set(formation.map((c) => slotsNow.get(c)).filter(Boolean));
  const subCands = [...new Set([...subsNow, ...pool.map((r) => r.user_id)])].filter((u) => !startersNow.has(u)).slice(0, 25);
  const rows = [...starterRows];
  if (subCands.length) {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`lineup:psubs:${l.id}`).setPlaceholder('SUBS · choose up to 5 reserves')
        .setMinValues(0).setMaxValues(Math.min(5, subCands.length))
        .addOptions(subCands.map((u) => ({
          label: label('SUB', u), value: u, default: subsNow.includes(u), ...(status.get(u) ? { emoji: { name: status.get(u) === 'available' ? '✅' : '❓' } } : {}),
        }))),
    ));
  }
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lineup:pdone:${l.id}`).setLabel('Done · update the post and notify players').setEmoji('✅').setStyle(ButtonStyle.Success),
  ));

  const rowNames = [...formation, ...(subCands.length ? ['SUBS'] : []), 'Done'];
  const chunks = [];
  for (let k = 0; k < rows.length; k += 5) {
    const list = rowNames.slice(k, k + 5).filter((n) => n !== 'Done').join(' · ');
    const last = k + 5 >= rows.length;
    chunks.push({
      content: k === 0
        ? `**Set the lineup** · ${l.title} (${l.formation})\nPick a player for each position, top to bottom: ${list}.\n✅ ticked Available · ❓ unsure · changes save instantly and the post updates a few seconds later. Moving someone who is already placed leaves their old position empty.`
        : `Positions: ${list}${last ? '\nPress **Done** when you finish.' : ''}`,
      components: rows.slice(k, k + 5),
    });
  }
  return { chunks, formation };
}

function anyMemberRow(id, slot) {
  return [
    new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder().setCustomId(`lineup:muser:${id}:${slot}`).setPlaceholder(`Any member for ${slot}`),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`lineup:mclear:${id}:${slot}`).setLabel(`Clear ${slot}`).setStyle(ButtonStyle.Danger),
    ),
  ];
}

// Buttons / selects / modals: lineup:<action>:<id>[:<extra>]
async function handle(i, parts) {
  const [action, id, extra] = parts;
  const l = db.prepare('SELECT * FROM lineups WHERE id=?').get(id);
  if (!l) return i.reply({ content: 'This lineup no longer exists.', flags: EPH });

  switch (action) {
    // ----- players -----
    case 'att': {
      if (![...slotMap(id).values()].includes(i.user.id)) {
        return i.reply({ content: 'You are not in this lineup. Watch for the next one!', flags: EPH });
      }
      return i.reply({
        content: 'Can you play?',
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`lineup:setatt:${id}:confirmed`).setLabel('I can play').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`lineup:setatt:${id}:declined`).setLabel("Can't play").setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`lineup:setatt:${id}:late`).setLabel('Running late').setStyle(ButtonStyle.Secondary),
        )],
        flags: EPH,
      });
    }

    case 'setatt': {
      if (extra === 'late') {
        return i.showModal(
          new ModalBuilder().setCustomId(`lineup:late:${id}`).setTitle('Running late').addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('time').setLabel('What time will you arrive?')
                .setPlaceholder('e.g. 20:15 UK').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(30),
            ),
          ),
        );
      }
      db.prepare(
        'INSERT INTO attendance (lineup_id,user_id,status,late_time) VALUES (?,?,?,NULL) ON CONFLICT(lineup_id,user_id) DO UPDATE SET status=excluded.status, late_time=NULL',
      ).run(id, i.user.id, extra);
      await i.update({ content: extra === 'confirmed' ? 'Confirmed ✅ See you there!' : 'Marked as unable to play ❌', components: [] });
      refreshLineup(i.client, id).catch(console.error);
      return undefined;
    }

    case 'late': {
      const time = i.fields.getTextInputValue('time');
      db.prepare(
        'INSERT INTO attendance (lineup_id,user_id,status,late_time) VALUES (?,?,?,?) ON CONFLICT(lineup_id,user_id) DO UPDATE SET status=excluded.status, late_time=excluded.late_time',
      ).run(id, i.user.id, 'late', time);
      await i.reply({ content: `Saved: arriving **${time}** 🕒`, flags: EPH });
      refreshLineup(i.client, id).catch(console.error);
      return undefined;
    }

    // ----- managers -----
    case 'mgr': {
      if (!isManager(i.member)) return managerOnly(i);
      const slots = slotMap(id);
      const names = await nameMap(i.guild, [...new Set(slots.values())]);
      const codes = [...FORMATIONS[l.formation].map((s) => s.code), ...SUB_SLOTS];
      const md = l.matchday_id ? db.prepare('SELECT title FROM matchdays WHERE id=?').get(l.matchday_id) : null;
      const availableCount = ticked(l).filter((r) => r.status === 'available').length;
      return i.reply({
        content: md
          ? `**Manager options** · players come from the availability post **${md.title}** (${availableCount} ticked Available, not yet placed)`
          : '**Manager options** · no availability post linked, so you can pick any member',
        components: [
          new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId(`lineup:mslot:${id}`).setPlaceholder('Pick a position to assign or change')
              .addOptions(codes.map((c) => ({
                label: `${c} — ${slots.get(c) ? (names.get(slots.get(c)) || {}).displayName || 'assigned' : 'empty'}`.slice(0, 100),
                value: c,
              }))),
          ),
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`lineup:panel:${id}`).setLabel('Set whole lineup (list)').setEmoji('📋').setStyle(ButtonStyle.Primary).setDisabled(!md),
            new ButtonBuilder().setCustomId(`lineup:auto:${id}`).setLabel('Auto-fill from ticked players').setEmoji('✨').setStyle(ButtonStyle.Secondary).setDisabled(!md),
            new ButtonBuilder().setCustomId(`lineup:potn:${id}`).setLabel('Player of the Night poll (24h)').setEmoji('🏆').setStyle(ButtonStyle.Success),
          ),
          new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId(`lineup:mform:${id}`).setPlaceholder(`Change formation (now ${l.formation})`)
              .addOptions(Object.keys(FORMATIONS).map((f) => ({ label: f, value: f, description: f === l.formation ? 'Current formation' : 'Keeps your players where possible' }))),
          ),
        ],
        flags: EPH,
      });
    }

    case 'auto': {
      if (!isManager(i.member)) return managerOnly(i);
      const plan = planAutoFill(l);
      if (!plan.length) return i.update({ content: 'Nobody is left to place. Ask players to tick **Available** on the availability post.', components: [] });
      for (const [slot, uid] of plan) {
        db.prepare('DELETE FROM lineup_slots WHERE lineup_id=? AND user_id=?').run(id, uid);
        db.prepare('INSERT INTO lineup_slots (lineup_id,slot,user_id) VALUES (?,?,?) ON CONFLICT(lineup_id,slot) DO UPDATE SET user_id=excluded.user_id').run(id, slot, uid);
        db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, uid);
      }
      await i.update({ content: `Placed ${plan.length} players from the people who ticked Available ✅ Change anyone with **Manager options**.`, components: [] });
      await refreshLineup(i.client, id).catch(console.error);
      const jump = `https://discord.com/channels/${l.guild_id}/${l.channel_id}/${l.message_id}`;
      await i.channel.send({
        content: `**${l.title}** — you have been selected:\n${plan.map(([s, u]) => `<@${u}> at **${s}**`).join('\n')}\nPlease confirm your attendance on the lineup post.`,
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Open post').setStyle(ButtonStyle.Link).setURL(jump))],
        allowedMentions: { users: plan.map(([, u]) => u) },
      }).catch(console.error);
      return undefined;
    }

    // ----- one-screen lineup list -----
    case 'panel': {
      if (!isManager(i.member)) return managerOnly(i);
      const noOne = !l.matchday_id || !db.prepare("SELECT 1 x FROM availability WHERE matchday_id=? AND status IN ('available','unsure') LIMIT 1").get(l.matchday_id);
      if (noOne && !slotMap(id).size) {
        return i.reply({ content: 'Nobody has ticked Available yet (or no availability post is linked). Post `/matchday` in this channel first, or use the position picker in Manager options.', flags: EPH });
      }
      panelBase.set(id, slotsByUser(id));
      await i.deferReply({ flags: EPH });
      const { chunks } = await buildPanel(i.guild, l);
      await i.editReply(chunks[0]);
      for (const c of chunks.slice(1)) await i.followUp({ ...c, flags: EPH });
      return undefined;
    }

    case 'pset': { // lineup:pset:<id>:<slot>  (one position changed)
      if (!isManager(i.member)) return managerOnly(i);
      const uid = i.values[0];
      if (uid === 'none') clearSlot(id, extra); else placePlayer(id, extra, uid);
      const { chunks, formation } = await buildPanel(i.guild, l);
      await i.update(chunks[Math.floor(formation.indexOf(extra) / 5)]);
      scheduleRefresh(i.client, id);
      return undefined;
    }

    case 'psubs': { // lineup:psubs:<id>  (reserves)
      if (!isManager(i.member)) return managerOnly(i);
      const before = SUB_SLOTS.map((c) => slotMap(id).get(c)).filter(Boolean);
      const after = i.values.slice(0, SUB_SLOTS.length);
      for (const u of before.filter((x) => !after.includes(x))) db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, u);
      for (const u of after.filter((x) => !before.includes(x))) {
        db.prepare("DELETE FROM lineup_slots WHERE lineup_id=? AND user_id=? AND slot NOT LIKE 'SUB%'").run(id, u);
        db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, u);
      }
      db.prepare("DELETE FROM lineup_slots WHERE lineup_id=? AND slot LIKE 'SUB%'").run(id);
      after.forEach((u, k) => db.prepare('INSERT INTO lineup_slots (lineup_id,slot,user_id) VALUES (?,?,?)').run(id, SUB_SLOTS[k], u));
      const { chunks } = await buildPanel(i.guild, l);
      await i.update(chunks[chunks.length - 1]);
      scheduleRefresh(i.client, id);
      return undefined;
    }

    case 'pdone': { // lineup:pdone:<id>
      if (!isManager(i.member)) return managerOnly(i);
      await i.deferUpdate();
      clearTimeout(refreshTimers.get(id));
      refreshTimers.delete(id);
      await refreshLineup(i.client, id).catch(console.error);
      const before = panelBase.get(id) || new Map();
      const now = slotsByUser(id);
      const changed = [...now].filter(([uid, slot]) => before.get(uid) !== slot);
      panelBase.set(id, now);
      if (changed.length) {
        const jump = `https://discord.com/channels/${l.guild_id}/${l.channel_id}/${l.message_id}`;
        await i.channel.send({
          content: `**${l.title}** — lineup update:\n${changed.map(([u, s]) => `<@${u}> ${s.startsWith('SUB') ? 'as a reserve' : `at **${s}**`}`).join('\n')}\nPlease confirm your attendance on the lineup post.`,
          components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Open post').setStyle(ButtonStyle.Link).setURL(jump))],
          allowedMentions: { users: changed.map(([u]) => u) },
        }).catch(console.error);
      }
      return i.editReply({ content: `Lineup updated ✅ ${changed.length ? `${changed.length} player${changed.length === 1 ? '' : 's'} notified.` : 'No new players to notify.'}`, components: [] });
    }

    case 'mform': { // lineup:mform:<id>  (change the formation after the post is up)
      if (!isManager(i.member)) return managerOnly(i);
      const next = i.values[0];
      if (!FORMATIONS[next] || next === l.formation) return i.update({ content: `Formation is already **${l.formation}**.`, components: [] });
      const newCodes = FORMATIONS[next].map((s) => s.code);
      const before = slotsByUser(id);
      const old = [...slotMap(id)];
      const taken = new Set();
      const homeless = [];
      db.prepare('DELETE FROM lineup_slots WHERE lineup_id=?').run(id);
      const put = db.prepare('INSERT INTO lineup_slots (lineup_id,slot,user_id) VALUES (?,?,?)');
      // players whose position exists in the new formation (and all reserves) stay exactly where they are
      for (const [slot, uid] of old) {
        if (slot.startsWith('SUB') || newCodes.includes(slot)) { put.run(id, slot, uid); taken.add(slot); } else homeless.push(uid);
      }
      // the rest go to their best-fitting empty position; if none fits they become a reserve
      const dropped = [];
      for (const uid of homeless) {
        const open = newCodes.filter((c) => !taken.has(c)).map((c) => ({ c, fit: fitScore(l.guild_id, uid, c) })).sort((a, b) => b.fit - a.fit);
        let slot = open.length && open[0].fit > 0 ? open[0].c : SUB_SLOTS.find((c) => !taken.has(c)) || (open[0] && open[0].c);
        if (!slot) { dropped.push(uid); db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, uid); continue; }
        put.run(id, slot, uid); taken.add(slot);
      }
      db.prepare('UPDATE lineups SET formation=? WHERE id=?').run(next, id);
      const now = slotsByUser(id);
      const changed = [...now].filter(([uid, slot]) => before.get(uid) !== slot);
      await i.update({ content: `Formation changed to **${next}** ✅${dropped.length ? ` (${dropped.length} player(s) had no free spot, so assign them again.)` : ''}`, components: [] });
      await refreshLineup(i.client, id).catch(console.error);
      const jump = `https://discord.com/channels/${l.guild_id}/${l.channel_id}/${l.message_id}`;
      await i.channel.send({
        content: `**${l.title}** — formation changed to **${next}**${changed.length ? `:\n${changed.map(([u, sl]) => `<@${u}> ${sl.startsWith('SUB') ? 'is now a reserve' : `now at **${sl}**`}`).join('\n')}` : '.'}\nCheck the lineup post and confirm your attendance if it has changed.`,
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Open post').setStyle(ButtonStyle.Link).setURL(jump))],
        allowedMentions: { users: changed.map(([u]) => u) },
      }).catch(console.error);
      return;
    }

    case 'mslot': {
      if (!isManager(i.member)) return managerOnly(i);
      const slot = i.values[0];
      const cands = candidatesFor(l, slot).slice(0, 24);
      if (!cands.length) {
        return i.update({
          content: `Nobody who ticked is left for **${slot}**. Pick any member instead:`,
          components: anyMemberRow(id, slot),
        });
      }
      const names = await nameMap(i.guild, cands.map((c) => c.uid));
      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`lineup:mpick:${id}:${slot}`).setPlaceholder(`Players who ticked, for ${slot}`)
          .addOptions(cands.map((c) => {
            const pos = positionsOf(l.guild_id, c.uid).text;
            const parts2 = [c.status === 'available' ? 'Available' : 'Unsure', pos || 'no positions saved'];
            if (c.fit >= 2 && !slot.startsWith('SUB')) parts2.push(`fits ${slot}`);
            return {
              label: ((names.get(c.uid) || {}).displayName || 'Player').slice(0, 100),
              description: parts2.join(' · ').slice(0, 100),
              value: c.uid,
              emoji: c.status === 'available' ? '✅' : '❓',
            };
          })),
      );
      return i.update({
        content: `Choose a player for **${slot}** (people who ticked on the availability post, best fit first):`,
        components: [row, new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`lineup:many:${id}:${slot}`).setLabel('Pick any member instead').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`lineup:mclear:${id}:${slot}`).setLabel(`Clear ${slot}`).setStyle(ButtonStyle.Danger),
        )],
      });
    }

    case 'mpick': {
      if (!isManager(i.member)) return managerOnly(i);
      return assign(i, l, extra, i.values[0]);
    }

    case 'many':
      if (!isManager(i.member)) return managerOnly(i);
      return i.update({ content: `Choose any member for **${extra}**:`, components: anyMemberRow(id, extra) });

    case 'muser': {
      if (!isManager(i.member)) return managerOnly(i);
      const uid = i.values[0];
      const user = i.users.get(uid);
      if (user && user.bot) return i.update({ content: 'Bots cannot be selected.', components: [] });
      return assign(i, l, extra, uid);
    }

    case 'mclear': {
      if (!isManager(i.member)) return managerOnly(i);
      const uid = (db.prepare('SELECT user_id FROM lineup_slots WHERE lineup_id=? AND slot=?').get(id, extra) || {}).user_id;
      db.prepare('DELETE FROM lineup_slots WHERE lineup_id=? AND slot=?').run(id, extra);
      if (uid) db.prepare('DELETE FROM attendance WHERE lineup_id=? AND user_id=?').run(id, uid);
      await i.update({ content: `Cleared **${extra}** ✅`, components: [] });
      refreshLineup(i.client, id).catch(console.error);
      return undefined;
    }

    case 'potn':
      if (!isManager(i.member)) return managerOnly(i);
      return potn.start(i, l, 24);

    default:
      return undefined;
  }
}

module.exports = {
  buildLineup, refreshLineup, create, handle, planAutoFill, candidatesFor,
};
