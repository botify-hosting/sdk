import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";
import { commandDefinitions } from "./commands.js";
import { handlePollButton, handlePollCommand } from "./features/polls.js";
import { clearAllReminders, handleRemindCommand } from "./features/reminders.js";
import { buildStatusPayload, handleServerInfoCommand } from "./features/telemetry.js";
import { handleTicketButton, handleTicketCommand, handleTicketModalSubmit } from "./features/tickets.js";

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error("[botify-demo-bot] Missing DISCORD_TOKEN environment variable. Add it in Project -> Environments.");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

async function syncGuildCommands(rest, appId, guildId, guildName) {
  try {
    await rest.put(Routes.applicationGuildCommands(appId, guildId), { body: commandDefinitions });
    console.log(`[botify-demo-bot] Synced ${commandDefinitions.length} slash commands to guild "${guildName}" (${guildId})`);
  } catch (err) {
    console.error(`[botify-demo-bot] Failed to sync commands for guild ${guildId}:`, err?.message ?? err);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[botify-demo-bot] Logged in as ${readyClient.user.tag} across ${readyClient.guilds.cache.size} guild(s).`);

  const rest = new REST({ version: "10" }).setToken(token);
  const appId = readyClient.application.id;

  // Register commands per guild so they appear immediately (<1s) for live demos.
  const explicitGuildId = process.env.DISCORD_GUILD_ID?.trim();
  if (explicitGuildId) {
    await syncGuildCommands(rest, appId, explicitGuildId, "DISCORD_GUILD_ID");
  } else {
    for (const guild of readyClient.guilds.cache.values()) {
      await syncGuildCommands(rest, appId, guild.id, guild.name);
    }
  }

  // Also register globally as a fallback for any newly added servers.
  try {
    await rest.put(Routes.applicationCommands(appId), { body: commandDefinitions });
    console.log(`[botify-demo-bot] Registered ${commandDefinitions.length} global slash commands.`);
  } catch (err) {
    console.error("[botify-demo-bot] Global command sync failed:", err?.message ?? err);
  }
});

client.on(Events.GuildCreate, async (guild) => {
  if (!client.application) return;
  const rest = new REST({ version: "10" }).setToken(token);
  await syncGuildCommands(rest, client.application.id, guild.id, guild.name);
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      switch (interaction.commandName) {
        case "status":
          await interaction.reply(buildStatusPayload(client));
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
        await interaction.update(buildStatusPayload(client));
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

function shutdown(signal) {
  console.log(`[botify-demo-bot] Received ${signal}, shutting down cleanly...`);
  clearAllReminders();
  client.destroy();
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

client.login(token).catch((err) => {
  console.error("[botify-demo-bot] Discord login failed:", err?.message ?? err);
  process.exit(1);
});
