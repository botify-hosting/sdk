import {
    BotifyBaseContext,
    BotifyEventContext,
    DispatchReport,
    EventHookSpec,
    EventPriority,
    EventPriorityLevel
} from "./types.js";

interface RegisteredHook {
    readonly moduleId: string;
    readonly priority: EventPriorityLevel;
    readonly hook: EventHookSpec;
    readonly contextFactory: () => BotifyBaseContext;
}

/**
 * Chain of Responsibility + Observer event bus eliminating Discord event-listener races.
 *
 * Handlers execute deterministically in descending priority order (HIGHEST -> LOWEST).
 * A high-priority handler (such as anti-spam moderation) can claim and stop propagation
 * so downstream modules do not double-handle the event, while MONITOR observers still run
 * read-only for logging and analytics. Each handler executes inside an error & timeout boundary.
 */
export class PriorityEventBus {
    private readonly listeners = new Map<string, RegisteredHook[]>();
    private readonly handlerTimeoutMs: number;

    constructor(handlerTimeoutMs = 5_000) {
        this.handlerTimeoutMs = handlerTimeoutMs;
    }

    register(
        eventName: string,
        moduleId: string,
        hook: EventHookSpec,
        contextFactory: () => BotifyBaseContext
    ): void {
        const list = this.listeners.get(eventName) ?? [];
        list.push({
            moduleId,
            priority: hook.priority ?? EventPriority.NORMAL,
            hook,
            contextFactory
        });
        list.sort((a, b) => b.priority - a.priority);
        this.listeners.set(eventName, list);
    }

    async dispatch<TPayload>(eventName: string, payload: TPayload): Promise<DispatchReport> {
        const hooks = this.listeners.get(eventName) ?? [];
        const executedModules: string[] = [];
        const errors: { moduleId: string; message: string }[] = [];

        let claimedBy: string | undefined;
        let propagationStopped = false;

        for (const entry of hooks) {
            const isMonitor = entry.priority === EventPriority.MONITOR;
            if (propagationStopped && !isMonitor) {
                continue;
            }

            const baseCtx = entry.contextFactory();
            const eventCtx: BotifyEventContext<TPayload> = {
                ...baseCtx,
                eventName,
                payload,
                claim: () => {
                    if (isMonitor) {
                        throw new Error("MONITOR priority handlers are read-only and cannot claim events.");
                    }
                    if (!claimedBy) {
                        claimedBy = entry.moduleId;
                    }
                },
                isClaimed: () => claimedBy !== undefined,
                claimedBy: () => claimedBy,
                stopPropagation: () => {
                    if (isMonitor) {
                        throw new Error("MONITOR priority handlers are read-only and cannot stop propagation.");
                    }
                    propagationStopped = true;
                },
                isPropagationStopped: () => propagationStopped
            };

            try {
                await runWithTimeout(
                    () => Promise.resolve(entry.hook.handle(eventCtx)),
                    this.handlerTimeoutMs,
                    `Module '${entry.moduleId}' timed out handling '${eventName}'.`
                );
                executedModules.push(entry.moduleId);
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                baseCtx.log.error(`Event '${eventName}' handler failed`, err);
                errors.push({ moduleId: entry.moduleId, message });
            }
        }

        return {
            eventName,
            executedModules,
            claimedBy,
            propagationStopped,
            errors
        };
    }
}

async function runWithTimeout<T>(task: () => Promise<T>, timeoutMs: number, message: string): Promise<T> {
    if (timeoutMs <= 0) {
        return task();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            task(),
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error(message)), timeoutMs);
            })
        ]);
    } finally {
        if (timer) {
            clearTimeout(timer);
        }
    }
}
