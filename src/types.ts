export const EventPriority = {
    HIGHEST: 100,
    HIGH: 75,
    NORMAL: 50,
    LOW: 25,
    LOWEST: 10,
    MONITOR: 0
} as const;

export type EventPriorityLevel = (typeof EventPriority)[keyof typeof EventPriority];

export type GatewayIntentName =
    | "Guilds"
    | "GuildMembers"
    | "GuildModeration"
    | "GuildMessages"
    | "GuildMessageReactions"
    | "DirectMessages"
    | "MessageContent"
    | string;

export interface EnvVarSpec {
    readonly key: string;
    readonly required?: boolean;
    readonly secret?: boolean;
    readonly description?: string;
}

export interface CommandSpec<TInteraction = unknown> {
    readonly name: string;
    readonly description: string;
    readonly execute: (ctx: BotifyCommandContext<TInteraction>) => Promise<void> | void;
}

export interface ComponentSpec<TInteraction = unknown> {
    readonly id: string;
    readonly execute: (ctx: BotifyComponentContext<TInteraction>) => Promise<void> | void;
}

export interface EventHookSpec<TPayload = unknown> {
    readonly priority?: EventPriorityLevel;
    readonly handle: (ctx: BotifyEventContext<TPayload>) => Promise<void> | void;
}

export interface BotifyModuleManifest {
    readonly schemaVersion: 1;
    readonly name: string;
    readonly version: string;
    readonly description?: string;
    readonly main: string;
    readonly runtime?: "nodejs" | "python" | "java" | string;
    readonly sdkVersion?: string;
    readonly category?: string;
    readonly intents?: readonly GatewayIntentName[];
    readonly commands?: readonly { readonly name: string; readonly description?: string }[];
    readonly env?: readonly EnvVarSpec[];
    readonly allowTokenAccess?: boolean;
}

export interface ScopedStorage {
    get<T = unknown>(key: string): T | undefined;
    set<T = unknown>(key: string, value: T): void;
    delete(key: string): boolean;
    keys(): readonly string[];
}

export interface ScopedEnvView {
    get(key: string): string | undefined;
    require(key: string): string;
    has(key: string): boolean;
}

export interface ModuleLogger {
    info(message: string, meta?: Record<string, unknown>): void;
    warn(message: string, meta?: Record<string, unknown>): void;
    error(message: string, error?: unknown): void;
}

export interface DiscordInteractionLike {
    readonly customId?: string;
    readonly commandName?: string;
    readonly replied?: boolean;
    readonly deferred?: boolean;
    reply(payload: string | Record<string, unknown>): Promise<unknown>;
    followUp?(payload: string | Record<string, unknown>): Promise<unknown>;
}

export interface DiscordClientAdapter {
    readonly userTag?: string;
    login(token: string): Promise<string | void>;
    destroy?(): Promise<void> | void;
    on(event: string, listener: (...args: unknown[]) => void): void;
    registerCommands?(commands: readonly { name: string; description: string }[]): Promise<void>;
}

export interface BotifyBaseContext {
    readonly moduleId: string;
    readonly env: ScopedEnvView;
    readonly storage: ScopedStorage;
    readonly log: ModuleLogger;
    componentId(localId: string): string;
}

export interface BotifyEventContext<TPayload = unknown> extends BotifyBaseContext {
    readonly eventName: string;
    readonly payload: TPayload;
    claim(reason?: string): void;
    isClaimed(): boolean;
    claimedBy(): string | undefined;
    stopPropagation(): void;
    isPropagationStopped(): boolean;
}

export interface BotifyCommandContext<TInteraction = DiscordInteractionLike> extends BotifyBaseContext {
    readonly interaction: TInteraction;
    replyOnce(payload: string | Record<string, unknown>): Promise<void>;
}

export interface BotifyComponentContext<TInteraction = DiscordInteractionLike> extends BotifyBaseContext {
    readonly interaction: TInteraction;
    readonly localId: string;
    replyOnce(payload: string | Record<string, unknown>): Promise<void>;
}

export interface BotifyModuleDefinition {
    readonly id: string;
    readonly intents?: readonly GatewayIntentName[];
    readonly env?: readonly EnvVarSpec[];
    readonly commands?: readonly CommandSpec[];
    readonly components?: readonly ComponentSpec[];
    readonly hooks?: Readonly<Record<string, EventHookSpec>>;
    readonly onLoad?: (ctx: BotifyBaseContext) => Promise<void> | void;
    readonly onReady?: (ctx: BotifyBaseContext) => Promise<void> | void;
    readonly onUnload?: (ctx: BotifyBaseContext) => Promise<void> | void;
}

export interface DispatchReport {
    readonly eventName: string;
    readonly executedModules: readonly string[];
    readonly claimedBy?: string;
    readonly propagationStopped: boolean;
    readonly errors: readonly { readonly moduleId: string; readonly message: string }[];
}
