import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

const tickets = new Map();
let ticketSequence = 1001;

function buildTicketCard(ticket) {
  const statusColor =
    ticket.status === "CLOSED" ? 0x71717a : ticket.status === "CLAIMED" ? 0x0ea5e9 : 0xf59e0b;

  const embed = new EmbedBuilder()
    .setColor(statusColor)
    .setTitle(`Ticket #${ticket.id} — ${ticket.subject}`)
    .setDescription(ticket.details)
    .addFields(
      { name: "Status", value: `\`${ticket.status}\``, inline: true },
      { name: "Category", value: `\`${ticket.category}\``, inline: true },
      { name: "Opened By", value: `<@${ticket.openerId}>`, inline: true },
      {
        name: "Assigned To",
        value: ticket.claimedById ? `<@${ticket.claimedById}>` : "`Unassigned`",
        inline: true,
      }
    )
    .setFooter({ text: "Botify Support Desk · Interactive Modal Workflow" })
    .setTimestamp(ticket.createdAt);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:claim:${ticket.id}`)
      .setLabel(ticket.claimedById ? "Reassign to Me" : "Claim Ticket")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(ticket.status === "CLOSED"),
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticket.id}`)
      .setLabel(ticket.status === "CLOSED" ? "Closed" : "Close Ticket")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(ticket.status === "CLOSED")
  );

  return { embeds: [embed], components: [row] };
}

export function getOpenTicketCount() {
  let count = 0;
  for (const ticket of tickets.values()) {
    if (ticket.status !== "CLOSED") count += 1;
  }
  return count;
}

export async function handleTicketCommand(interaction) {
  const title = interaction.options.getString("title")?.trim() || "Botify Support Desk";

  const panelEmbed = new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle(title)
    .setDescription(
      "Need help with your server, billing, or a bot module? Click the button below to submit a structured ticket via an interactive Discord modal."
    )
    .addFields(
      { name: "Response SLA", value: "`Instant intake`", inline: true },
      { name: "Workflow", value: "`Open -> Claim -> Close`", inline: true }
    )
    .setFooter({ text: "Hosted on Botify" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:open-modal")
      .setLabel("Open Support Ticket")
      .setStyle(ButtonStyle.Success)
  );

  await interaction.reply({ embeds: [panelEmbed], components: [row] });
}

export async function handleTicketButton(interaction) {
  const [, action, ticketId] = interaction.customId.split(":");

  if (action === "open-modal") {
    const modal = new ModalBuilder()
      .setCustomId("ticket:submit-modal")
      .setTitle("Open Support Ticket");

    const subjectInput = new TextInputBuilder()
      .setCustomId("subject")
      .setLabel("Subject")
      .setPlaceholder("e.g., Help configuring moderation alerts")
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(100);

    const categoryInput = new TextInputBuilder()
      .setCustomId("category")
      .setLabel("Category (Technical / Billing / General)")
      .setPlaceholder("Technical")
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(32);

    const detailsInput = new TextInputBuilder()
      .setCustomId("details")
      .setLabel("Describe your request")
      .setPlaceholder("Share steps to reproduce or what you need help with...")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);

    modal.addComponents(
      new ActionRowBuilder().addComponents(subjectInput),
      new ActionRowBuilder().addComponents(categoryInput),
      new ActionRowBuilder().addComponents(detailsInput)
    );

    await interaction.showModal(modal);
    return;
  }

  const ticket = tickets.get(ticketId);
  if (!ticket) {
    await interaction.reply({ content: "This ticket is no longer in memory.", ephemeral: true });
    return;
  }

  if (action === "claim") {
    ticket.claimedById = interaction.user.id;
    ticket.status = "CLAIMED";
    await interaction.update(buildTicketCard(ticket));
    return;
  }

  if (action === "close") {
    ticket.status = "CLOSED";
    await interaction.update(buildTicketCard(ticket));
  }
}

export async function handleTicketModalSubmit(interaction) {
  const subject = interaction.fields.getTextInputValue("subject").trim();
  const category = interaction.fields.getTextInputValue("category").trim().toUpperCase();
  const details = interaction.fields.getTextInputValue("details").trim();

  const id = String(ticketSequence++);
  const ticket = {
    id,
    subject,
    category,
    details,
    openerId: interaction.user.id,
    claimedById: null,
    status: "OPEN",
    createdAt: new Date(),
  };
  tickets.set(id, ticket);

  await interaction.reply(buildTicketCard(ticket));
}
