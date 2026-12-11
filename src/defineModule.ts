import { BotifyModuleDefinition, EventPriority } from "./types.js";

const MODULE_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const COMMAND_NAME_REGEX = /^[a-z0-9_-]{1,32}$/;
const ENV_KEY_REGEX = /^[A-Z_][A-Z0-9_]{0,63}$/;

export class ModuleValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ModuleValidationError";
    }
}

/**
 * Declarative module builder validating structure, naming invariants, and priorities
 * before registering the module with the Botify Runtime Host.
 */
export function defineModule(definition: BotifyModuleDefinition): BotifyModuleDefinition {
    if (!definition || typeof definition !== "object") {
        throw new ModuleValidationError("Module definition must be an object.");
    }
    if (!MODULE_ID_REGEX.test(definition.id)) {
        throw new ModuleValidationError(
            `Module id '${definition.id}' must be 3-50 lowercase letters, digits, or hyphens.`
        );
    }

    const seenCommands = new Set<string>();
    for (const cmd of definition.commands ?? []) {
        if (!COMMAND_NAME_REGEX.test(cmd.name)) {
            throw new ModuleValidationError(
                `Command '${cmd.name}' in module '${definition.id}' must match ^[a-z0-9_-]{1,32}$.`
            );
        }
        if (seenCommands.has(cmd.name)) {
            throw new ModuleValidationError(
                `Duplicate command '${cmd.name}' declared in module '${definition.id}'.`
            );
        }
        seenCommands.add(cmd.name);
        if (typeof cmd.execute !== "function") {
            throw new ModuleValidationError(`Command '${cmd.name}' must define an execute function.`);
        }
    }

    const seenComponents = new Set<string>();
    for (const comp of definition.components ?? []) {
        if (!comp.id || comp.id.includes(":")) {
            throw new ModuleValidationError(
                `Component id '${comp.id}' in module '${definition.id}' must be non-empty and cannot contain ':'.`
            );
        }
        if (seenComponents.has(comp.id)) {
            throw new ModuleValidationError(
                `Duplicate component '${comp.id}' declared in module '${definition.id}'.`
            );
        }
        seenComponents.add(comp.id);
    }

    for (const envVar of definition.env ?? []) {
        if (!ENV_KEY_REGEX.test(envVar.key)) {
            throw new ModuleValidationError(
                `Environment variable '${envVar.key}' in module '${definition.id}' must match ^[A-Z_][A-Z0-9_]{0,63}$.`
            );
        }
    }

    const validPriorities = new Set<number>(Object.values(EventPriority));
    for (const [eventName, hook] of Object.entries(definition.hooks ?? {})) {
        const priority = hook.priority ?? EventPriority.NORMAL;
        if (!validPriorities.has(priority)) {
            throw new ModuleValidationError(
                `Event hook '${eventName}' in module '${definition.id}' uses unsupported priority '${priority}'.`
            );
        }
        if (typeof hook.handle !== "function") {
            throw new ModuleValidationError(`Event hook '${eventName}' must provide a handle function.`);
        }
    }

    return Object.freeze({
        ...definition,
        intents: Object.freeze([...(definition.intents ?? [])]),
        env: Object.freeze([...(definition.env ?? [])]),
        commands: Object.freeze([...(definition.commands ?? [])]),
        components: Object.freeze([...(definition.components ?? [])]),
        hooks: Object.freeze({ ...(definition.hooks ?? {}) })
    });
}
