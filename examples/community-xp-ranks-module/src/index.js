import { defineModule, EventPriority } from "@botify/sdk";
import { describeProgress, levelFromXp, sortLeaderboard } from "./xpMath.js";

const DEFAULT_XP_PER_MESSAGE = 15;
const DEFAULT_COOLDOWN_SECONDS = 30;
const PROFILE_PREFIX = "profile:";
const BOOST_KEY = "boost:multiplier";

function parsePositiveInt(raw, fallback) {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getAllProfiles(storage) {
  const profiles = [];
  for (const key of storage.keys()) {
    if (!key.startsWith(PROFILE_PREFIX)) continue;
    const record = storage.get(key);
    if (record && typeof record.xp === "number") {
      profiles.push(record);
    }
  }
  return sortLeaderboard(profiles);
}

function getUserProfile(storage, userId, username) {
  const key = `${PROFILE_PREFIX}${userId}`;
  const existing = storage.get(key);
  if (existing) {
    if (username && existing.username !== username) {
      const updated = { ...existing, username };
      storage.set(key, updated);
      return updated;
    }
    return existing;
  }
  return {
    userId,
    username: username || userId,
    xp: 0,
    messages: 0,
    lastAwardAt: 0,
  };
}

function buildRankCard(storage, userId, username) {
  const ranked = getAllProfiles(storage);
  const index = ranked.findIndex((p) => p.userId === userId);
  const profile = index >= 0 ? ranked[index] : getUserProfile(storage, userId, username);
  const progress = describeProgress(profile.xp);
  const rankDisplay = index >= 0 ? `#${index + 1} of ${ranked.length}` : "Unranked";

  return {
    content: [
      `**Rank Card — ${profile.username}**`,
      `Rank: \`${rankDisplay}\` · Level \`${progress.level}\` · Total XP: \`${progress.totalXp}\``,
      `Progress: \`${progress.bar}\` **${progress.percent}%** (${progress.intoLevel}/${progress.neededForNext} XP)`,
      `Eligible Messages: \`${profile.messages}\``,
    ].join("\n"),
  };
}

function buildLeaderboardPayload(ctx) {
  const ranked = getAllProfiles(ctx.storage).slice(0, 10);
  const multiplier = ctx.storage.get(BOOST_KEY) ?? 1;

  const body =
    ranked.length === 0
      ? "_No XP recorded yet. Send messages in the server to climb the leaderboard!_"
      : ranked
          .map((entry, idx) => {
            const lvl = levelFromXp(entry.xp);
            return `\`#${idx + 1}\` **${entry.username}** — Level \`${lvl}\` (${entry.xp} XP)`;
          })
          .join("\n");

  return {
    content: [
      `**Server XP Leaderboard** (Active Boost: \`${multiplier}x\`)`,
      body,
    ].join("\n\n"),
    components: [
      {
        type: "actionRow",
        buttons: [
          { customId: ctx.componentId("refresh-leaderboard"), label: "Refresh Leaderboard" },
          { customId: ctx.componentId("view-my-rank"), label: "View My Rank" },
        ],
      },
    ],
  };
}

export default defineModule({
  id: "community-xp-ranks",
  intents: ["Guilds", "GuildMessages"],
  env: [
    { key: "XP_PER_MESSAGE", required: false, secret: false },
    { key: "XP_COOLDOWN_SECONDS", required: false, secret: false },
    { key: "XP_LEVEL_UP_CHANNEL_ID", required: false, secret: false },
  ],

  onLoad(ctx) {
    if (ctx.storage.get(BOOST_KEY) === undefined) {
      ctx.storage.set(BOOST_KEY, 1);
    }
    ctx.log.info("community-xp-ranks initialized", {
      xpPerMessage: parsePositiveInt(ctx.env.get("XP_PER_MESSAGE"), DEFAULT_XP_PER_MESSAGE),
      cooldownSeconds: parsePositiveInt(ctx.env.get("XP_COOLDOWN_SECONDS"), DEFAULT_COOLDOWN_SECONDS),
    });
  },

  commands: [
    {
      name: "rank",
      description: "View your current XP level, progress bar, and server rank.",
      async execute(ctx) {
        const user = ctx.interaction?.user ?? { id: "unknown", username: "Member" };
        await ctx.replyOnce(buildRankCard(ctx.storage, user.id, user.username));
      },
    },
    {
      name: "leaderboard",
      description: "Display the top active members with live refresh controls.",
      async execute(ctx) {
        await ctx.replyOnce(buildLeaderboardPayload(ctx));
      },
    },
    {
      name: "xp-boost",
      description: "Inspect or adjust the active server XP multiplier.",
      async execute(ctx) {
        const requested = ctx.interaction?.options?.getInteger?.("multiplier");
        if (typeof requested === "number" && requested >= 1 && requested <= 5) {
          ctx.storage.set(BOOST_KEY, requested);
          await ctx.replyOnce({
            content: `Server XP multiplier updated to **${requested}x**.`,
          });
          return;
        }
        const current = ctx.storage.get(BOOST_KEY) ?? 1;
        await ctx.replyOnce({
          content: `Current server XP multiplier is **${current}x** (supported range: 1x–5x).`,
        });
      },
    },
  ],

  components: [
    {
      id: "refresh-leaderboard",
      async execute(ctx) {
        await ctx.replyOnce(buildLeaderboardPayload(ctx));
      },
    },
    {
      id: "view-my-rank",
      async execute(ctx) {
        const user = ctx.interaction?.user ?? { id: "unknown", username: "Member" };
        await ctx.replyOnce(buildRankCard(ctx.storage, user.id, user.username));
      },
    },
  ],

  hooks: {
    // Runs at LOW priority so moderation / anti-spam modules at HIGHEST can claim & block spam first.
    messageCreate: {
      priority: EventPriority.LOW,
      handle(ctx) {
        if (ctx.isClaimed()) {
          return;
        }
        const msg = ctx.payload;
        if (!msg || !msg.authorId || msg.authorIsBot) {
          return;
        }

        const now = Date.now();
        const cooldownMs = parsePositiveInt(ctx.env.get("XP_COOLDOWN_SECONDS"), DEFAULT_COOLDOWN_SECONDS) * 1000;
        const profile = getUserProfile(ctx.storage, msg.authorId, msg.authorUsername);

        if (now - profile.lastAwardAt < cooldownMs) {
          return;
        }

        const baseXp = parsePositiveInt(ctx.env.get("XP_PER_MESSAGE"), DEFAULT_XP_PER_MESSAGE);
        const multiplier = ctx.storage.get(BOOST_KEY) ?? 1;
        const previousLevel = levelFromXp(profile.xp);
        const updatedXp = profile.xp + baseXp * multiplier;
        const nextLevel = levelFromXp(updatedXp);

        ctx.storage.set(`${PROFILE_PREFIX}${msg.authorId}`, {
          ...profile,
          xp: updatedXp,
          messages: profile.messages + 1,
          lastAwardAt: now,
        });

        if (nextLevel > previousLevel) {
          ctx.log.info("Member leveled up", {
            userId: msg.authorId,
            level: nextLevel,
            announceChannelId: ctx.env.get("XP_LEVEL_UP_CHANNEL_ID") ?? null,
          });
        }
      },
    },
  },
});
