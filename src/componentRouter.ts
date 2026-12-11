import { BotifyBaseContext, BotifyComponentContext, ComponentSpec, DiscordInteractionLike } from "./types.js";

const PREFIX = "mod";

export interface DecodedComponentId {
    readonly moduleId: string;
    readonly localId: string;
}

interface RegisteredComponent {
    readonly moduleId: string;
    readonly spec: ComponentSpec;
    readonly contextFactory: () => BotifyBaseContext;
}

/**
 * Encodes and routes Discord component interactions (buttons, modals, select menus)
 * using scoped custom IDs (`mod:<moduleId>:<localId>`) so modules cannot intercept
 * or double-acknowledge each other's UI interactions.
 */
export class ScopedComponentRouter {
    private readonly routes = new Map<string, RegisteredComponent>();

    static encode(moduleId: string, localId: string): string {
        return `${PREFIX}:${moduleId}:${localId}`;
    }

    static decode(customId: string): DecodedComponentId | null {
        if (!customId || !customId.startsWith(`${PREFIX}:`)) {
            return null;
        }
        const secondColon = customId.indexOf(":", PREFIX.length + 1);
        if (secondColon <= PREFIX.length + 1) {
            return null;
        }
        const moduleId = customId.slice(PREFIX.length + 1, secondColon);
        const localId = customId.slice(secondColon + 1);
        if (!moduleId || !localId) {
            return null;
        }
        return { moduleId, localId };
    }

    register(moduleId: string, spec: ComponentSpec, contextFactory: () => BotifyBaseContext): void {
        const key = ScopedComponentRouter.encode(moduleId, spec.id);
        this.routes.set(key, { moduleId, spec, contextFactory });
    }

    async route(interaction: DiscordInteractionLike): Promise<boolean> {
        if (!interaction.customId) {
            return false;
        }
        const decoded = ScopedComponentRouter.decode(interaction.customId);
        if (!decoded) {
            return false;
        }
        const target = this.routes.get(ScopedComponentRouter.encode(decoded.moduleId, decoded.localId));
        if (!target) {
            return false;
        }

        const baseCtx = target.contextFactory();
        let repliedInHandler = false;
        const componentCtx: BotifyComponentContext<DiscordInteractionLike> = {
            ...baseCtx,
            interaction,
            localId: decoded.localId,
            replyOnce: async (payload) => {
                if (repliedInHandler || interaction.replied || interaction.deferred) {
                    return;
                }
                repliedInHandler = true;
                await interaction.reply(payload);
            }
        };

        try {
            await target.spec.execute(componentCtx);
        } catch (err) {
            baseCtx.log.error(`Component '${decoded.localId}' handler failed`, err);
        }
        return true;
    }
}
