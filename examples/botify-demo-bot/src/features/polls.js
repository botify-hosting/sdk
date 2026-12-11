import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";

const polls = new Map();
let pollSequence = 1;

const BAR_WIDTH = 12;

function renderBar(count, total) {
  const ratio = total === 0 ? 0 : count / total;
  const filled = Math.round(ratio * BAR_WIDTH);
  const pct = Math.round(ratio * 100);
  return `\`${"█".repeat(filled)}${"░".repeat(BAR_WIDTH - filled)}\` **${pct}%** (${count})`;
}

function buildPollMessage(poll) {
  const counts = poll.options.map(() => 0);
  for (const choiceIndex of poll.votes.values()) {
    if (choiceIndex >= 0 && choiceIndex < counts.length) {
      counts[choiceIndex] += 1;
    }
  }
  const totalVotes = poll.votes.size;

  const lines = poll.options.map(
    (label, idx) => `**${idx + 1}. ${label}**\n${renderBar(counts[idx], totalVotes)}`
  );

  const embed = new EmbedBuilder()
    .setColor(poll.closed ? 0x71717a : 0x10b981)
    .setTitle(poll.closed ? `[CLOSED] ${poll.question}` : poll.question)
    .setDescription(lines.join("\n\n"))
    .setFooter({
      text: `Poll #${poll.id} · ${totalVotes} vote${totalVotes === 1 ? "" : "s"} · Created by ${poll.authorTag}`,
    })
    .setTimestamp(poll.createdAt);

  const voteRow = new ActionRowBuilder().addComponents(
    poll.options.map((label, idx) =>
      new ButtonBuilder()
        .setCustomId(`poll:vote:${poll.id}:${idx}`)
        .setLabel(`${idx + 1}. ${label.slice(0, 32)}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(poll.closed)
    )
  );

  const controlRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`poll:close:${poll.id}`)
      .setLabel(poll.closed ? "Poll Closed" : "Close Poll")
      .setStyle(poll.closed ? ButtonStyle.Secondary : ButtonStyle.Danger)
      .setDisabled(poll.closed)
  );

  return { embeds: [embed], components: [voteRow, controlRow] };
}

export function getActivePollCount() {
  let count = 0;
  for (const poll of polls.values()) {
    if (!poll.closed) count += 1;
  }
  return count;
}

export async function handlePollCommand(interaction) {
  const question = interaction.options.getString("question", true).trim();
  const options = [
    interaction.options.getString("option1", true).trim(),
    interaction.options.getString("option2", true).trim(),
    interaction.options.getString("option3")?.trim(),
    interaction.options.getString("option4")?.trim(),
  ].filter(Boolean);

  const id = String(pollSequence++);
  const poll = {
    id,
    question,
    options,
    votes: new Map(),
    authorId: interaction.user.id,
    authorTag: interaction.user.username,
    createdAt: new Date(),
    closed: false,
  };
  polls.set(id, poll);

  await interaction.reply(buildPollMessage(poll));
}

export async function handlePollButton(interaction) {
  const [, action, pollId, choiceRaw] = interaction.customId.split(":");
  const poll = polls.get(pollId);
  if (!poll) {
    await interaction.reply({ content: "This poll is no longer in memory (bot restarted).", ephemeral: true });
    return;
  }

  if (action === "close") {
    if (interaction.user.id !== poll.authorId) {
      await interaction.reply({ content: "Only the poll creator can close this poll.", ephemeral: true });
      return;
    }
    poll.closed = true;
    await interaction.update(buildPollMessage(poll));
    return;
  }

  if (action === "vote") {
    if (poll.closed) {
      await interaction.reply({ content: "This poll is already closed.", ephemeral: true });
      return;
    }
    const choiceIndex = Number(choiceRaw);
    const previous = poll.votes.get(interaction.user.id);
    if (previous === choiceIndex) {
      poll.votes.delete(interaction.user.id);
    } else {
      poll.votes.set(interaction.user.id, choiceIndex);
    }
    await interaction.update(buildPollMessage(poll));
  }
}
