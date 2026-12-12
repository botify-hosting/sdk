import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { getActivePollCount } from "./polls.js";
import { getOpenTicketCount } from "./tickets.js";
import { getActiveReminderCount } from "./reminders.js";

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

export function buildStatusPayload(client, loadedModules = []) {
  const mem = process.memoryUsage();
  const heapUsedMb = (mem.heapUsed / (1024 * 1024)).toFixed(1);
  const rssMb = (mem.rss / (1024 * 1024)).toFixed(1);
  const ping = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : "warming up";
  const addonsSummary =
    loadedModules.length > 0
      ? loadedModules.map((m) => `${m.name}@${m.version}`).join(", ")
      : "None attached";

  const embed = new EmbedBuilder()
    .setColor(0x5a899f)
    .setTitle("Botify Runtime Telemetry")
    .setDescription(
      `Bot **${client.user?.tag ?? "Online"}** is connected and serving slash commands from an isolated Botify container.`
    )
    .addFields(
      { name: "Gateway Ping", value: `\`${ping}\``, inline: true },
      { name: "Uptime", value: `\`${formatUptime(process.uptime())}\``, inline: true },
      { name: "Runtime", value: `\`Node ${process.version}\``, inline: true },
      { name: "Memory (Heap / RSS)", value: `\`${heapUsedMb} MiB / ${rssMb} MiB\``, inline: true },
      { name: "Servers", value: `\`${client.guilds.cache.size}\``, inline: true },
      { name: "Attached Add-ons", value: `\`${addonsSummary}\``, inline: true },
      {
        name: "Live Sessions",
        value: `\`${getActivePollCount()} polls · ${getOpenTicketCount()} tickets · ${getActiveReminderCount()} reminders\``,
        inline: false,
      }
    )
    .setFooter({ text: "Powered by Botify Control Plane" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("status:refresh")
      .setLabel("Refresh Telemetry")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export async function handleServerInfoCommand(interaction) {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "Run `/serverinfo` inside a Discord server.", ephemeral: true });
    return;
  }

  const createdUnix = Math.floor(guild.createdTimestamp / 1000);
  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle(guild.name)
    .setThumbnail(guild.iconURL({ size: 256 }))
    .addFields(
      { name: "Server ID", value: `\`${guild.id}\``, inline: true },
      { name: "Members", value: `\`${guild.memberCount}\``, inline: true },
      { name: "Boost Tier", value: `\`Tier ${guild.premiumTier} (${guild.premiumSubscriptionCount ?? 0} boosts)\``, inline: true },
      { name: "Channels", value: `\`${guild.channels.cache.size}\``, inline: true },
      { name: "Roles", value: `\`${guild.roles.cache.size}\``, inline: true },
      { name: "Created", value: `<t:${createdUnix}:D> (<t:${createdUnix}:R>)`, inline: true }
    )
    .setFooter({ text: "Botify Server Audit" })
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });
}
