import { CentralizedCommandRegistry, CollisionPolicy } from "./commandRegistry.js";
import { ScopedComponentRouter } from "./componentRouter.js";
import { PriorityEventBus } from "./eventBus.js";
import {
    BotifyBaseContext,
    BotifyModuleDefinition,
    BotifyModuleManifest,
    DiscordClientAdapter,
    DiscordInteractionLike,
    DispatchReport,
    GatewayIntentName,
    ModuleLogger,
    ScopedEnvView,
    ScopedStorage
} from "./types.js";

export interface RuntimeHostOptions {
    readonly client?: DiscordClientAdapter;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly collisionPolicy?: CollisionPolicy;
    readonly handlerTimeoutMs?: number;
    readonly logger?: (level: "info" | "warn" | "error", moduleId: string, message: string, detail?: unknown) => void;
}

class InMemoryScopedStorage implements ScopedStorage {
    private readonly data = new Map<string, unknown>();

    get<T = unknown>(key: string): T | undefined {
        return this.data.get(key) as T | undefined;
    }

    set<T = unknown>(key: string, value: T): void {
        this.data.set(key, value);
    }

    delete(key: string): boolean {
        return this.data.delete(key);
    }

    keys(): readonly string[] {
        return Array.from(this.data.keys());
    }
}

/**
 * Mediator + Facade owning the single Discord client connection, Gateway intent union,
 * centralized command registration, scoped component routing, and isolated module environments.
 */
export class BotifyRuntimeHost {
    private readonly modules = new Map<string, BotifyModuleDefinition>();
    private readonly contexts = new Map<string, BotifyBaseContext>();
    private readonly eventBus: PriorityEventBus;
    private readonly commandRegistry: CentralizedCommandRegistry;
    private readonly componentRouter: ScopedComponentRouter;
    private readonly envSource: Readonly<Record<string, string | undefined>>;
    private readonly client?: DiscordClientAdapter;
    private readonly logSink: (level: "info" | "warn" | "error", moduleId: string, message: string, detail?: unknown) => void;
    private started = false;

    constructor(options: RuntimeHostOptions = {}) {
        this.client = options.client;
        this.envSource = options.env ?? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
        this.eventBus = new PriorityEventBus(options.handlerTimeoutMs ?? 5_000);
        this.commandRegistry = new CentralizedCommandRegistry(options.collisionPolicy ?? "strict");
        this.componentRouter = new ScopedComponentRouter();
        this.logSink = options.logger ?? defaultLogger;
    }

    registerModule(module: BotifyModuleDefinition, manifest?: BotifyModuleManifest): void {
        if (this.modules.has(module.id)) {
            throw new Error(`Module '${module.id}' is already registered.`);
        }
        const declaredEnvKeys = new Set((module.env ?? []).map((item) => item.key));
        for (const item of manifest?.env ?? []) {
            declaredEnvKeys.add(item.key);
        }
        const allowTokenAccess = manifest?.allowTokenAccess === true;
        if (!allowTokenAccess) {
            declaredEnvKeys.delete("DISCORD_TOKEN");
        }
        for (const envSpec of module.env ?? []) {
            if (envSpec.required && !this.envSource[envSpec.key]) {
                throw new Error(`Missing required environment variable '${envSpec.key}' for module '${module.id}'.`);
            }
        }

        const storage = new InMemoryScopedStorage();
        const logger = createModuleLogger(module.id, this.logSink);
        const envView = createScopedEnvView(module.id, declaredEnvKeys, this.envSource);
        const baseContext: BotifyBaseContext = Object.freeze({
            moduleId: module.id,
            env: envView,
            storage,
            log: logger,
            componentId: (localId: string) => ScopedComponentRouter.encode(module.id, localId)
        });

        this.modules.set(module.id, module);
        this.contexts.set(module.id, baseContext);

        for (const cmd of module.commands ?? []) {
            this.commandRegistry.register(module.id, cmd, () => baseContext);
        }
        for (const comp of module.components ?? []) {
            this.componentRouter.register(module.id, comp, () => baseContext);
        }
        for (const [eventName, hook] of Object.entries(module.hooks ?? {})) {
            this.eventBus.register(eventName, module.id, hook, () => baseContext);
        }
    }

