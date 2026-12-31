import { AuditLogEvent, Collection, MessageFlags } from 'discord.js';
import { getGuildSettings, getImmuneSet, hitWindow, supabase } from './db.js';
import { getMemberLevel } from './perms.js';
import { commands, quarantineMember } from './commands.js';
import { sendLog } from './logger.js';

const EPHEMERAL_COMMANDS = new Set(['health', 'perms']);

function isPrivateReply(commandName, payload) {
  if (EPHEMERAL_COMMANDS.has(commandName)) return true;
  const text = typeof payload === 'string' ? payload : payload?.content;
  if (typeof text !== 'string') return false;
  return (
    text.startsWith('Error:') ||
    text.startsWith('Usage:') ||
    text.startsWith('Missing permission level') ||
    text === 'Command not found.'
  );
}

async function handleAntiNukeEvent(guild, auditType, key) {
  const settings = await getGuildSettings(guild.id);
  if (!settings.antinuke_enabled) return;

  const limit = settings.antinuke_limits?.[key] ?? 2;
  const logs = await guild.fetchAuditLogs({ type: auditType, limit: 1 }).catch(() => null);
  const entry = logs?.entries?.first();
  if (!entry || !entry.executor) return;

  const execId = entry.executor.id;
  if (execId === guild.ownerId || execId === guild.client.user.id) return;

  const immune = await getImmuneSet(guild.id);
  if (immune.has(execId)) return;

  const hits = hitWindow(guild.id, `nuke:${key}:${execId}`, 60_000);
  if (hits < limit) return;

  const member = await guild.members.fetch(execId).catch(() => null);
  if (!member) return;

  if (settings.antinuke_punishment === 'ban') {
    await member.ban({ reason: `Anti-Nuke: exceeded ${key} limit (${hits}/${limit})` }).catch(() => {});
  } else {
    await quarantineMember(guild, member, guild.client.user.id, `Anti-Nuke: exceeded ${key} limit`).catch(() => {});
  }

  await sendLog(guild, 'antinuke', 'Anti-Nuke Triggered', `Executor: <@${execId}>`, [
    { name: 'Event', value: key, inline: true },
    { name: 'Hits (60s)', value: `${hits}/${limit}`, inline: true },
    { name: 'Action', value: settings.antinuke_punishment, inline: true },
  ]);
}

