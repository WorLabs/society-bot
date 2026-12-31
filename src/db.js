import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl) {
  throw new Error('Missing SUPABASE_URL environment variable.');
}

if (!supabaseKey) {
  throw new Error(
    'Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY environment variable.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  realtime: {
    transport: WebSocket,
  },
});

export const db = supabase;

async function selectByGuild(table, guildId, filters = {}) {
  let query = supabase.from(table).select('*').eq('guild_id', guildId);
  for (const [key, value] of Object.entries(filters)) {
    query = query.eq(key, value);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

async function maybeSingleByGuild(table, guildId, filters = {}) {
  let query = supabase.from(table).select('*').eq('guild_id', guildId);
  for (const [key, value] of Object.entries(filters)) {
    query = query.eq(key, value);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

// guild_settings
export async function getGuildSettings(guildId) {
  return maybeSingleByGuild('guild_settings', guildId);
}

export const getSettings = getGuildSettings;

export async function upsertGuildSettings(guildId, patch = {}) {
  const { data, error } = await supabase
    .from('guild_settings')
    .upsert({ guild_id: guildId, ...patch }, { onConflict: 'guild_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export const updateGuildSettings = upsertGuildSettings;

export async function setLogsChannel(guildId, channelId) {
  return upsertGuildSettings(guildId, { log_channel_id: channelId });
}

export async function setQuarantineRole(guildId, roleId) {
  return upsertGuildSettings(guildId, { quarantine_role_id: roleId });
}

export async function setPrefix(guildId, prefix) {
  return upsertGuildSettings(guildId, { prefix });
}

// role_perms
export async function getRolePerms(guildId, roleId = null) {
  if (roleId) return maybeSingleByGuild('role_perms', guildId, { role_id: roleId });
  return selectByGuild('role_perms', guildId);
}

export async function setRolePerm(guildId, roleId, permissions = {}) {
  const { data, error } = await supabase
    .from('role_perms')
    .upsert(
      { guild_id: guildId, role_id: roleId, ...permissions },
      { onConflict: 'guild_id,role_id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeRolePerm(guildId, roleId) {
  const { error } = await supabase
    .from('role_perms')
    .delete()
    .eq('guild_id', guildId)
    .eq('role_id', roleId);
  if (error) throw error;
}

// immune_users
export async function addImmune(guildId, targetId, extra = {}) {
  const payload =
    typeof extra === 'string'
      ? { guild_id: guildId, user_id: targetId, reason: extra }
      : { guild_id: guildId, user_id: targetId, ...extra };

  const { data, error } = await supabase
    .from('immune_users')
    .upsert(payload, { onConflict: 'guild_id,user_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeImmune(guildId, userId) {
  const { error } = await supabase
    .from('immune_users')
    .delete()
    .eq('guild_id', guildId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function listImmune(guildId) {
  return selectByGuild('immune_users', guildId);
}

export const getImmuneList = listImmune;

export async function getImmuneSet(guildId) {
  const rows = await listImmune(guildId);
  const set = new Set();
  for (const row of rows) {
    if (row.user_id) set.add(String(row.user_id));
    if (row.target_id) set.add(String(row.target_id));
    if (row.role_id) set.add(String(row.role_id));
  }
  return set;
}

export async function isImmune(guildId, userId) {
  const row = await maybeSingleByGuild('immune_users', guildId, { user_id: userId });
  return Boolean(row);
}

// alt_allowlist
export async function addAltAllowlist(guildId, userId, extra = {}) {
  const { data, error } = await supabase
    .from('alt_allowlist')
    .upsert({ guild_id: guildId, user_id: userId, ...extra }, { onConflict: 'guild_id,user_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeAltAllowlist(guildId, userId) {
  const { error } = await supabase
    .from('alt_allowlist')
    .delete()
    .eq('guild_id', guildId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function listAltAllowlist(guildId) {
  return selectByGuild('alt_allowlist', guildId);
}

// mod_cases
export async function createModCase(guildId, entry = {}) {
  const { data, error } = await supabase
    .from('mod_cases')
    .insert({ guild_id: guildId, ...entry })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export const logAction = createModCase;
export const addCase = createModCase;

export async function getModCases(guildId, limit = 25) {
  const { data, error } = await supabase
    .from('mod_cases')
    .select('*')
    .eq('guild_id', guildId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export const getLogs = getModCases;

// appeals
export async function createAppeal(guildId, entry = {}) {
  const { data, error } = await supabase
    .from('appeals')
    .insert({ guild_id: guildId, ...entry })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listAppeals(guildId) {
  return selectByGuild('appeals', guildId);
}

// staff_notes
export async function addStaffNote(guildId, userId, note, moderatorId = null) {
  const { data, error } = await supabase
    .from('staff_notes')
    .insert({
      guild_id: guildId,
      user_id: userId,
      note,
      moderator_id: moderatorId,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getStaffNotes(guildId, userId) {
  return selectByGuild('staff_notes', guildId, { user_id: userId });
}

// quarantine_snapshots
export async function saveQuarantineSnapshot(guildId, userId, payload = {}) {
  const { data, error } = await supabase
    .from('quarantine_snapshots')
    .upsert(
      { guild_id: guildId, user_id: userId, ...payload },
      { onConflict: 'guild_id,user_id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getQuarantineSnapshot(guildId, userId) {
  return maybeSingleByGuild('quarantine_snapshots', guildId, { user_id: userId });
}

export async function deleteQuarantineSnapshot(guildId, userId) {
  const { error } = await supabase
    .from('quarantine_snapshots')
    .delete()
    .eq('guild_id', guildId)
    .eq('user_id', userId);
  if (error) throw error;
}

// role_snapshots
export async function saveRoleSnapshot(guildId, roleId, payload = {}) {
  const { data, error } = await supabase
    .from('role_snapshots')
    .upsert(
      { guild_id: guildId, role_id: roleId, ...payload },
      { onConflict: 'guild_id,role_id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listRoleSnapshots(guildId) {
  return selectByGuild('role_snapshots', guildId);
}

// lockdown_snapshots
export async function saveLockdownSnapshot(guildId, payload = {}) {
  const { data, error } = await supabase
    .from('lockdown_snapshots')
    .insert({ guild_id: guildId, ...payload })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getLatestLockdownSnapshot(guildId) {
  const { data, error } = await supabase
    .from('lockdown_snapshots')
    .select('*')
    .eq('guild_id', guildId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export default {
  supabase,
  db,
  getGuildSettings,
  getSettings,
  upsertGuildSettings,
  updateGuildSettings,
  setLogsChannel,
  setQuarantineRole,
  setPrefix,
  getRolePerms,
  setRolePerm,
  removeRolePerm,
  addImmune,
  removeImmune,
  listImmune,
  getImmuneList,
  getImmuneSet,
  isImmune,
  addAltAllowlist,
  removeAltAllowlist,
  listAltAllowlist,
  createModCase,
  logAction,
  addCase,
  getModCases,
  getLogs,
  createAppeal,
  listAppeals,
  addStaffNote,
  getStaffNotes,
  saveQuarantineSnapshot,
  getQuarantineSnapshot,
  deleteQuarantineSnapshot,
  saveRoleSnapshot,
  listRoleSnapshots,
  saveLockdownSnapshot,
  getLatestLockdownSnapshot,
};
