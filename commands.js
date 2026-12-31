import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import {
  supabase,
  getGuildSettings,
  saveGuildSettings,
  getRolePerms,
  setRolePerm,
  removeRolePerm,
  getImmuneSet,
  addImmune,
  removeImmune,
} from './db.js';
import { getMemberLevel, isOwnerOrTrusted, canPunish } from './perms.js';
import { logCase, sendLog } from './logger.js';

function parseDuration(str) {
  if (!str) return null;
  const m = String(str).match(/^(\d+)(s|m|h|d)$/i);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60000 : unit === 'h' ? 3600000 : 86400000;
  return val * mult;
}

export async function quarantineMember(guild, target, moderatorId, reason = 'Quarantined for review') {
  const settings = await getGuildSettings(guild.id);
  const qRoleId = settings.quarantine_role_id;
  if (!qRoleId) throw new Error('Quarantine role not configured. Run `setup` or `quarantine role @role`.');

  const removableRoles = target.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed && r.editable)
    .map((r) => r.id);

  if (supabase) {
    await supabase.from('quarantine_snapshots').upsert({
      guild_id: guild.id,
      user_id: target.id,
      role_ids: removableRoles,
      reason,
      moderator_id: moderatorId,
    });
  }

  await target.roles.set([qRoleId], reason);
  const caseId = await logCase(guild.id, target.id, moderatorId, 'QUARANTINE', reason);
  await sendLog(guild, 'mod', 'Member Quarantined', `**${target.user.tag}** (<@${target.id}>)`, [
    { name: 'Case', value: `#${caseId ?? 'N/A'}`, inline: true },
    { name: 'Moderator', value: `<@${moderatorId}>`, inline: true },
    { name: 'Reason', value: reason },
  ]);
  return caseId;
}

export async function releaseMember(guild, target, moderatorId) {
  let roleIds = [];
  if (supabase) {
    const { data } = await supabase
      .from('quarantine_snapshots')
      .select('role_ids')
      .eq('guild_id', guild.id)
      .eq('user_id', target.id)
      .maybeSingle();
    roleIds = data?.role_ids ?? [];
    await supabase.from('quarantine_snapshots').delete().eq('guild_id', guild.id).eq('user_id', target.id);
  }

  await target.roles.set(roleIds, 'Released from quarantine');
  const caseId = await logCase(guild.id, target.id, moderatorId, 'RELEASE', 'Roles restored');
  await sendLog(guild, 'mod', 'Member Released', `**${target.user.tag}** (<@${target.id}>)`, [
    { name: 'Case', value: `#${caseId ?? 'N/A'}`, inline: true },
    { name: 'Moderator', value: `<@${moderatorId}>`, inline: true },
  ], 0x10b981);
  return caseId;
}

