import { spawn, type ChildProcess } from "node:child_process";
import type {
    BotifyModuleDefinition,
    BotifyModuleManifest,
    EventPriorityLevel
} from "./types.js";
import { EventPriority } from "./types.js";

interface RpcResponse {
    readonly id: number;
    readonly ok: boolean;
    readonly result?: Record<string, unknown>;
    readonly error?: string;
}

interface ModuleDescribeResult {
    readonly id: string;
    readonly intents?: readonly string[];
    readonly commands?: readonly { readonly name: string; readonly description?: string }[];
    readonly components?: readonly { readonly id: string }[];
    readonly hooks?: Readonly<Record<string, { readonly priority?: EventPriorityLevel }>>;
}

/**
 * Polyglot NDJSON subprocess bridge: runs a Python or Java Marketplace module inside
 * an isolated child process with ZERO access to DISCORD_TOKEN, forwarding events,
 * slash commands, and scoped component clicks over newline-delimited JSON.
 */
export async function loadPolyglotSubprocessModule(
    moduleDir: string,
    entryPath: string,
    runtime: "python" | "java",
    manifest?: BotifyModuleManifest
): Promise<BotifyModuleDefinition> {
    const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
    const childEnv: Record<string, string | undefined> = {
        PATH: procEnv.PATH,
        HOME: procEnv.HOME ?? "/tmp",
        TMPDIR: procEnv.TMPDIR ?? "/tmp",
        PYTHONPATH: procEnv.PYTHONPATH,
        SYSTEMROOT: procEnv.SYSTEMROOT ?? procEnv.SystemRoot
    };

    // Strict token isolation: only forward env keys explicitly declared in manifest, never DISCORD_TOKEN.
    for (const spec of manifest?.env ?? []) {
        if (spec.key !== "DISCORD_TOKEN" && procEnv[spec.key] !== undefined) {
            childEnv[spec.key] = procEnv[spec.key];
        }
    }

    const command = runtime === "python" ? "python3" : "java";
    const args =
        runtime === "python"
            ? ["-u", "-m", "botify_sdk.worker", entryPath]
            : ["-cp", entryPath, "com.botify.sdk.BotifyModuleWorkerMain"];

    const child: ChildProcess = spawn(command, args, {
        cwd: moduleDir,
        env: childEnv,
        stdio: ["pipe", "pipe", "pipe"]
    });

    let nextId = 1;
    const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    let buffer = "";

    child.stdout?.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let idx: number;
        while ((idx = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            try {
                const msg = JSON.parse(line) as RpcResponse;
                const slot = pending.get(msg.id);
                if (slot) {
                    pending.delete(msg.id);
                    if (msg.ok) slot.resolve(msg.result ?? {});
                    else slot.reject(new Error(msg.error ?? "Polyglot module error"));
                }
            } catch {
                // Ignore non-JSON stdout noise from child process
            }
        }
    });

    child.stderr?.on("data", (chunk) => {
        console.error(`[botify-sdk][polyglot:${manifest?.name ?? runtime}]`, chunk.toString("utf8").trim());
    });

    child.on("exit", (code) => {
        for (const [id, slot] of pending.entries()) {
            pending.delete(id);
            slot.reject(new Error(`Polyglot module worker exited with code ${code ?? "unknown"}`));
        }
    });

    const call = (method: string, params: Record<string, unknown> = {}, timeoutMs = 5_000): Promise<Record<string, unknown>> =>
        new Promise((resolve, reject) => {
            const id = nextId++;
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Polyglot module RPC '${method}' timed out after ${timeoutMs}ms`));
            }, timeoutMs);
            pending.set(id, {
                resolve: (val) => {
                    clearTimeout(timer);
                    resolve(val);
                },
                reject: (err) => {
                    clearTimeout(timer);
                    reject(err);
                }
            });
            child.stdin?.write(JSON.stringify({ id, method, params }) + "\n");
        });

    const described = (await call("describe")) as unknown as ModuleDescribeResult;
    const moduleId = described.id || manifest?.name || "polyglot-module";

    const hooks: Record<string, { priority: EventPriorityLevel; handle: (ctx: { eventName: string; payload: unknown; isClaimed: () => boolean; claim: (r?: string) => void; stopPropagation: () => void }) => Promise<void> }> = {};
    for (const [eventName, spec] of Object.entries(described.hooks ?? {})) {
        hooks[eventName] = {
            priority: spec.priority ?? EventPriority.NORMAL,
            async handle(ctx) {
                const res = await call("event", {
                    eventName: ctx.eventName,
                    payload: ctx.payload,
                    claimed: ctx.isClaimed()
                });
                if (res.claim === true) ctx.claim(typeof res.claimReason === "string" ? res.claimReason : undefined);
                if (res.stopPropagation === true) ctx.stopPropagation();
            }
        };
    }

    return {
        id: moduleId,
        intents: described.intents ?? manifest?.intents ?? [],
        env: manifest?.env ?? [],
        commands: (described.commands ?? []).map((cmd) => ({
            name: cmd.name,
            description: cmd.description ?? "Botify add-on command",
            async execute(ctx) {
                const interaction = ctx.interaction as { user?: { id?: string; username?: string }; commandName?: string };
                const res = await call("command", {
                    name: cmd.name,
                    interaction: {
                        commandName: interaction?.commandName ?? cmd.name,
                        user: interaction?.user ? { id: interaction.user.id, username: interaction.user.username } : undefined
                    }
                });
                const reply = res.reply as string | Record<string, unknown> | undefined;
                if (reply !== undefined) {
                    await ctx.replyOnce(reply);
                }
            }
        })),
        components: (described.components ?? []).map((comp) => ({
            id: comp.id,
            async execute(ctx) {
                const interaction = ctx.interaction as { user?: { id?: string; username?: string }; customId?: string };
                const res = await call("component", {
                    localId: ctx.localId,
                    interaction: {
                        customId: interaction?.customId,
                        user: interaction?.user ? { id: interaction.user.id, username: interaction.user.username } : undefined
                    }
                });
                const reply = res.reply as string | Record<string, unknown> | undefined;
                if (reply !== undefined) {
                    await ctx.replyOnce(reply);
                }
            }
        })),
        hooks,
        async onLoad() {
            await call("onLoad");
        },
        async onReady() {
            await call("onReady");
        },
        async onUnload() {
            await call("onUnload").catch(() => {});
            child.kill("SIGTERM");
        }
    };
}