    getRequiredIntents(): readonly GatewayIntentName[] {
        const union = new Set<GatewayIntentName>();
        for (const mod of this.modules.values()) {
            for (const intent of mod.intents ?? []) {
                union.add(intent);
            }
        }
        return Array.from(union);
    }

    getRegisteredCommands(): readonly { name: string; description: string }[] {
        return this.commandRegistry.listDefinitions();
    }

    async start(tokenEnvKey = "DISCORD_TOKEN"): Promise<void> {
        if (this.started) {
            return;
        }
        for (const [moduleId, mod] of this.modules.entries()) {
            const ctx = this.contexts.get(moduleId)!;
            if (mod.onLoad) {
                await mod.onLoad(ctx);
            }
        }

        if (this.client) {
            const token = this.envSource[tokenEnvKey];
            if (!token || !token.trim()) {
                throw new Error(`Missing Discord bot token in environment variable '${tokenEnvKey}'.`);
            }
            this.wireClientEvents(this.client);
            await this.client.login(token.trim());
            if (this.client.registerCommands) {
                await this.client.registerCommands(this.commandRegistry.listDefinitions());
            }
        }

        for (const [moduleId, mod] of this.modules.entries()) {
            const ctx = this.contexts.get(moduleId)!;
            if (mod.onReady) {
                await mod.onReady(ctx);
            }
        }
        this.started = true;
    }

    async stop(): Promise<void> {
        for (const [moduleId, mod] of this.modules.entries()) {
            const ctx = this.contexts.get(moduleId)!;
            if (mod.onUnload) {
                try {
                    await mod.onUnload(ctx);
                } catch (err) {
                    ctx.log.error("Module onUnload failed", err);
                }
            }
        }
        if (this.client?.destroy) {
            await this.client.destroy();
        }
        this.started = false;
    }

    async emitEvent<TPayload>(eventName: string, payload: TPayload): Promise<DispatchReport> {
        return this.eventBus.dispatch(eventName, payload);
    }

    async handleInteraction(interaction: DiscordInteractionLike): Promise<boolean> {
        if (interaction.commandName) {
            return this.commandRegistry.dispatch(interaction);
        }
        if (interaction.customId) {
            return this.componentRouter.route(interaction);
        }
        return false;
    }

    private wireClientEvents(client: DiscordClientAdapter): void {
        client.on("interactionCreate", (raw) => {
            const interaction = raw as DiscordInteractionLike;
            void this.handleInteraction(interaction);
        });
        client.on("messageCreate", (message) => {
            void this.emitEvent("messageCreate", message);
        });
        client.on("guildMemberAdd", (member) => {
            void this.emitEvent("guildMemberAdd", member);
        });
        client.on("guildCreate", (guild) => {
            void this.emitEvent("guildCreate", guild);
        });
    }
}

function createScopedEnvView(
    moduleId: string,
    allowedKeys: ReadonlySet<string>,
    envSource: Readonly<Record<string, string | undefined>>
): ScopedEnvView {
    return {
        get: (key: string) => (allowedKeys.has(key) ? envSource[key] : undefined),
        has: (key: string) => allowedKeys.has(key) && Boolean(envSource[key]),
        require: (key: string) => {
            if (!allowedKeys.has(key)) {
                throw new Error(`Module '${moduleId}' is not authorized to read undeclared env '${key}'.`);
            }
            const val = envSource[key];
            if (!val) {
                throw new Error(`Required env '${key}' is not configured for module '${moduleId}'.`);
            }
            return val;
        }
    };
}

function createModuleLogger(
    moduleId: string,
    sink: (level: "info" | "warn" | "error", moduleId: string, message: string, detail?: unknown) => void
): ModuleLogger {
    return {
        info: (message, meta) => sink("info", moduleId, message, meta),
        warn: (message, meta) => sink("warn", moduleId, message, meta),
        error: (message, error) => sink("error", moduleId, message, error)
    };
}

function defaultLogger(level: "info" | "warn" | "error", moduleId: string, message: string, detail?: unknown): void {
    const prefix = `[botify-sdk][module:${moduleId}] ${message}`;
    if (level === "error") {
        console.error(prefix, detail ?? "");
    } else if (level === "warn") {
        console.warn(prefix, detail ?? "");
    } else {
        console.log(prefix, detail ?? "");
    }
}