const REGISTRY = [
  // ---- LEVEL 0: GENERAL ----
  {
    name: 'help',
    level: 0,
    usage: 'help',
    desc: 'Show all commands grouped by permission level',
    async run({ message, settings }) {
      const p = settings.prefix;
      const embed = new EmbedBuilder()
        .setColor(0xe11d48)
        .setTitle('.gg Society — Security Commands')
        .setDescription(`Current prefix: \`${p}\` • You can also @mention the bot to view it.`)
        .addFields(
          { name: 'Level 0 — Member', value: `\`${p}help\`, \`${p}prefix view\`, \`${p}appeal add <reason>\`` },
          { name: 'Level 1 — Trial Mod', value: `\`${p}warn add @user <reason>\`, \`${p}warnings @user\`, \`${p}timeout @user <time> [reason]\`, \`${p}note add @user <text>\`, \`${p}note list @user\`, \`${p}case view <id>\`` },
          { name: 'Level 2 — Mod', value: `\`${p}kick @user [reason]\`, \`${p}purge count <num>\`, \`${p}quarantine add @user [reason]\`, \`${p}release @user\`, \`${p}quarantine list\`, \`${p}untimeout @user\`, \`${p}modhistory @user\`, \`${p}appeal view\`` },
          { name: 'Level 3 — Admin / Security', value: `\`${p}ban @user [reason]\`, \`${p}unban <id>\`, \`${p}softban @user\`, \`${p}lockdown\`, \`${p}unlock\`, \`${p}antiraid on|off|limit|mode|status\`, \`${p}antialt age|action|check|allow\`, \`${p}joinlock on|off\`, \`${p}webhook list|delete\`, \`${p}filter automod\`, \`${p}snapshot roles|channels\`, \`${p}appeal decide <id> <accept|deny>\`` },
          { name: 'Level 4 — Owner / Trusted', value: `\`${p}setup\`, \`${p}prefix set <sym>\`, \`${p}perms give|take|list|view\`, \`${p}immunize add|remove|list\`, \`${p}antinuke on|off|punishment|limit|status\`, \`${p}panic on|off\`, \`${p}logs set|type\`, \`${p}health\`, \`${p}config\`` }
        );
      return message.reply({ embeds: [embed] });
    },
  },
  {
    name: 'prefix',
    level: 0,
    usage: 'prefix <view|set> [symbol]',
    desc: 'View or change the server prefix',
    async run({ message, args, settings, level }) {
      const sub = (args[0] || 'view').toLowerCase();
      if (sub === 'view') {
        return message.reply(`Current prefix: \`${settings.prefix}\``);
      }
      if (sub === 'set') {
        if (level < 4) return message.reply('Level 4 (Owner/Trusted) required to change prefix.');
        const sym = args[1];
        if (!sym || sym.length > 5) return message.reply('Provide a prefix between 1 and 5 characters.');
        await saveGuildSettings(message.guild.id, { prefix: sym });
        return message.reply(`Prefix updated to \`${sym}\`.`);
      }
      return message.reply(`Usage: \`${settings.prefix}prefix view\` or \`${settings.prefix}prefix set <symbol>\``);
    },
  },
  {
    name: 'appeal',
    level: 0,
    usage: 'appeal <add|view|decide>',
    desc: 'Submit or manage ban/quarantine appeals',
    async run({ message, args, level }) {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'add') {
        const reason = args.slice(1).join(' ');
        if (!reason) return message.reply('Provide a reason for your appeal.');
        if (!supabase) return message.reply('Database not connected.');
        const { data } = await supabase
          .from('appeals')
          .insert({ guild_id: message.guild.id, user_id: message.author.id, reason })
          .select('id')
          .single();
        return message.reply(`Appeal **#${data?.id}** submitted for staff review.`);
      }
      if (sub === 'view') {
        if (level < 2) return message.reply('Level 2 (Mod) required.');
        const { data } = await supabase
          .from('appeals')
          .select('*')
          .eq('guild_id', message.guild.id)
          .eq('status', 'open')
          .limit(10);
        if (!data?.length) return message.reply('No open appeals.');
        const lines = data.map((a) => `**#${a.id}** <@${a.user_id}> — ${a.reason}`).join('\n');
        return message.reply(lines);
      }
      if (sub === 'decide') {
        if (level < 3) return message.reply('Level 3 (Admin) required.');
        const id = Number(args[1]);
        const decision = (args[2] || '').toLowerCase();
        if (!id || !['accept', 'deny'].includes(decision)) {
          return message.reply('Usage: `appeal decide <id> <accept|deny>`');
        }
        await supabase
          .from('appeals')
          .update({ status: decision === 'accept' ? 'accepted' : 'denied', decided_by: message.author.id })
          .eq('guild_id', message.guild.id)
          .eq('id', id);
        return message.reply(`Appeal **#${id}** marked as **${decision}ed**.`);
      }
      return message.reply('Usage: `appeal add <reason>`, `appeal view`, `appeal decide <id> <accept|deny>`');
    },
  },

  // ---- LEVEL 1: TRIAL MOD ----
  {
    name: 'warn',
    level: 1,
    usage: 'warn <add|remove> ...',
    desc: 'Add or remove a logged warning',
    async run({ message, args }) {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'add') {
        const target = message.mentions.members.first();
        if (!target) return message.reply('Mention a member.');
        if (!canPunish(message.member, target)) return message.reply('Cannot warn a member with equal or higher role.');
        const reason = args.slice(2).join(' ') || 'No reason provided';
        const caseId = await logCase(message.guild.id, target.id, message.author.id, 'WARN', reason);
        await sendLog(message.guild, 'mod', 'Warning Issued', `<@${target.id}>`, [
          { name: 'Case', value: `#${caseId ?? 'N/A'}`, inline: true },
          { name: 'Moderator', value: `<@${message.author.id}>`, inline: true },
          { name: 'Reason', value: reason },
        ], 0xf59e0b);
        return message.reply(`Warned **${target.user.tag}** (Case #${caseId ?? 'N/A'}): ${reason}`);
      }
      if (sub === 'remove') {
        const id = Number(args[1]);
        if (!id || !supabase) return message.reply('Usage: `warn remove <case_id>`');
        await supabase.from('mod_cases').delete().eq('guild_id', message.guild.id).eq('id', id).eq('action', 'WARN');
        return message.reply(`Removed warning case **#${id}**.`);
      }
      return message.reply('Usage: `warn add @user <reason>` or `warn remove <case_id>`');
    },
  },
  {
    name: 'warnings',
    level: 1,
    usage: 'warnings @user',
    desc: 'List warnings for a member',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target || !supabase) return message.reply('Mention a member.');
      const { data } = await supabase
        .from('mod_cases')
        .select('id, reason, moderator_id, created_at')
        .eq('guild_id', message.guild.id)
        .eq('target_id', target.id)
        .eq('action', 'WARN')
        .order('id', { ascending: false })
        .limit(10);
      if (!data?.length) return message.reply(`${target.user.tag} has no warnings.`);
      return message.reply(data.map((w) => `**#${w.id}** — ${w.reason} (by <@${w.moderator_id}>)`).join('\n'));
    },
  },
  {
    name: 'timeout',
    level: 1,
    usage: 'timeout @user <time> [reason]',
    desc: 'Timeout a member (e.g., 10m, 2h, 1d)',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      const ms = parseDuration(args[1]);
      if (!target || !ms) return message.reply('Usage: `timeout @user <10m|2h|1d> [reason]`');
      if (!canPunish(message.member, target)) return message.reply('Role hierarchy blocks this action.');
      const reason = args.slice(2).join(' ') || 'Timed out';
      await target.timeout(ms, reason);
      const caseId = await logCase(message.guild.id, target.id, message.author.id, 'TIMEOUT', `${args[1]} — ${reason}`);
      return message.reply(`Timed out **${target.user.tag}** for \`${args[1]}\` (Case #${caseId ?? 'N/A'}).`);
    },
  },
  {
    name: 'note',
    level: 1,
    usage: 'note <add|list> @user [text]',
    desc: 'Private staff notes on a member',
    async run({ message, args }) {
      const sub = (args[0] || '').toLowerCase();
      const target = message.mentions.members.first();
      if (!target || !supabase) return message.reply('Usage: `note <add|list> @user [text]`');
      if (sub === 'add') {
        const note = args.slice(2).join(' ');
        if (!note) return message.reply('Provide note text.');
        await supabase.from('staff_notes').insert({
          guild_id: message.guild.id,
          target_id: target.id,
          moderator_id: message.author.id,
          note,
        });
        return message.reply(`Added staff note for **${target.user.tag}**.`);
      }
      if (sub === 'list') {
        const { data } = await supabase
          .from('staff_notes')
          .select('id, note, moderator_id')
          .eq('guild_id', message.guild.id)
          .eq('target_id', target.id)
          .order('id', { ascending: false })
          .limit(10);
        if (!data?.length) return message.reply('No staff notes found.');
        return message.reply(data.map((n) => `**#${n.id}** ${n.note} (by <@${n.moderator_id}>)`).join('\n'));
      }
    },
  },
  {
    name: 'case',
    level: 1,
    usage: 'case view <id>',
    desc: 'Inspect a moderation case',
    async run({ message, args }) {
      if ((args[0] || '').toLowerCase() !== 'view') return message.reply('Usage: `case view <id>`');
      const id = Number(args[1]);
      if (!id || !supabase) return message.reply('Provide a valid case ID.');
      const { data } = await supabase
        .from('mod_cases')
        .select('*')
        .eq('guild_id', message.guild.id)
        .eq('id', id)
        .maybeSingle();
      if (!data) return message.reply(`Case #${id} not found.`);
      const embed = new EmbedBuilder()
        .setColor(0xe11d48)
        .setTitle(`Case #${data.id} — ${data.action}`)
        .addFields(
          { name: 'Target', value: `<@${data.target_id}> (${data.target_id})`, inline: true },
          { name: 'Moderator', value: `<@${data.moderator_id}>`, inline: true },
          { name: 'Reason', value: data.reason }
        )
        .setTimestamp(new Date(data.created_at));
      return message.reply({ embeds: [embed] });
    },
  },

  // ---- LEVEL 2: MOD ----
  {
    name: 'untimeout',
    level: 2,
    usage: 'untimeout @user',
    desc: 'Remove an active timeout early',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mention a member.');
      await target.timeout(null, `Untimeout by ${message.author.tag}`);
      return message.reply(`Removed timeout from **${target.user.tag}**.`);
    },
  },
  {
    name: 'kick',
    level: 2,
    usage: 'kick @user [reason]',
    desc: 'Kick a member',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mention a member.');
      if (!canPunish(message.member, target)) return message.reply('Role hierarchy blocks this action.');
      const reason = args.slice(1).join(' ') || 'Kicked';
      await target.kick(reason);
      const caseId = await logCase(message.guild.id, target.id, message.author.id, 'KICK', reason);
      return message.reply(`Kicked **${target.user.tag}** (Case #${caseId ?? 'N/A'}).`);
    },
  },
  {
    name: 'purge',
    level: 2,
    usage: 'purge count <1-100>',
    desc: 'Delete recent messages in the channel',
    async run({ message, args }) {
      const num = Number(args[0] === 'count' ? args[1] : args[0]);
      if (!num || num < 1 || num > 100) return message.reply('Provide a number between 1 and 100.');
      const deleted = await message.channel.bulkDelete(num, true);
      const reply = await message.channel.send(`Deleted **${deleted.size}** messages.`);
      setTimeout(() => reply.delete().catch(() => {}), 3000);
    },
  },
  {
    name: 'quarantine',
    level: 2,
    usage: 'quarantine <add|list|role> ...',
    desc: 'Isolate a member with role snapshot/restore',
    async run({ message, args, level }) {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'role') {
        if (level < 4) return message.reply('Level 4 required to set quarantine role.');
        const role = message.mentions.roles.first();
        if (!role) return message.reply('Mention a role.');
        await saveGuildSettings(message.guild.id, { quarantine_role_id: role.id });
        return message.reply(`Quarantine role set to ${role}.`);
      }
      if (sub === 'list') {
        if (!supabase) return message.reply('Database not connected.');
        const { data } = await supabase
          .from('quarantine_snapshots')
          .select('user_id, reason')
          .eq('guild_id', message.guild.id);
        if (!data?.length) return message.reply('No members currently quarantined.');
        return message.reply(data.map((q) => `<@${q.user_id}> — ${q.reason || 'No reason'}`).join('\n'));
      }
      const target = message.mentions.members.first();
      if (!target) return message.reply('Usage: `quarantine add @user [reason]` | `quarantine list` | `quarantine role @role`');
      if (!canPunish(message.member, target)) return message.reply('Role hierarchy blocks this action.');
      const reason = (sub === 'add' ? args.slice(2) : args.slice(1)).join(' ') || 'Quarantined for review';
      const caseId = await quarantineMember(message.guild, target, message.author.id, reason);
      return message.reply(`Quarantined **${target.user.tag}** (Case #${caseId ?? 'N/A'}).`);
    },
  },
  {
    name: 'release',
    level: 2,
    usage: 'release @user',
    desc: 'Release a member from quarantine and restore roles',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mention a member to release.');
      await releaseMember(message.guild, target, message.author.id);
      return message.reply(`Released **${target.user.tag}** and restored saved roles.`);
    },
  },
  {
    name: 'modhistory',
    level: 2,
    usage: 'modhistory @user',
    desc: 'View recent moderation cases for a user',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target || !supabase) return message.reply('Mention a member.');
      const { data } = await supabase
        .from('mod_cases')
        .select('id, action, reason')
        .eq('guild_id', message.guild.id)
        .eq('target_id', target.id)
        .order('id', { ascending: false })
        .limit(10);
      if (!data?.length) return message.reply('No history found.');
      return message.reply(data.map((c) => `**#${c.id}** \`${c.action}\` — ${c.reason}`).join('\n'));
    },
  },

  // ---- LEVEL 3: ADMIN / SECURITY ----
  {
    name: 'ban',
    level: 3,
    usage: 'ban @user [reason]',
    desc: 'Ban a member',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mention a member.');
      if (!canPunish(message.member, target)) return message.reply('Role hierarchy blocks this action.');
      const reason = args.slice(1).join(' ') || 'Banned';
      await target.ban({ reason });
      const caseId = await logCase(message.guild.id, target.id, message.author.id, 'BAN', reason);
      return message.reply(`Banned **${target.user.tag}** (Case #${caseId ?? 'N/A'}).`);
    },
  },
  {
    name: 'softban',
    level: 3,
    usage: 'softban @user [reason]',
    desc: 'Ban and immediately unban to purge recent messages',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mention a member.');
      if (!canPunish(message.member, target)) return message.reply('Role hierarchy blocks this action.');
      const reason = args.slice(1).join(' ') || 'Softbanned';
      await target.ban({ deleteMessageSeconds: 86400 * 7, reason });
      await message.guild.members.unban(target.id, 'Softban unban');
      const caseId = await logCase(message.guild.id, target.id, message.author.id, 'SOFTBAN', reason);
      return message.reply(`Softbanned **${target.user.tag}** (Case #${caseId ?? 'N/A'}).`);
    },
  },
  {
    name: 'unban',
    level: 3,
    usage: 'unban <user_id> [reason]',
    desc: 'Unban a user by ID',
    async run({ message, args }) {
      const userId = args[0];
      if (!userId) return message.reply('Provide a user ID.');
      const reason = args.slice(1).join(' ') || 'Unbanned';
      await message.guild.members.unban(userId, reason);
      await logCase(message.guild.id, userId, message.author.id, 'UNBAN', reason);
      return message.reply(`Unbanned \`${userId}\`.`);
    },
  },
  {
    name: 'lockdown',
    level: 3,
    usage: 'lockdown',
    desc: 'Snapshot channel send states and lock every text channel',
    async run({ message }) {
      const everyone = message.guild.roles.everyone;
      let count = 0;
      for (const ch of message.guild.channels.cache.values()) {
        if (!ch.isTextBased() || !ch.permissionOverwrites) continue;
        const ov = ch.permissionOverwrites.cache.get(everyone.id);
        if (supabase) {
          await supabase.from('lockdown_snapshots').upsert({
            guild_id: message.guild.id,
            channel_id: ch.id,
            send_messages_allow: ov ? ov.allow.has(PermissionFlagsBits.SendMessages) : false,
            send_messages_deny: ov ? ov.deny.has(PermissionFlagsBits.SendMessages) : false,
          });
        }
        await ch.permissionOverwrites.edit(everyone, { SendMessages: false }).catch(() => {});
        count++;
      }
      await sendLog(message.guild, 'raid', 'Server Lockdown', `Locked **${count}** channels by <@${message.author.id}>.`);
      return message.reply(`Locked **${count}** channels. Use \`unlock\` to restore previous states.`);
    },
  },
  {
    name: 'unlock',
    level: 3,
    usage: 'unlock',
    desc: 'Restore channel send states from lockdown snapshot',
    async run({ message }) {
      const everyone = message.guild.roles.everyone;
      let count = 0;
      if (supabase) {
        const { data } = await supabase
          .from('lockdown_snapshots')
          .select('*')
          .eq('guild_id', message.guild.id);
        for (const row of data || []) {
          const ch = message.guild.channels.cache.get(row.channel_id);
          if (!ch) continue;
          const val = row.send_messages_deny ? false : row.send_messages_allow ? true : null;
          await ch.permissionOverwrites.edit(everyone, { SendMessages: val }).catch(() => {});
          count++;
        }
        await supabase.from('lockdown_snapshots').delete().eq('guild_id', message.guild.id);
      }
      await sendLog(message.guild, 'raid', 'Server Unlocked', `Restored **${count}** channels by <@${message.author.id}>.`, [], 0x10b981);
      return message.reply(`Restored **${count}** channels.`);
    },
  },
  {
    name: 'antiraid',
    level: 3,
    usage: 'antiraid <on|off|limit|mode|status>',
    desc: 'Configure raid protection thresholds and response',
    async run({ message, args, settings, level }) {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'status') {
        return message.reply(
          `Anti-Raid: **${settings.antiraid_enabled ? 'ON' : 'OFF'}** | Limit: **${settings.antiraid_joins} joins / ${settings.antiraid_seconds}s** | Mode: **${settings.antiraid_mode}**`
        );
      }
      if (sub === 'on') {
        await saveGuildSettings(message.guild.id, { antiraid_enabled: true });
        return message.reply('Anti-raid protection enabled.');
      }
      if (sub === 'off') {
        if (level < 4 && !isOwnerOrTrusted(message.member, settings)) {
          return message.reply('Only the Owner/Trusted users can turn anti-raid off.');
        }
        await saveGuildSettings(message.guild.id, { antiraid_enabled: false });
        return message.reply('Anti-raid protection disabled.');
      }
      if (sub === 'limit') {
        const joins = Number(args[1]);
        const seconds = Number(args[2]);
        if (!joins || !seconds) return message.reply('Usage: `antiraid limit <joins> <seconds>`');
        await saveGuildSettings(message.guild.id, { antiraid_joins: joins, antiraid_seconds: seconds });
        return message.reply(`Raid limit set to **${joins} joins / ${seconds}s**.`);
      }
      if (sub === 'mode') {
        const mode = (args[1] || '').toLowerCase();
        if (!['kick', 'quarantine'].includes(mode)) return message.reply('Usage: `antiraid mode <kick|quarantine>`');
        await saveGuildSettings(message.guild.id, { antiraid_mode: mode });
        return message.reply(`Raid mode set to **${mode}**.`);
      }
    },
  },
  {
    name: 'antialt',
    level: 3,
    usage: 'antialt <age|action|check|allow>',
    desc: 'Account age protection and inspection',
    async run({ message, args, settings }) {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'age') {
        const days = Number(args[1]);
        if (isNaN(days) || days < 0) return message.reply('Usage: `antialt age <days>`');
        await saveGuildSettings(message.guild.id, { antialt_days: days });
        return message.reply(`Minimum account age set to **${days} days**.`);
      }
      if (sub === 'action') {
        const action = (args[1] || '').toLowerCase();
        if (!['quarantine', 'kick', 'flag'].includes(action)) return message.reply('Usage: `antialt action <quarantine|kick|flag>`');
        await saveGuildSettings(message.guild.id, { antialt_action: action });
        return message.reply(`Anti-alt action set to **${action}**.`);
      }
      if (sub === 'check') {
        const target = message.mentions.members.first();
        if (!target) return message.reply('Mention a member.');
        const ageDays = Math.floor((Date.now() - target.user.createdTimestamp) / 86400000);
        return message.reply(`**${target.user.tag}** account age: **${ageDays} days** (threshold: ${settings.antialt_days} days).`);
      }
      if (sub === 'allow') {
        const target = message.mentions.members.first();
        if (!target || !supabase) return message.reply('Mention a member.');
        await supabase.from('alt_allowlist').upsert({
          guild_id: message.guild.id,
          user_id: target.id,
          added_by: message.author.id,
        });
        return message.reply(`Allowlisted **${target.user.tag}** from anti-alt checks.`);
      }
    },
  },
  {
    name: 'joinlock',
    level: 3,
    usage: 'joinlock <on|off>',
    desc: 'Pause or resume server invites using Discord Incident Actions (up to 24h)',
    async run({ message, args }) {
      const sub = (args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(sub)) return message.reply('Usage: `joinlock on` or `joinlock off`');
      const invitesDisabledUntil = sub === 'on' ? new Date(Date.now() + 24 * 3600000) : null;
      await message.guild.setIncidentActions({ invitesDisabledUntil });
      return message.reply(sub === 'on' ? 'Joins paused for up to **24 hours** via Discord invite pause.' : 'Joins resumed.');
    },
  },
  {
    name: 'webhook',
    level: 3,
    usage: 'webhook <list|delete> [id]',
    desc: 'Inspect or remove server webhooks',
    async run({ message, args }) {
      const sub = (args[0] || 'list').toLowerCase();
      const hooks = await message.guild.fetchWebhooks();
      if (sub === 'list') {
        if (!hooks.size) return message.reply('No webhooks in this server.');
        const lines = [...hooks.values()].slice(0, 15).map((h) => `\`${h.id}\` **${h.name}** in <#${h.channelId}>`);
        return message.reply(lines.join('\n'));
      }
      if (sub === 'delete') {
        const hook = hooks.get(args[1]);
        if (!hook) return message.reply('Webhook ID not found.');
        await hook.delete(`Deleted by ${message.author.tag}`);
        return message.reply(`Deleted webhook **${hook.name}**.`);
      }
    },
  },
  {
    name: 'snapshot',
    level: 3,
    usage: 'snapshot <roles|channels>',
    desc: 'Save a backup snapshot of roles or channels to Supabase',
    async run({ message, args }) {
      if (!supabase) return message.reply('Database not connected.');
      const type = (args[0] || 'roles').toLowerCase();
      if (type === 'roles') {
        const data = message.guild.roles.cache.map((r) => ({
          id: r.id,
          name: r.name,
          color: r.color,
          position: r.position,
          permissions: r.permissions.bitfield.toString(),
        }));
        await supabase.from('role_snapshots').insert({
          guild_id: message.guild.id,
          data,
          created_by: message.author.id,
        });
        return message.reply(`Saved snapshot of **${data.length}** roles.`);
      }
      return message.reply('Usage: `snapshot roles`');
    },
  },

  // ---- LEVEL 4: OWNER / TRUSTED ----
  {
    name: 'setup',
    level: 4,
    usage: 'setup',
    desc: 'Check required bot permissions and show quick-start checklist',
    async run({ message, settings }) {
      const me = message.guild.members.me;
      const checks = [
        ['Manage Roles', me.permissions.has(PermissionFlagsBits.ManageRoles)],
        ['Manage Channels', me.permissions.has(PermissionFlagsBits.ManageChannels)],
        ['Manage Webhooks', me.permissions.has(PermissionFlagsBits.ManageWebhooks)],
        ['Manage Server', me.permissions.has(PermissionFlagsBits.ManageGuild)],
        ['View Audit Log', me.permissions.has(PermissionFlagsBits.ViewAuditLog)],
        ['Ban Members', me.permissions.has(PermissionFlagsBits.BanMembers)],
        ['Kick Members', me.permissions.has(PermissionFlagsBits.KickMembers)],
        ['Moderate Members', me.permissions.has(PermissionFlagsBits.ModerateMembers)],
        ['Manage Messages', me.permissions.has(PermissionFlagsBits.ManageMessages)],
      ];
      const status = checks.map(([name, ok]) => `${ok ? '✅' : '❌'} ${name}`).join('\n');
      const embed = new EmbedBuilder()
        .setColor(0xe11d48)
        .setTitle('Society Setup Check')
        .setDescription(status)
        .addFields(
          { name: 'Prefix', value: `\`${settings.prefix}\``, inline: true },
          { name: 'Quarantine Role', value: settings.quarantine_role_id ? `<@&${settings.quarantine_role_id}>` : 'Not set (`quarantine role @role`)', inline: true },
          { name: 'Log Channel', value: settings.log_channel_id ? `<#${settings.log_channel_id}>` : 'Not set (`logs set #channel`)', inline: true }
        );
      return message.reply({ embeds: [embed] });
    },
  },
  {
    name: 'perms',
    level: 4,
    usage: 'perms <give|take|list|view>',
    desc: 'Manage role permission tiers (0–4)',
    async run({ message, args }) {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'give') {
        const role = message.mentions.roles.first();
        const lvl = Number(args[2]);
        if (!role || isNaN(lvl) || lvl < 0 || lvl > 4) return message.reply('Usage: `perms give @role <0-4>`');
        await setRolePerm(message.guild.id, role.id, lvl);
        return message.reply(`Set ${role} to **Level ${lvl}**.`);
      }
      if (sub === 'take') {
        const role = message.mentions.roles.first();
        if (!role) return message.reply('Usage: `perms take @role`');
        await removeRolePerm(message.guild.id, role.id);
        return message.reply(`Removed permission level from ${role}.`);
      }
      if (sub === 'view') {
        const target = message.mentions.members.first() || message.member;
        const lvl = await getMemberLevel(target);
        return message.reply(`**${target.user.tag}** effective level: **${lvl}**`);
      }
      const map = await getRolePerms(message.guild.id);
      if (!map.size) return message.reply('No role permission levels configured yet.');
      const lines = [...map.entries()].map(([id, lvl]) => `<@&${id}> — Level **${lvl}**`);
      return message.reply(lines.join('\n'));
    },
  },
  {
    name: 'immunize',
    level: 4,
    usage: 'immunize <add|remove|list> [@user]',
    desc: 'Whitelist trusted users from auto-actions',
    async run({ message, args }) {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const set = await getImmuneSet(message.guild.id);
        if (!set.size) return message.reply('No immunized users.');
        return message.reply([...set].map((id) => `<@${id}>`).join(', '));
      }
      const target = message.mentions.members.first();
      if (!target) return message.reply('Usage: `immunize add|remove @user`');
      if (sub === 'add') {
        await addImmune(message.guild.id, target.id, message.author.id);
        return message.reply(`Immunized **${target.user.tag}**.`);
      }
      if (sub === 'remove') {
        await removeImmune(message.guild.id, target.id);
        return message.reply(`Removed immunity from **${target.user.tag}**.`);
      }
    },
  },
  {
    name: 'antinuke',
    level: 4,
    usage: 'antinuke <on|off|punishment|limit|status>',
    desc: 'Configure anti-nuke module (Owner/Trusted only for off)',
    async run({ message, args, settings }) {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'status') {
        return message.reply(
          `Anti-Nuke: **${settings.antinuke_enabled ? 'ON' : 'OFF'}** | Punishment: **${settings.antinuke_punishment}** | Limits: \`${JSON.stringify(settings.antinuke_limits)}\``
        );
      }
      if (sub === 'on') {
        await saveGuildSettings(message.guild.id, { antinuke_enabled: true });
        return message.reply('Anti-nuke enabled.');
      }
      if (sub === 'off') {
        if (!isOwnerOrTrusted(message.member, settings)) {
          return message.reply('Only the Server Owner or Trusted users can disable anti-nuke.');
        }
        await saveGuildSettings(message.guild.id, { antinuke_enabled: false });
        return message.reply('Anti-nuke disabled.');
      }
      if (sub === 'punishment') {
        const p = (args[1] || '').toLowerCase();
        if (!['quarantine', 'ban'].includes(p)) return message.reply('Usage: `antinuke punishment <quarantine|ban>`');
        await saveGuildSettings(message.guild.id, { antinuke_punishment: p });
        return message.reply(`Anti-nuke punishment set to **${p}**.`);
      }
      if (sub === 'limit') {
        const key = args[1];
        const num = Number(args[2]);
        if (!key || !num) return message.reply('Usage: `antinuke limit <ban|kick|channel_delete|role_delete|webhook> <num>`');
        const limits = { ...settings.antinuke_limits, [key]: num };
        await saveGuildSettings(message.guild.id, { antinuke_limits: limits });
        return message.reply(`Anti-nuke limit for \`${key}\` set to **${num}**.`);
      }
    },
  },
  {
    name: 'panic',
    level: 4,
    usage: 'panic <on|off>',
    desc: 'Emergency mode: lockdown + anti-raid + invite pause',
    async run({ message, args, settings }) {
      const sub = (args[0] || '').toLowerCase();
      if (!isOwnerOrTrusted(message.member, settings)) {
        return message.reply('Only the Server Owner or Trusted users can toggle panic mode.');
      }
      if (sub === 'on') {
        await saveGuildSettings(message.guild.id, { antiraid_enabled: true, antinuke_enabled: true });
        await message.guild.setIncidentActions({ invitesDisabledUntil: new Date(Date.now() + 24 * 3600000) }).catch(() => {});
        await sendLog(message.guild, 'antinuke', '🚨 PANIC MODE ENGAGED', `Triggered by <@${message.author.id}>.`);
        return message.reply('🚨 **PANIC MODE ON**: Anti-raid + Anti-nuke enabled, invites paused for 24h.');
      }
      if (sub === 'off') {
        await message.guild.setIncidentActions({ invitesDisabledUntil: null }).catch(() => {});
        await sendLog(message.guild, 'antinuke', 'Panic Mode Disabled', `Cleared by <@${message.author.id}>.`, [], 0x10b981);
        return message.reply('Panic mode cleared. Invites resumed.');
      }
      return message.reply('Usage: `panic on` or `panic off`');
    },
  },
  {
    name: 'logs',
    level: 4,
    usage: 'logs <set|type> ...',
    desc: 'Configure default or category-specific log channels',
    async run({ message, args, settings }) {
      const sub = (args[0] || '').toLowerCase();
      const ch = message.mentions.channels.first();
      if (!ch) return message.reply('Usage: `logs set #channel` or `logs type <mod|raid|antinuke|joins> #channel`');
      if (sub === 'set') {
        await saveGuildSettings(message.guild.id, { log_channel_id: ch.id });
        return message.reply(`Default log channel set to ${ch}.`);
      }
      if (sub === 'type') {
        const cat = (args[1] || '').toLowerCase();
        if (!['mod', 'raid', 'antinuke', 'joins'].includes(cat)) return message.reply('Categories: `mod`, `raid`, `antinuke`, `joins`');
        await saveGuildSettings(message.guild.id, { log_channels: { ...settings.log_channels, [cat]: ch.id } });
        return message.reply(`Logs for \`${cat}\` routed to ${ch}.`);
      }
    },
  },
  {
    name: 'health',
    level: 4,
    usage: 'health',
    desc: 'Show bot ping, memory usage, and DB status',
    async run({ message, client }) {
      const memMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
      return message.reply(
        `Ping: **${client.ws.ping}ms** | RAM: **${memMb} MB** | Supabase: **${supabase ? 'Connected' : 'Memory-only'}**`
      );
    },
  },
  {
    name: 'config',
    level: 4,
    usage: 'config',
    desc: 'View active server security configuration',
    async run({ message, settings }) {
      const embed = new EmbedBuilder()
        .setColor(0xe11d48)
        .setTitle('Society Config')
        .addFields(
          { name: 'Prefix', value: `\`${settings.prefix}\``, inline: true },
          { name: 'Anti-Nuke', value: settings.antinuke_enabled ? `ON (${settings.antinuke_punishment})` : 'OFF', inline: true },
          { name: 'Anti-Raid', value: settings.antiraid_enabled ? `ON (${settings.antiraid_joins}/${settings.antiraid_seconds}s)` : 'OFF', inline: true },
          { name: 'Anti-Alt', value: `${settings.antialt_days}d (${settings.antialt_action})`, inline: true },
          { name: 'Quarantine Role', value: settings.quarantine_role_id ? `<@&${settings.quarantine_role_id}>` : 'Unset', inline: true },
          { name: 'Default Logs', value: settings.log_channel_id ? `<#${settings.log_channel_id}>` : 'Unset', inline: true }
        );
      return message.reply({ embeds: [embed] });
    },
  },
];

export const commands = new Map(REGISTRY.map((c) => [c.name, c]));
