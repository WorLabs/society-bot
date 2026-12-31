import { EmbedBuilder } from 'discord.js';
import { getGuildSettings, supabase } from './db.js';

export async function logCase(guildId, targetId, moderatorId, action, reason = 'No reason provided') {
  if (!supabase) return null;
  const { data } = await supabase
    .from('mod_cases')
    .insert({ guild_id: guildId, target_id: targetId, moderator_id: moderatorId, action, reason })
    .select('id')
    .single();
  return data?.id ?? null;
}

export async function sendLog(guild, category, title, description, fields = [], color = 0xe11d48) {
  const settings = await getGuildSettings(guild.id);
  const channelId = settings.log_channels?.[category] || settings.log_channel_id;
  if (!channelId) return;

  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased()) return;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description || null)
    .addFields(fields)
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch(() => {});
}
