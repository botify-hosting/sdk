export class CommandCollisionError extends Error {
    constructor(commandName, existingModuleId, incomingModuleId) {
        super(`Slash command '/${commandName}' collides between module '${existingModuleId}' and '${incomingModuleId}'.`);
        this.name = "CommandCollisionError";
    }
}
/**
 * Centralized slash-command registry with deterministic collision detection and
 * single-reply idempotency guard preventing Discord's InteractionAlreadyReplied crash.
 */
export class CentralizedCommandRegistry {
    commands = new Map();
    policy;
    constructor(policy = "strict") {
        this.policy = policy;
    }
    register(moduleId, spec, contextFactory) {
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
    listDefinitions() {
        return Array.from(this.commands.values()).map((entry) => ({
            name: entry.registeredName,
            description: entry.spec.description
        }));
    }
    async dispatch(interaction) {
        if (!interaction.commandName) {
            return false;
        }
        const entry = this.commands.get(interaction.commandName);
        if (!entry) {
            return false;
        }
        const baseCtx = entry.contextFactory();
        let repliedInHandler = false;
        const cmdCtx = {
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
        }
        catch (err) {
            baseCtx.log.error(`Command '/${entry.registeredName}' failed`, err);
        }
        return true;
    }
}
