import { SlashCommandBuilder } from "discord.js";

export const commandDefinitions = [
  new SlashCommandBuilder()
    .setName("status")
    .setDescription("Show live Botify runtime telemetry, latency, memory usage, and active sessions."),

  new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Launch an interactive button-powered poll with real-time progress bars.")
    .addStringOption((opt) =>
      opt.setName("question").setDescription("The poll question to ask").setRequired(true).setMaxLength(200)
    )
    .addStringOption((opt) =>
      opt.setName("option1").setDescription("First choice").setRequired(true).setMaxLength(80)
    )
    .addStringOption((opt) =>
      opt.setName("option2").setDescription("Second choice").setRequired(true).setMaxLength(80)
    )
    .addStringOption((opt) =>
      opt.setName("option3").setDescription("Optional third choice").setRequired(false).setMaxLength(80)
    )
    .addStringOption((opt) =>
      opt.setName("option4").setDescription("Optional fourth choice").setRequired(false).setMaxLength(80)
    ),

  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Post an interactive support ticket panel with modal submission and claim/close controls.")
    .addStringOption((opt) =>
      opt
        .setName("title")
        .setDescription("Optional heading for the support panel")
        .setRequired(false)
        .setMaxLength(100)
    ),

  new SlashCommandBuilder()
    .setName("remind")
    .setDescription("Schedule a countdown reminder (e.g. 10s, 2m, 1h) that pings you when time is up.")
    .addStringOption((opt) =>
      opt
        .setName("delay")
        .setDescription("Duration like 10s, 45s, 5m, or 1h (max 2h)")
        .setRequired(true)
        .setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt.setName("message").setDescription("What should I remind you about?").setRequired(true).setMaxLength(300)
    ),

  new SlashCommandBuilder()
    .setName("serverinfo")
    .setDescription("Display a structured server summary embed with members, channels, roles, and boosts."),
].map((cmd) => cmd.toJSON());
