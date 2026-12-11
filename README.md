<div align="center">

<img src="https://cdn.discordapp.com/app-icons/1355923568474456094/03bb9c226754a8812d855b4520ed640b.png" alt="Botify Logo" width="84" height="84" />

# @botify/sdk

**Conflict-free modular Discord bot developer SDK and Runtime Host for building composable Botify Marketplace add-ons.**

![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3F6F85?style=flat-square)
![Node.js 22+](https://img.shields.io/badge/Node.js-%E2%89%A522.0.0-4C606B?style=flat-square)
![discord.js 14](https://img.shields.io/badge/discord.js-v14%20peer-5A899F?style=flat-square)
![License MIT](https://img.shields.io/badge/License-MIT-24343D?style=flat-square)

</div>

---

## Why `@botify/sdk`?

When Discord bot owners combine multiple third-party `discord.js` plugins in one bot, raw event listeners clash: two modules reply to the same message, button `customId`s collide, slash command names conflict, a single uncaught error crashes the entire process, or an untrusted plugin reads `process.env.DISCORD_TOKEN`.

`@botify/sdk` solves this with a single **Runtime Host** that coordinates every installed module safely:

- **Deterministic Priority Event Bus:** Runs hooks in strict order (`HIGHEST` → `HIGH` → `NORMAL` → `LOW` → `LOWEST` → `MONITOR`). High-priority moderation guards can `ctx.claim()` and `ctx.stopPropagation()` before downstream modules reply.
- **Auto-Scoped Component Routing:** Automatically namespaces button, select menu, and modal IDs as `mod:<moduleId>:<localId>` and enforces single-reply safety (`replyOnce`).
- **Command Collision Protection:** Detects duplicate slash command registrations in `strict` mode or namespaces them cleanly in `namespace` mode.
- **Fault Isolation:** An exception thrown inside one module is caught, logged, and isolated without breaking other modules or crashing the Gateway client.
- **Token & Env Isolation:** Modules only read environment variables explicitly declared in their manifest via `ctx.env`—`DISCORD_TOKEN` is owned exclusively by `BotifyRuntimeHost`.
- **Single Gateway Client:** Computes the union of Gateway intents declared across all loaded modules and logs in once.

---

## Quickstart

### 1. Define a Module

```ts
import { defineModule, EventPriority } from "@botify/sdk";

export default defineModule({
  id: "anti-spam-guard",
  version: "1.0.0",
  intents: ["Guilds", "GuildMessages", "MessageContent"],
  env: [
    { key: "SPAM_MAX_LINKS", required: false, secret: false },
  ],
  hooks: {
    messageCreate: {
      priority: EventPriority.HIGHEST,
      handle: async (ctx) => {
        const maxLinks = Number(ctx.env.get("SPAM_MAX_LINKS") ?? "2");
        const content = String((ctx.payload as { content?: string }).content ?? "");
        const linkCount = (content.match(/https?:\/\//g) ?? []).length;

        if (linkCount > maxLinks) {
          ctx.claim("link-spam-blocked");
          ctx.stopPropagation();
          ctx.logger.warn("Blocked link spam message");
        }
      },
    },
  },
});
```

### 2. Boot Modules with `BotifyRuntimeHost`

```ts
import { BotifyRuntimeHost } from "@botify/sdk";
import antiSpamGuard from "./modules/anti-spam-guard.js";
import ticketSystem from "./modules/ticket-system.js";

const host = new BotifyRuntimeHost({
  client, // discord.js Client or compatible DiscordClientAdapter
  env: process.env,
  commandCollisionStrategy: "strict",
});

host.register(antiSpamGuard);
host.register(ticketSystem);

await host.start();
```

---

## Module Manifest (`botify-module.json`)

Marketplace packages include a `botify-module.json` at the ZIP root describing compatibility, required Discord Gateway intents, commands, and configuration keys:

```json
{
  "name": "anti-spam-guard",
  "version": "1.0.0",
  "description": "High-priority link spam filter built with @botify/sdk.",
  "entry": "src/index.js",
  "sdkVersion": "^1.0.0",
  "category": "moderation",
  "intents": ["Guilds", "GuildMessages", "MessageContent"],
  "commands": [],
  "env": [
    {
      "key": "SPAM_MAX_LINKS",
      "description": "Maximum allowed links per message before blocking",
      "required": false,
      "secret": false
    }
  ]
}
```

---

## API Reference

| Export | Description |
| :--- | :--- |
| `defineModule(definition)` | Validates module ID, hooks, commands, component IDs, and returns a typed `BotifyModuleDefinition`. |
| `BotifyRuntimeHost` | Orchestrates module registration, intent union, scoped storage/env views, command dispatch, and client lifecycle. |
| `PriorityEventBus` | Deterministic priority-ordered event pipeline supporting `claim()` and `stopPropagation()`. |
| `EventPriority` | Priority constants: `HIGHEST`, `HIGH`, `NORMAL`, `LOW`, `LOWEST`, `MONITOR`. |
| `ScopedComponentRouter` | Routes `mod:<moduleId>:<localId>` interactions with cross-module hijack prevention. |
| `CentralizedCommandRegistry` | Registers slash commands with `strict` collision errors or automatic namespacing. |
| `ModuleValidationError` / `CommandCollisionError` | Typed error classes for manifest and command validation failures. |

---

## Included Examples

| Example | Path | What it demonstrates |
| :--- | :--- | :--- |
| **Anti-Spam Guard** | [`examples/anti-spam-guard`](examples/anti-spam-guard) | `EventPriority.HIGHEST` hook with `stopPropagation()` and optional env config |
| **Ticket System** | [`examples/ticket-system`](examples/ticket-system) | Scoped interactive buttons (`mod:ticket-system:*`) and slash commands |
| **Community XP & Ranks** | [`examples/community-xp-ranks-module`](examples/community-xp-ranks-module) | Scoped storage, cooldowns, XP boosts, and interactive leaderboards |
| **Botify Demo Bot** | [`examples/botify-demo-bot`](examples/botify-demo-bot) | Complete standalone Node.js Discord bot ready to ZIP and deploy on Botify |

---

## Development & Testing

```bash
npm install
npm test      # compiles TypeScript and runs the node:test suite
npm run build # emits dist/ ESM JavaScript and .d.ts type declarations
```

---

## License

MIT — see [`package.json`](package.json).
