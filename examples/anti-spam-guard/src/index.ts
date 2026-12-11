import { defineModule, EventPriority } from "../../src/index.js";

export default defineModule({
    id: "anti-spam-guard",
    intents: ["Guilds", "GuildMessages", "MessageContent"],
    env: [{ key: "SPAM_MAX_LINKS", required: false, secret: false }],
    hooks: {
        messageCreate: {
            priority: EventPriority.HIGHEST,
            handle: async (ctx) => {
                const msg = ctx.payload as { content?: string; authorId?: string };
                const maxLinks = Number(ctx.env.get("SPAM_MAX_LINKS") ?? "2");
                const linkCount = (msg.content ?? "").match(/https?:\/\//gi)?.length ?? 0;
                if (linkCount > maxLinks) {
                    ctx.claim("spam-detected");
                    ctx.stopPropagation();
                    ctx.storage.set(`blocked:${msg.authorId ?? "unknown"}`, linkCount);
                }
            }
        }
    }
});
