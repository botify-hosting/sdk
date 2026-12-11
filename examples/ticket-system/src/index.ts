import { defineModule, EventPriority } from "../../src/index.js";

export default defineModule({
    id: "ticket-system",
    intents: ["Guilds", "GuildMessages"],
    env: [{ key: "TICKET_CATEGORY_ID", required: true, secret: false }],
    commands: [
        {
            name: "ticket",
            description: "Open a new support ticket",
            execute: async (ctx) => {
                const categoryId = ctx.env.require("TICKET_CATEGORY_ID");
                await ctx.replyOnce({
                    content: `Ticket panel opened in category ${categoryId}`,
                    closeButtonId: ctx.componentId("close-ticket")
                });
            }
        }
    ],
    components: [
        {
            id: "close-ticket",
            execute: async (ctx) => {
                await ctx.replyOnce({ content: "Ticket closed and archived." });
            }
        }
    ],
    hooks: {
        messageCreate: {
            priority: EventPriority.NORMAL,
            handle: async (ctx) => {
                const msg = ctx.payload as { channelId?: string };
                if (msg.channelId) {
                    ctx.storage.set("lastChannel", msg.channelId);
                }
            }
        }
    }
});
