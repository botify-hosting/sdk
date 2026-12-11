import { EmbedBuilder } from "discord.js";

const activeTimers = new Set();

function parseDelayMs(input) {
  const match = input.trim().toLowerCase().match(/^(\d+)\s*(s|sec|secs|m|min|mins|h|hr|hrs)$/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2][0];
  const multiplier = unit === "s" ? 1000 : unit === "m" ? 60_000 : 3_600_000;
  const ms = amount * multiplier;
  if (ms < 5_000 || ms > 2 * 3_600_000) return null;
  return ms;
}

export function getActiveReminderCount() {
  return activeTimers.size;
}

export function clearAllReminders() {
  for (const timer of activeTimers) {
    clearTimeout(timer);
  }
  activeTimers.clear();
}

export async function handleRemindCommand(interaction) {
  const delayText = interaction.options.getString("delay", true);
  const message = interaction.options.getString("message", true).trim();
  const delayMs = parseDelayMs(delayText);

  if (delayMs === null) {
    await interaction.reply({
      content: "Invalid delay. Use values between `5s` and `2h` (examples: `10s`, `2m`, `1h`).",
      ephemeral: true,
    });
    return;
  }

  const fireAtUnix = Math.floor((Date.now() + delayMs) / 1000);
  const confirmEmbed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle("Reminder Scheduled")
    .setDescription(`> ${message}`)
    .addFields(
      { name: "Fires", value: `<t:${fireAtUnix}:R>`, inline: true },
      { name: "Recipient", value: `<@${interaction.user.id}>`, inline: true }
    )
    .setTimestamp();

  await interaction.reply({ embeds: [confirmEmbed] });

  const channel = interaction.channel;
  const userId = interaction.user.id;
  const timer = setTimeout(async () => {
    activeTimers.delete(timer);
    if (!channel || !("send" in channel)) return;
    try {
      const alertEmbed = new EmbedBuilder()
        .setColor(0x10b981)
        .setTitle("Reminder Triggered")
        .setDescription(`> ${message}`)
        .setFooter({ text: `Scheduled ${delayText} ago` })
        .setTimestamp();
      await channel.send({ content: `<@${userId}>`, embeds: [alertEmbed] });
    } catch (err) {
      console.error("Could not deliver reminder:", err?.message ?? err);
    }
  }, delayMs);

  activeTimers.add(timer);
}
