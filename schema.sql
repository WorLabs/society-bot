-- Run this once in your Supabase SQL Editor

create table if not exists guild_settings (
  guild_id text primary key,
  prefix text not null default ',',
  quarantine_role_id text,
  verify_role_id text,
  log_channel_id text,
  log_channels jsonb not null default '{}'::jsonb,
  antinuke_enabled boolean not null default true,
  antinuke_punishment text not null default 'quarantine',
  antinuke_limits jsonb not null default '{"ban":3,"kick":4,"channel_delete":2,"role_delete":2,"webhook":2}'::jsonb,
  antiraid_enabled boolean not null default false,
  antiraid_joins integer not null default 8,
  antiraid_seconds integer not null default 10,
  antiraid_mode text not null default 'quarantine',
  antialt_days integer not null default 7,
  antialt_action text not null default 'flag',
  trusted_owners text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists role_perms (
  guild_id text not null,
  role_id text not null,
  level integer not null default 0,
  primary key (guild_id, role_id)
);

create table if not exists immune_users (
  guild_id text not null,
  user_id text not null,
  added_by text,
  created_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);

create table if not exists alt_allowlist (
  guild_id text not null,
  user_id text not null,
  added_by text,
  created_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);

create table if not exists quarantine_snapshots (
  guild_id text not null,
  user_id text not null,
  role_ids text[] not null default '{}',
  reason text,
  moderator_id text,
  created_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);

create table if not exists lockdown_snapshots (
  guild_id text not null,
  channel_id text not null,
  send_messages_allow boolean,
  send_messages_deny boolean,
  primary key (guild_id, channel_id)
);

create table if not exists role_snapshots (
  id bigserial primary key,
  guild_id text not null,
  data jsonb not null,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists mod_cases (
  id bigserial primary key,
  guild_id text not null,
  target_id text not null,
  moderator_id text not null,
  action text not null,
  reason text not null default 'No reason provided',
  created_at timestamptz not null default now()
);

create table if not exists staff_notes (
  id bigserial primary key,
  guild_id text not null,
  target_id text not null,
  moderator_id text not null,
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists appeals (
  id bigserial primary key,
  guild_id text not null,
  user_id text not null,
  reason text not null,
  status text not null default 'open',
  decided_by text,
  created_at timestamptz not null default now()
);
