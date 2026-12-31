import { REST, Routes } from 'discord.js';
import { SLASH_COMMANDS } from './src/slash-definitions.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  console.error('[FATAL] Set DISCORD_TOKEN and DISCORD_CLIENT_ID first.');
  process.exit(1);
}

const rest = new REST({ version: '10' }).setToken(token);
const route = guildId
  ? Routes.applicationGuildCommands(clientId, guildId)
  : Routes.applicationCommands(clientId);

const registered = await rest.put(route, { body: SLASH_COMMANDS });
console.log(`[SLASH] Deployed ${registered.length} commands to ${guildId ? `guild ${guildId}` : 'global'}.`);
