# Community XP & Ranks (`community-xp-ranks`)

A `@botify/sdk` Marketplace module for server engagement, leveling, XP boosts, and interactive leaderboards.

## Highlights for Demo
- **Conflict-Free Priority Event Bus:** Listens on `messageCreate` at `EventPriority.LOW` and skips messages already claimed by higher-priority moderation/anti-spam modules (`ctx.isClaimed()`).
- **Auto-Scoped Interactive Buttons:** Uses `ctx.componentId("refresh-leaderboard")` and `ctx.componentId("view-my-rank")` so button IDs are automatically namespaced as `mod:community-xp-ranks:*`.
- **Isolated Scoped Storage & Env:** Stores member XP in `ctx.storage` and reads only its declared optional config (`XP_PER_MESSAGE`, `XP_COOLDOWN_SECONDS`, `XP_LEVEL_UP_CHANNEL_ID`) via `ctx.env` — never touching `DISCORD_TOKEN`.

## Suggested Seller Listing Details (Seller Studio)
- **Title:** `Community XP & Ranks`
- **Price:** `4.99` USD
- **Description:** `Add conflict-free XP leveling, rank progress bars, configurable anti-spam cooldowns, server XP multipliers, and interactive leaderboards to any Botify Discord bot.`
- **Package ZIP:** `examples/community-xp-ranks-module.zip`
