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

const DEFAULT_SETTINGS = {
  prefix: ',',
  quarantine_role_id: null,
  log_channel_id: null,
  log_channels: {},
  trusted_owners: [],
  antinuke_enabled: false,
  antinuke_punishment: 'quarantine',
  antinuke_limits: {},
  antiraid_enabled: false,
  antiraid_joins: 5,
  antiraid_seconds: 10,
  antiraid_mode: 'quarantine',
  antialt_days: 0,
  antialt_action: 'quarantine',
};

// In-memory caches to cut Supabase latency on every command
const CACHE_TTL_MS = 60_000; // 60 seconds
const settingsCache = new Map();
const rolePermsCache = new Map();
const immuneCache = new Map();

export function invalidateGuildCache(guildId) {
  settingsCache.delete(guildId);
  rolePermsCache.delete(guildId);
  immuneCache.delete(guildId);
}

function formatSettings(data) {
  return {
    ...DEFAULT_SETTINGS,
    ...(data || {}),
    log_channels: {
      ...DEFAULT_SETTINGS.log_channels,
      ...((data && data.log_channels) || {}),
    },
    antinuke_limits: {
      ...DEFAULT_SETTINGS.antinuke_limits,
      ...((data && data.antinuke_limits) || {}),
    },
    trusted_owners: Array.isArray(data?.trusted_owners) ? data.trusted_owners : [],
  };
}

// Sliding-window rate tracker used by anti-nuke and anti-raid
const windows = new Map();

export function hitWindow(guildId, key, windowMs) {
  const now = Date.now();
  const mapKey = `${guildId}:${key}`;
  const cutoff = now - Math.max(1000, Number(windowMs) || 60_000);
  const timestamps = (windows.get(mapKey) || []).filter((ts) => ts > cutoff);
  timestamps.push(now);
  windows.set(mapKey, timestamps);
  return timestamps.length;
}

// guild_settings
export async function getGuildSettings(guildId) {
  const cached = settingsCache.get(guildId);
  if (cached && cached.expires > Date.now()) return cached.data;

  const { data, error } = await supabase
    .from('guild_settings')
    .select('*')
    .eq('guild_id', guildId)
    .maybeSingle();

  if (error) throw error;

  const formatted = formatSettings(data);
  settingsCache.set(guildId, { data: formatted, expires: Date.now() + CACHE_TTL_MS });
  return formatted;
}

export async function saveGuildSettings(guildId, patch = {}) {
  const { data, error } = await supabase
    .from('guild_settings')
    .upsert({ guild_id: guildId, ...patch }, { onConflict: 'guild_id' })
    .select()
    .single();

  if (error) throw error;

  settingsCache.set(guildId, {
    data: formatSettings(data),
    expires: Date.now() + CACHE_TTL_MS,
  });
  return data;
}

export const upsertGuildSettings = saveGuildSettings;

// role_perms -> returns Map<roleId, level>
export async function getRolePerms(guildId) {
  const cached = rolePermsCache.get(guildId);
  if (cached && cached.expires > Date.now()) return cached.data;

  const { data, error } = await supabase
    .from('role_perms')
    .select('*')
    .eq('guild_id', guildId);

  if (error) throw error;

  const map = new Map();
  for (const row of data || []) {
    const roleId = row.role_id;
    const lvl = Number(row.level ?? row.tier ?? 0);
    if (roleId) map.set(String(roleId), lvl);
  }

  rolePermsCache.set(guildId, { data: map, expires: Date.now() + CACHE_TTL_MS });
  return map;
}

export async function setRolePerm(guildId, roleId, level) {
  const { data, error } = await supabase
    .from('role_perms')
    .upsert(
      { guild_id: guildId, role_id: roleId, level: Number(level) },
      { onConflict: 'guild_id,role_id' }
    )
    .select()
    .single();

  if (error) throw error;

  const cached = rolePermsCache.get(guildId);
  if (cached && cached.expires > Date.now()) {
    cached.data.set(String(roleId), Number(level));
  } else {
    rolePermsCache.delete(guildId);
  }
  return data;
}

export async function removeRolePerm(guildId, roleId) {
  const { error } = await supabase
    .from('role_perms')
    .delete()
    .eq('guild_id', guildId)
    .eq('role_id', roleId);

  if (error) throw error;

  const cached = rolePermsCache.get(guildId);
  if (cached && cached.expires > Date.now()) {
    cached.data.delete(String(roleId));
  } else {
    rolePermsCache.delete(guildId);
  }
}

// immune_users -> returns Set<userId>
export async function getImmuneSet(guildId) {
  const cached = immuneCache.get(guildId);
  if (cached && cached.expires > Date.now()) return cached.data;

  const { data, error } = await supabase
    .from('immune_users')
    .select('*')
    .eq('guild_id', guildId);

  if (error) throw error;

  const set = new Set();
  for (const row of data || []) {
    const id = row.user_id ?? row.target_id;
    if (id) set.add(String(id));
  }

  immuneCache.set(guildId, { data: set, expires: Date.now() + CACHE_TTL_MS });
  return set;
}

export async function addImmune(guildId, userId, addedBy = null) {
  const { data, error } = await supabase
    .from('immune_users')
    .upsert(
      { guild_id: guildId, user_id: userId, added_by: addedBy },
      { onConflict: 'guild_id,user_id' }
    )
    .select()
    .single();

  if (error) throw error;

  const cached = immuneCache.get(guildId);
  if (cached && cached.expires > Date.now()) {
    cached.data.add(String(userId));
  } else {
    immuneCache.delete(guildId);
  }
  return data;
}

export async function removeImmune(guildId, userId) {
  const { error } = await supabase
    .from('immune_users')
    .delete()
    .eq('guild_id', guildId)
    .eq('user_id', userId);

  if (error) throw error;

  const cached = immuneCache.get(guildId);
  if (cached && cached.expires > Date.now()) {
    cached.data.delete(String(userId));
  } else {
    immuneCache.delete(guildId);
  }
}

export default {
  supabase,
  db,
  hitWindow,
  invalidateGuildCache,
  getGuildSettings,
  saveGuildSettings,
  upsertGuildSettings,
  getRolePerms,
  setRolePerm,
  removeRolePerm,
  getImmuneSet,
  addImmune,
  removeImmune,
};
