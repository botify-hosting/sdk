import { BotifyBaseContext, BotifyCommandContext, CommandSpec, DiscordInteractionLike } from "./types.js";

export type CollisionPolicy = "strict" | "namespace";

interface RegisteredCommand {
    readonly registeredName: string;
    readonly originalName: string;
    readonly moduleId: string;
    readonly spec: CommandSpec;
    readonly contextFactory: () => BotifyBaseContext;
}

export class CommandCollisionError extends Error {
    constructor(commandName: string, existingModuleId: string, incomingModuleId: string) {
        super(
            `Slash command '/${commandName}' collides between module '${existingModuleId}' and '${incomingModuleId}'.`
        );
        this.name = "CommandCollisionError";
    }
}

/**
 * Centralized slash-command registry with deterministic collision detection and
 * single-reply idempotency guard preventing Discord's InteractionAlreadyReplied crash.
 */
export class CentralizedCommandRegistry {
    private readonly commands = new Map<string, RegisteredCommand>();
    private readonly policy: CollisionPolicy;

    constructor(policy: CollisionPolicy = "strict") {
        this.policy = policy;
    }

    register(moduleId: string, spec: CommandSpec, contextFactory: () => BotifyBaseContext): string {
        let targetName = spec.name;
        const existing = this.commands.get(targetName);
        if (existing) {
            if (this.policy === "strict") {
                throw new CommandCollisionError(spec.name, existing.moduleId, moduleId);
            }
            targetName = `${moduleId}-${spec.name}`.slice(0, 32);
            if (this.commands.has(targetName)) {
                throw new CommandCollisionError(targetName, existing.moduleId, moduleId);
            }
        }

        this.commands.set(targetName, {
            registeredName: targetName,
            originalName: spec.name,
            moduleId,
            spec,
            contextFactory
        });
        return targetName;
    }

    listDefinitions(): readonly { name: string; description: string }[] {
        return Array.from(this.commands.values()).map((entry) => ({
            name: entry.registeredName,
            description: entry.spec.description
        }));
    }

    async dispatch(interaction: DiscordInteractionLike): Promise<boolean> {
        if (!interaction.commandName) {
            return false;
        }
        const entry = this.commands.get(interaction.commandName);
        if (!entry) {
            return false;
        }

        const baseCtx = entry.contextFactory();
        let repliedInHandler = false;
        const cmdCtx: BotifyCommandContext<DiscordInteractionLike> = {
            ...baseCtx,
            interaction,
            replyOnce: async (payload) => {
                if (repliedInHandler || interaction.replied || interaction.deferred) {
                    return;
                }
                repliedInHandler = true;
                await interaction.reply(payload);
            }
        };

        try {
            await entry.spec.execute(cmdCtx);
        } catch (err) {
            baseCtx.log.error(`Command '/${entry.registeredName}' failed`, err);
        }
        return true;
    }
}
