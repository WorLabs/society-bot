import { SlashCommandBuilder, ChannelType } from 'discord.js';

function baseCmd(name, desc) {
  return new SlashCommandBuilder().setName(name).setDescription(desc.slice(0, 100));
}

export const SLASH_COMMANDS = [
  // Level 0 — Member
  baseCmd('help', 'Show all commands grouped by permission level'),
  baseCmd('prefix', 'View or change the server prefix')
    .addStringOption((o) => o.setName('action').setDescription('view or set').addChoices({ name: 'view', value: 'view' }, { name: 'set', value: 'set' }))
    .addStringOption((o) => o.setName('symbol').setDescription('New prefix (1-5 chars)')),
  baseCmd('appeal', 'Submit or manage ban/quarantine appeals')
    .addStringOption((o) => o.setName('action').setDescription('add, view, or decide').addChoices({ name: 'add', value: 'add' }, { name: 'view', value: 'view' }, { name: 'decide', value: 'decide' }))
    .addIntegerOption((o) => o.setName('id').setDescription('Appeal ID for decide'))
    .addStringOption((o) => o.setName('decision').setDescription('accept or deny').addChoices({ name: 'accept', value: 'accept' }, { name: 'deny', value: 'deny' }))
    .addStringOption((o) => o.setName('reason').setDescription('Appeal reason')),

  // Level 1 — Trial Mod
  baseCmd('warn', 'Add or remove a logged warning')
    .addStringOption((o) => o.setName('action').setDescription('add or remove').addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }))
    .addUserOption((o) => o.setName('user').setDescription('Target member'))
    .addIntegerOption((o) => o.setName('case_id').setDescription('Case ID to remove'))
    .addStringOption((o) => o.setName('reason').setDescription('Warning reason')),
  baseCmd('warnings', 'List warnings for a member')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true)),
  baseCmd('timeout', 'Timeout a member (e.g., 10m, 2h, 1d)')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true))
    .addStringOption((o) => o.setName('duration').setDescription('Duration like 10m, 2h, 1d').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('note', 'Private staff notes on a member')
    .addStringOption((o) => o.setName('action').setDescription('add or list').addChoices({ name: 'add', value: 'add' }, { name: 'list', value: 'list' }).setRequired(true))
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true))
    .addStringOption((o) => o.setName('text').setDescription('Note text')),
  baseCmd('case', 'Inspect a moderation case')
    .addIntegerOption((o) => o.setName('id').setDescription('Case ID').setRequired(true)),

  // Level 2 — Mod
  baseCmd('untimeout', 'Remove an active timeout early')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true)),
  baseCmd('kick', 'Kick a member')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('purge', 'Delete recent messages in the channel')
    .addIntegerOption((o) => o.setName('count').setDescription('Number of messages (1-100)').setMinValue(1).setMaxValue(100).setRequired(true)),
  baseCmd('quarantine', 'Isolate a member with role snapshot/restore')
    .addStringOption((o) => o.setName('action').setDescription('add, list, or role').addChoices({ name: 'add', value: 'add' }, { name: 'list', value: 'list' }, { name: 'role', value: 'role' }))
    .addUserOption((o) => o.setName('user').setDescription('Target member'))
    .addRoleOption((o) => o.setName('role').setDescription('Quarantine role'))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('release', 'Release a member from quarantine and restore roles')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true)),
  baseCmd('modhistory', 'View recent moderation cases for a user')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true)),

  // Level 3 — Admin / Security
  baseCmd('ban', 'Ban a member')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('softban', 'Ban and immediately unban to purge recent messages')
    .addUserOption((o) => o.setName('user').setDescription('Target member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('unban', 'Unban a user by ID')
    .addStringOption((o) => o.setName('user_id').setDescription('Discord user ID').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason')),
  baseCmd('lockdown', 'Snapshot channel send states and lock every text channel'),
  baseCmd('unlock', 'Restore channel send states from lockdown snapshot'),
  baseCmd('antiraid', 'Configure raid protection thresholds and response')
    .addStringOption((o) => o.setName('action').setDescription('on, off, limit, mode, status').addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }, { name: 'limit', value: 'limit' }, { name: 'mode', value: 'mode' }, { name: 'status', value: 'status' }))
    .addIntegerOption((o) => o.setName('joins').setDescription('Joins threshold'))
    .addIntegerOption((o) => o.setName('seconds').setDescription('Window in seconds'))
    .addStringOption((o) => o.setName('mode').setDescription('kick or quarantine').addChoices({ name: 'kick', value: 'kick' }, { name: 'quarantine', value: 'quarantine' })),
  baseCmd('antialt', 'Account age protection and inspection')
    .addStringOption((o) => o.setName('action').setDescription('age, action, check, allow').addChoices({ name: 'age', value: 'age' }, { name: 'action', value: 'action' }, { name: 'check', value: 'check' }, { name: 'allow', value: 'allow' }).setRequired(true))
    .addIntegerOption((o) => o.setName('days').setDescription('Minimum account age in days'))
    .addStringOption((o) => o.setName('punishment').setDescription('quarantine, kick, or flag').addChoices({ name: 'quarantine', value: 'quarantine' }, { name: 'kick', value: 'kick' }, { name: 'flag', value: 'flag' }))
    .addUserOption((o) => o.setName('user').setDescription('Target member')),
  baseCmd('joinlock', 'Pause or resume server invites using Discord Incident Actions')
    .addStringOption((o) => o.setName('state').setDescription('on or off').addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }).setRequired(true)),
  baseCmd('webhook', 'Inspect or remove server webhooks')
    .addStringOption((o) => o.setName('action').setDescription('list or delete').addChoices({ name: 'list', value: 'list' }, { name: 'delete', value: 'delete' }))
    .addStringOption((o) => o.setName('id').setDescription('Webhook ID to delete')),
  baseCmd('snapshot', 'Save a backup snapshot of roles to Supabase')
    .addStringOption((o) => o.setName('type').setDescription('roles').addChoices({ name: 'roles', value: 'roles' })),

  // Level 4 — Owner / Trusted
  baseCmd('setup', 'Check required bot permissions and show quick-start checklist'),
  baseCmd('perms', 'Manage role permission tiers 0-4')
    .addStringOption((o) => o.setName('action').setDescription('give, take, list, view').addChoices({ name: 'give', value: 'give' }, { name: 'take', value: 'take' }, { name: 'list', value: 'list' }, { name: 'view', value: 'view' }))
    .addRoleOption((o) => o.setName('role').setDescription('Target role'))
    .addUserOption((o) => o.setName('user').setDescription('Target member for view'))
    .addIntegerOption((o) => o.setName('level').setDescription('Tier 0-4').setMinValue(0).setMaxValue(4)),
  baseCmd('immunize', 'Whitelist trusted users from auto-actions')
    .addStringOption((o) => o.setName('action').setDescription('add, remove, list').addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }, { name: 'list', value: 'list' }))
    .addUserOption((o) => o.setName('user').setDescription('Target member')),
  baseCmd('antinuke', 'Configure anti-nuke module')
    .addStringOption((o) => o.setName('action').setDescription('on, off, punishment, limit, status').addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }, { name: 'punishment', value: 'punishment' }, { name: 'limit', value: 'limit' }, { name: 'status', value: 'status' }))
    .addStringOption((o) => o.setName('punishment').setDescription('quarantine or ban').addChoices({ name: 'quarantine', value: 'quarantine' }, { name: 'ban', value: 'ban' }))
    .addStringOption((o) => o.setName('key').setDescription('ban, kick, channel_delete, role_delete, webhook'))
    .addIntegerOption((o) => o.setName('limit').setDescription('Threshold within 60s')),
  baseCmd('panic', 'Emergency mode: lockdown + anti-raid + invite pause')
    .addStringOption((o) => o.setName('state').setDescription('on or off').addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }).setRequired(true)),
  baseCmd('logs', 'Configure default or category-specific log channels')
    .addStringOption((o) => o.setName('mode').setDescription('set or type').addChoices({ name: 'set', value: 'set' }, { name: 'type', value: 'type' }).setRequired(true))
    .addChannelOption((o) => o.setName('channel').setDescription('Log channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
    .addStringOption((o) => o.setName('category').setDescription('mod, raid, antinuke, joins').addChoices({ name: 'mod', value: 'mod' }, { name: 'raid', value: 'raid' }, { name: 'antinuke', value: 'antinuke' }, { name: 'joins', value: 'joins' })),
  baseCmd('health', 'Show bot ping, memory usage, and DB status'),
  baseCmd('config', 'View active server security configuration'),
].map((cmd) => cmd.toJSON());
