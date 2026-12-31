import { getGuildSettings, getRolePerms } from './db.js';

/**
 * Permission Tiers:
 * 0 = Member
 * 1 = Trial Mod (warn, warnings, timeout, note, case view)
 * 2 = Mod (kick, purge, quarantine, release, untimeout, modhistory)
 * 3 = Admin / Security (ban, tempban, softban, lockdown, unlock, antiraid, filter, limit)
 * 4 = Owner / Trusted (perms give/take, immunize, antinuke toggle, panic, prefix set, reset)
 */
export async function getMemberLevel(member) {
  if (!member || !member.guild) return 0;
  if (member.id === member.guild.ownerId) return 5; // Absolute Server Owner

  const settings = await getGuildSettings(member.guild.id);
  if ((settings.trusted_owners || []).includes(member.id)) return 4;

  const roleMap = await getRolePerms(member.guild.id);
  let max = 0;
  for (const roleId of member.roles.cache.keys()) {
    const lvl = roleMap.get(roleId) ?? 0;
    if (lvl > max) max = lvl;
  }
  return max;
}

export function isOwnerOrTrusted(member, settings) {
  if (!member || !member.guild) return false;
  if (member.id === member.guild.ownerId) return true;
  return (settings?.trusted_owners || []).includes(member.id);
}

export function canPunish(moderator, target) {
  if (!target || !moderator) return false;
  if (target.id === target.guild.ownerId) return false;
  if (moderator.id === moderator.guild.ownerId) return true;
  return moderator.roles.highest.position > target.roles.highest.position;
}
