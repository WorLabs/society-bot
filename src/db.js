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

export async function getGuildSettings(guildId) {
  const { data, error } = await supabase
    .from('guild_settings')
    .select('*')
    .eq('guild_id', guildId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function upsertGuildSettings(guildId, patch) {
  const { data, error } = await supabase
    .from('guild_settings')
    .upsert({ guild_id: guildId, ...patch }, { onConflict: 'guild_id' })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getRolePerms(guildId) {
  const { data, error } = await supabase
    .from('role_permissions')
    .select('*')
    .eq('guild_id', guildId);

  if (error) throw error;
  return data ?? [];
}
