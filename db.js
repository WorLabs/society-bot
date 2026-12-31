import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.warn('[WARN] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Running in memory-only fallback.');
}

export const supabase = (SUPABASE_URL && SUPABASE_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

export const DEFAULT_PREFIX = ',';
export const settingsCache = new Map();
export const permsCache = new Map();   // guildId -> Map<roleId, level>
export const immuneCache = new Map();  // guildId -> Set<userId>
export const windowCache = new Map();  // `${guildId}:${key}` -> number[]

export function defaultSettings(guildId) {
  return {
    guild_id: guildId,
    prefix: DEFAULT_PREFIX,
    quarantine_role_id: null,
    verify_role_id: null,
    log_channel_id: null,
    log_channels: {},
    antinuke_enabled: true,
    antinuke_punishment: 'quarantine',
    antinuke_limits: { ban: 3, kick: 4, channel_delete: 2, role_delete: 2, webhook: 2 },
    antiraid_enabled: false,
    antiraid_joins: 8,
    antiraid_seconds: 10,
    antiraid_mode: 'quarantine',
    antialt_days: 7,
    antialt_action: 'flag',
    trusted_owners: [],
    updated_at: new Date().toISOString(),
  };
}

export async function getGuildSettings(guildId) {
  if (settingsCache.has(guildId)) return settingsCache.get(guildId);
  let settings = defaultSettings(guildId);

  if (supabase) {
    const { data } = await supabase
      .from('guild_settings')
      .select('*')
      .eq('guild_id', guildId)
      .maybeSingle();
    if (data) settings = { ...settings, ...data };
  }
  settingsCache.set(guildId, settings);
  return settings;
}

export async function saveGuildSettings(guildId, patch) {
  const current = await getGuildSettings(guildId);
  const next = { ...current, ...patch, guild_id: guildId, updated_at: new Date().toISOString() };
  settingsCache.set(guildId, next);
  if (supabase) {
    await supabase.from('guild_settings').upsert(next);
  }
  return next;
}

export async function getRolePerms(guildId) {
  if (permsCache.has(guildId)) return permsCache.get(guildId);
  const map = new Map();
  if (supabase) {
    const { data } = await supabase.from('role_perms').select('role_id, level').eq('guild_id', guildId);
    for (const row of data || []) map.set(row.role_id, row.level);
  }
  permsCache.set(guildId, map);
  return map;
}

export async function setRolePerm(guildId, roleId, level) {
  const map = await getRolePerms(guildId);
  map.set(roleId, level);
  if (supabase) {
    await supabase.from('role_perms').upsert({ guild_id: guildId, role_id: roleId, level });
  }
}

export async function removeRolePerm(guildId, roleId) {
  const map = await getRolePerms(guildId);
  map.delete(roleId);
  if (supabase) {
    await supabase.from('role_perms').delete().eq('guild_id', guildId).eq('role_id', roleId);
  }
}

export async function getImmuneSet(guildId) {
  if (immuneCache.has(guildId)) return immuneCache.get(guildId);
  const set = new Set();
  if (supabase) {
    const { data } = await supabase.from('immune_users').select('user_id').eq('guild_id', guildId);
    for (const row of data || []) set.add(row.user_id);
  }
  immuneCache.set(guildId, set);
  return set;
}

export async function addImmune(guildId, userId, addedBy) {
  const set = await getImmuneSet(guildId);
  set.add(userId);
  if (supabase) {
    await supabase.from('immune_users').upsert({ guild_id: guildId, user_id: userId, added_by: addedBy });
  }
}

export async function removeImmune(guildId, userId) {
  const set = await getImmuneSet(guildId);
  set.delete(userId);
  if (supabase) {
    await supabase.from('immune_users').delete().eq('guild_id', guildId).eq('user_id', userId);
  }
}

export function hitWindow(guildId, key, windowMs) {
  const id = `${guildId}:${key}`;
  const now = Date.now();
  const list = (windowCache.get(id) || []).filter((ts) => now - ts <= windowMs);
  list.push(now);
  windowCache.set(id, list);
  return list.length;
}
