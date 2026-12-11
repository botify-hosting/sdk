# Botify Demo Bot (`botify-demo-bot`)

An interactive Discord.js v14 demo bot built specifically for Botify's Node.js build pipeline and Kubernetes runtime.

## Features (Great for Live Demos)
- `/status` — Live container telemetry (Gateway ping, uptime, Node version, heap/RSS memory, active sessions) with a **Refresh Telemetry** button.
- `/poll` — Button-powered live polls with real-time progress bars, vote switching, and a creator-only **Close Poll** button.
- `/ticket` — Interactive support panel -> **Open Support Ticket** button -> Discord **Modal** form -> live ticket card with **Claim** and **Close** buttons.
- `/remind` — Live countdown reminder (e.g., `/remind delay:10s message:Check Botify deployment`).
- `/serverinfo` — Structured server audit embed.

## Environment Variables (Project -> Environments)
- `DISCORD_TOKEN` *(required, secret)* — Your Discord Bot Token from the Discord Developer Portal.
- `DISCORD_GUILD_ID` *(optional)* — Restrict instant guild slash-command sync to one server. If omitted, the bot automatically syncs commands to every server it is in on startup so commands appear in under 1 second.