export function registerEvents(client) {
  client.once('clientReady', () => {
    console.log(`[READY] Logged in as ${client.user.tag}`);
  });

  // Prefix command parser
  client.on('messageCreate', async (message) => {
    if (!message.guild || message.author.bot) return;

    const settings = await getGuildSettings(message.guild.id);
    const prefix = settings.prefix || ',';

    const trimmed = message.content.trim();
    if (trimmed === `<@${client.user.id}>` || trimmed === `<@!${client.user.id}>`) {
      return message.reply(`My prefix here is \`${prefix}\`. Type \`${prefix}help\` to see all commands.`);
    }

    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/\s+/);
    const cmdName = (args.shift() || '').toLowerCase();
    const cmd = commands.get(cmdName);
    if (!cmd) return;

    const level = await getMemberLevel(message.member);
    if (level < cmd.level) {
      return message.reply(`Missing permission level. Required: **Level ${cmd.level}**, yours: **Level ${level}**.`);
    }

    try {
      await cmd.run({ client, message, args, settings, level });
    } catch (err) {
      console.error(`[CMD ERROR] ${cmdName}:`, err);
      await message.reply(`Error: ${err.message || 'Command failed.'}`).catch(() => {});
    }
  });

  // Slash command parser
  client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand() || !interaction.guild) return;

    const isDefaultEphemeral = EPHEMERAL_COMMANDS.has(interaction.commandName);
    await interaction.deferReply(isDefaultEphemeral ? { flags: MessageFlags.Ephemeral } : undefined);

    const cmd = commands.get(interaction.commandName);
    if (!cmd) {
      const data = { content: 'Command not found.' };
      return isDefaultEphemeral
        ? interaction.editReply(data)
        : interaction.followUp({ ...data, flags: MessageFlags.Ephemeral });
    }

    try {
      const settings = await getGuildSettings(interaction.guild.id);
      const level = await getMemberLevel(interaction.member);

      if (level < cmd.level) {
        const data = {
          content: `Missing permission level. Required: **Level ${cmd.level}**, yours: **Level ${level}**.`,
        };
        return isDefaultEphemeral
          ? interaction.editReply(data)
          : interaction.followUp({ ...data, flags: MessageFlags.Ephemeral });
      }

      const user = interaction.options.getUser('user');
      const member = interaction.options.getMember('user');
      const role = interaction.options.getRole('role');
      const channel = interaction.options.getChannel('channel');

      const rawArgs = [
        interaction.options.getString('action'),
        interaction.options.getString('mode'),
        interaction.options.getString('state'),
        interaction.options.getString('type'),
        interaction.options.getString('symbol'),
        interaction.options.getString('duration'),
        interaction.options.getString('user_id'),
        interaction.options.getString('id'),
        interaction.options.getString('key'),
        interaction.options.getString('punishment'),
        interaction.options.getString('decision'),
        interaction.options.getString('category'),
        interaction.options.getInteger('count'),
        interaction.options.getInteger('amount'),
        interaction.options.getInteger('days'),
        interaction.options.getInteger('joins'),
        interaction.options.getInteger('seconds'),
        interaction.options.getInteger('level'),
        interaction.options.getInteger('limit'),
        interaction.options.getInteger('case_id'),
        interaction.options.getString('text'),
        interaction.options.getString('reason'),
      ];

      const args = rawArgs
        .filter((v) => v !== null && v !== undefined)
        .flatMap((v) => String(v).trim().split(/\s+/));

      const message = {
        guild: interaction.guild,
        guildId: interaction.guildId,
        channel: interaction.channel,
        channelId: interaction.channelId,
        author: interaction.user,
        member: interaction.member,
        content: `/${interaction.commandName} ${args.join(' ')}`.trim(),
        mentions: {
          users: new Collection(user ? [[user.id, user]] : []),
          members: new Collection(member ? [[member.id, member]] : []),
          roles: new Collection(role ? [[role.id, role]] : []),
          channels: new Collection(channel ? [[channel.id, channel]] : []),
        },
        reply: async (payload) => {
          const data = typeof payload === 'string' ? { content: payload } : { ...payload };
          const wantPrivate = isPrivateReply(interaction.commandName, data);

          if (wantPrivate && !isDefaultEphemeral) {
            return interaction.followUp({
              ...data,
              flags: ((data.flags ?? 0) | MessageFlags.Ephemeral),
            });
          }

          if (interaction.deferred && !interaction.replied) {
            return interaction.editReply(data);
          }
          return interaction.followUp(data);
        },
      };

      await cmd.run({ client, message, args, settings, level });
    } catch (err) {
      console.error(`[SLASH ERROR] ${interaction.commandName}:`, err);
      const data = { content: `Error: ${err.message || 'Command failed.'}` };
      if (isDefaultEphemeral && interaction.deferred && !interaction.replied) {
        await interaction.editReply(data).catch(() => {});
      } else {
        await interaction.followUp({ ...data, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });

  // Anti-Raid & Anti-Alt on join
  client.on('guildMemberAdd', async (member) => {
    const settings = await getGuildSettings(member.guild.id);

    // Anti-Alt
    if (settings.antialt_days > 0) {
      const ageDays = (Date.now() - member.user.createdTimestamp) / 86400000;
      if (ageDays < settings.antialt_days) {
        let allowlisted = false;
        if (supabase) {
          const { data } = await supabase
            .from('alt_allowlist')
            .select('user_id')
            .eq('guild_id', member.guild.id)
            .eq('user_id', member.id)
            .maybeSingle();
          allowlisted = Boolean(data);
        }
        if (!allowlisted) {
          if (settings.antialt_action === 'kick') {
            await member.kick('Anti-Alt: account too new').catch(() => {});
          } else if (settings.antialt_action === 'quarantine') {
            await quarantineMember(member.guild, member, client.user.id, 'Anti-Alt: account too new').catch(() => {});
          }
          await sendLog(member.guild, 'joins', 'Alt Account Flagged', `<@${member.id}> (${Math.floor(ageDays)}d old)`, [
            { name: 'Action', value: settings.antialt_action, inline: true },
          ], 0xf59e0b);
        }
      }
    }

    // Anti-Raid sliding window
    if (settings.antiraid_enabled) {
      const joins = hitWindow(member.guild.id, 'raid_joins', settings.antiraid_seconds * 1000);
      if (joins >= settings.antiraid_joins) {
        if (settings.antiraid_mode === 'kick') {
          await member.kick('Anti-Raid triggered').catch(() => {});
        } else {
          await quarantineMember(member.guild, member, client.user.id, 'Anti-Raid triggered').catch(() => {});
        }
        await sendLog(member.guild, 'raid', 'Anti-Raid Mitigated', `<@${member.id}>`, [
          { name: 'Join Rate', value: `${joins} in ${settings.antiraid_seconds}s`, inline: true },
          { name: 'Mode', value: settings.antiraid_mode, inline: true },
        ]);
      }
    }
  });

  // Anti-Nuke watchers
  client.on('channelDelete', (ch) => ch.guild && handleAntiNukeEvent(ch.guild, AuditLogEvent.ChannelDelete, 'channel_delete'));
  client.on('roleDelete', (role) => role.guild && handleAntiNukeEvent(role.guild, AuditLogEvent.RoleDelete, 'role_delete'));
  client.on('guildBanAdd', (ban) => handleAntiNukeEvent(ban.guild, AuditLogEvent.MemberBanAdd, 'ban'));
  client.on('webhooksUpdate', (ch) => ch.guild && handleAntiNukeEvent(ch.guild, AuditLogEvent.WebhookCreate, 'webhook'));
}
