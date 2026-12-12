import { register } from "node:module";
import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";
import {
  BotifyRuntimeHost,
  adaptDiscordInteraction,
  loadModulesFromDirectory,
  mapIntentNamesToBits,
  normalizeDiscordMessage,
} from "../lib/botify-sdk/index.js";

// Resolve `import ... from "@botify/sdk"` for any attached Marketplace module loaded at runtime.
register("./sdkResolver.js", import.meta.url);
import { commandDefinitions } from "./commands.js";
import { handlePollButton, handlePollCommand } from "./features/polls.js";
import { clearAllReminders, handleRemindCommand } from "./features/reminders.js";
import { buildStatusPayload, handleServerInfoCommand } from "./features/telemetry.js";
import { handleTicketButton, handleTicketCommand, handleTicketModalSubmit } from "./features/tickets.js";

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error("[botify-demo-bot] Missing DISCORD_TOKEN environment variable. Add it in Bot -> Settings.");
  process.exit(1);
}

// Automatically discover and load any enabled Botify Marketplace add-ons mounted into BOTIFY_MODULES_DIR.
const moduleHost = new BotifyRuntimeHost({ collisionPolicy: "namespace" });
const loadedModules = await loadModulesFromDirectory(moduleHost);
await moduleHost.start();

const intentBits = new Set([
  GatewayIntentBits.Guilds,
  ...mapIntentNamesToBits(moduleHost.getRequiredIntents(), GatewayIntentBits),
]);

const client = new Client({
  intents: Array.from(intentBits),
});

const allCommandDefinitions = [
  ...commandDefinitions,
  ...moduleHost.getRegisteredCommands().map((cmd) => ({
    name: cmd.name,
    description: cmd.description || "Botify add-on command",
  })),
];

async function syncGuildCommands(rest, appId, guildId, guildName) {
  try {
    await rest.put(Routes.applicationGuildCommands(appId, guildId), { body: allCommandDefinitions });
    console.log(
      `[botify-demo-bot] Synced ${allCommandDefinitions.length} slash commands (${loadedModules.length} add-on(s)) to guild "${guildName}" (${guildId})`
    );
  } catch (err) {
    console.error(`[botify-demo-bot] Failed to sync commands for guild ${guildId}:`, err?.message ?? err);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(
    `[botify-demo-bot] Logged in as ${readyClient.user.tag} across ${readyClient.guilds.cache.size} guild(s) with ${loadedModules.length} add-on(s).`
  );

  const rest = new REST({ version: "10" }).setToken(token);
  const appId = readyClient.application.id;

  const explicitGuildId = process.env.DISCORD_GUILD_ID?.trim();
  if (explicitGuildId) {
    await syncGuildCommands(rest, appId, explicitGuildId, "DISCORD_GUILD_ID");
  } else {
    for (const guild of readyClient.guilds.cache.values()) {
      await syncGuildCommands(rest, appId, guild.id, guild.name);
    }
  }

  // Clear global commands when guild commands are synced so Discord never shows duplicate entries.
  try {
    await rest.put(Routes.applicationCommands(appId), { body: [] });
    console.log("[botify-demo-bot] Cleared global commands to prevent guild/global duplicates.");
  } catch (err) {
    console.error("[botify-demo-bot] Could not clear global commands:", err?.message ?? err);
  }
});

client.on(Events.GuildCreate, async (guild) => {
  if (!client.application) return;
  const rest = new REST({ version: "10" }).setToken(token);
  await syncGuildCommands(rest, client.application.id, guild.id, guild.name);
});

client.on(Events.MessageCreate, async (message) => {
  if (loadedModules.length === 0) return;
  try {
    await moduleHost.emitEvent("messageCreate", normalizeDiscordMessage(message));
  } catch (err) {
    console.error("[botify-demo-bot] Module messageCreate error:", err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // Route attached Botify Marketplace module slash commands and scoped component buttons first.
    if (loadedModules.length > 0 && (interaction.isChatInputCommand() || interaction.isButton())) {
      const handled = await moduleHost.handleInteraction(adaptDiscordInteraction(interaction));
      if (handled) {
        return;
      }
    }

    if (interaction.isChatInputCommand()) {
      switch (interaction.commandName) {
        case "status":
          await interaction.reply(buildStatusPayload(client, loadedModules));
          return;
        case "poll":
          await handlePollCommand(interaction);
          return;
        case "ticket":
          await handleTicketCommand(interaction);
          return;
        case "remind":
          await handleRemindCommand(interaction);
          return;
        case "serverinfo":
          await handleServerInfoCommand(interaction);
          return;
        default:
          return;
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === "status:refresh") {
        await interaction.update(buildStatusPayload(client, loadedModules));
        return;
      }
      if (interaction.customId.startsWith("poll:")) {
        await handlePollButton(interaction);
        return;
      }
      if (interaction.customId.startsWith("ticket:")) {
        await handleTicketButton(interaction);
        return;
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === "ticket:submit-modal") {
        await handleTicketModalSubmit(interaction);
      }
    }
  } catch (err) {
    console.error("[botify-demo-bot] Interaction error:", err);
    const payload = { content: "Something went wrong handling that interaction.", ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload).catch(() => {});
    } else if ("reply" in interaction) {
      await interaction.reply(payload).catch(() => {});
    }
  }
});

async function shutdown(signal) {
  console.log(`[botify-demo-bot] Received ${signal}, shutting down cleanly...`);
  clearAllReminders();
  await moduleHost.stop().catch(() => {});
  client.destroy();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

client.login(token).catch((err) => {
  console.error("[botify-demo-bot] Discord login failed:", err?.message ?? err);
  process.exit(1);
});
