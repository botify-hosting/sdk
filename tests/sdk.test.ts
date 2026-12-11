import assert from "node:assert/strict";
import test from "node:test";
import {
    BotifyRuntimeHost,
    CommandCollisionError,
    defineModule,
    EventPriority,
    ModuleValidationError,
    ScopedComponentRouter,
    type DiscordClientAdapter,
    type DiscordInteractionLike
} from "../dist/index.js";

test("priority event bus enforces HIGHEST -> NORMAL -> MONITOR order and stops propagation on spam", async () => {
    const executionLog: string[] = [];
    const host = new BotifyRuntimeHost({
        env: { DISCORD_TOKEN: "secret-bot-token", SPAM_MAX_LINKS: "1" }
    });

    const normalModule = defineModule({
        id: "xp-leveling",
        hooks: {
            messageCreate: {
                priority: EventPriority.NORMAL,
                handle: async () => {
                    executionLog.push("xp-leveling");
                }
            }
        }
    });

    const guardModule = defineModule({
        id: "anti-spam-guard",
        env: [{ key: "SPAM_MAX_LINKS" }],
        hooks: {
            messageCreate: {
                priority: EventPriority.HIGHEST,
                handle: async (ctx) => {
                    executionLog.push("anti-spam-guard");
                    const msg = ctx.payload as { content: string };
                    if (msg.content.includes("http://spam")) {
                        ctx.claim("spam");
                        ctx.stopPropagation();
                    }
                }
            }
        }
    });

    const auditObserver = defineModule({
        id: "audit-logger",
        hooks: {
            messageCreate: {
                priority: EventPriority.MONITOR,
                handle: async (ctx) => {
                    executionLog.push(`audit:${ctx.claimedBy() ?? "none"}`);
                }
            }
        }
    });

    // Deliberately register NORMAL first to verify priority sorting, not insertion order
    host.registerModule(normalModule);
    host.registerModule(guardModule);
    host.registerModule(auditObserver);

    const report = await host.emitEvent("messageCreate", { content: "check http://spam.example" });
    assert.deepEqual(executionLog, ["anti-spam-guard", "audit:anti-spam-guard"]);
    assert.equal(report.claimedBy, "anti-spam-guard");
    assert.equal(report.propagationStopped, true);
    assert.deepEqual(report.errors, []);

    executionLog.length = 0;
    const cleanReport = await host.emitEvent("messageCreate", { content: "hello guild" });
    assert.deepEqual(executionLog, ["anti-spam-guard", "xp-leveling", "audit:none"]);
    assert.equal(cleanReport.propagationStopped, false);
});

test("fault isolation: throwing module never crashes or blocks downstream modules", async () => {
    const host = new BotifyRuntimeHost({ logger: () => {} });
    const executed: string[] = [];

    host.registerModule(
        defineModule({
            id: "broken-plugin",
            hooks: {
                messageCreate: {
                    priority: EventPriority.HIGH,
                    handle: async () => {
                        throw new Error("boom in broken plugin");
                    }
                }
            }
        })
    );

    host.registerModule(
        defineModule({
            id: "healthy-plugin",
            hooks: {
                messageCreate: {
                    priority: EventPriority.NORMAL,
                    handle: async () => {
                        executed.push("healthy");
                    }
                }
            }
        })
    );

    const report = await host.emitEvent("messageCreate", {});
    assert.deepEqual(executed, ["healthy"]);
    assert.equal(report.errors.length, 1);
    assert.equal(report.errors[0].moduleId, "broken-plugin");
    assert.equal(report.errors[0].message, "boom in broken plugin");
});

test("scoped component routing prevents cross-module interaction hijacking and enforces replyOnce", async () => {
    const host = new BotifyRuntimeHost();
    const calls: string[] = [];

    host.registerModule(
        defineModule({
            id: "mod-alpha",
            components: [
                {
                    id: "confirm",
                    execute: async (ctx) => {
                        calls.push(`alpha:${ctx.localId}`);
                        await ctx.replyOnce({ content: "first" });
                        await ctx.replyOnce({ content: "duplicate-ignored" });
                    }
                }
            ]
        })
    );

    host.registerModule(
        defineModule({
            id: "mod-beta",
            components: [
                {
                    id: "confirm",
                    execute: async (ctx) => {
                        calls.push(`beta:${ctx.localId}`);
                        await ctx.replyOnce({ content: "beta-reply" });
                    }
                }
            ]
        })
    );

    const replies: unknown[] = [];
    const interaction: DiscordInteractionLike = {
        customId: ScopedComponentRouter.encode("mod-beta", "confirm"),
        async reply(payload) {
            replies.push(payload);
        }
    };

    const handled = await host.handleInteraction(interaction);
    assert.equal(handled, true);
    assert.deepEqual(calls, ["beta:confirm"]);
    assert.equal(replies.length, 1);
    assert.deepEqual(replies[0], { content: "beta-reply" });

    // Verify alpha's replyOnce protects against duplicate replies
    const alphaReplies: unknown[] = [];
    await host.handleInteraction({
        customId: ScopedComponentRouter.encode("mod-alpha", "confirm"),
        async reply(payload) {
            alphaReplies.push(payload);
        }
    });
    assert.equal(alphaReplies.length, 1);
});

test("command registry detects slash command collisions in strict mode and namespaces in namespace mode", async () => {
    const strictHost = new BotifyRuntimeHost({ collisionPolicy: "strict" });
    const modA = defineModule({
        id: "tickets-a",
        commands: [{ name: "ping", description: "Ping A", execute: () => {} }]
    });
    const modB = defineModule({
        id: "tickets-b",
        commands: [{ name: "ping", description: "Ping B", execute: () => {} }]
    });

    strictHost.registerModule(modA);
    assert.throws(() => strictHost.registerModule(modB), CommandCollisionError);

    const nsHost = new BotifyRuntimeHost({ collisionPolicy: "namespace" });
    nsHost.registerModule(modA);
    nsHost.registerModule(modB);
    assert.deepEqual(
        nsHost.getRegisteredCommands().map((c) => c.name),
        ["ping", "tickets-b-ping"]
    );
});

test("env isolation keeps DISCORD_TOKEN hidden from modules while runtime host boots single client with intent union", async () => {
    let loggedInToken: string | undefined;
    let registeredCommands: readonly { name: string; description: string }[] = [];
    const client: DiscordClientAdapter = {
        async login(token) {
            loggedInToken = token;
        },
        on() {},
        async registerCommands(cmds) {
            registeredCommands = cmds;
        }
    };

    const host = new BotifyRuntimeHost({
        client,
        env: {
            DISCORD_TOKEN: "mfa.super-secret-bot-token",
            TICKET_CATEGORY_ID: "1234567890",
            UNRELATED_SECRET: "must-not-be-visible"
        }
    });

    let leakedToken: string | undefined;
    let leakedOther: string | undefined;
    let allowedKey: string | undefined;

    host.registerModule(
        defineModule({
            id: "ticket-system",
            intents: ["Guilds", "GuildMessages"],
            env: [{ key: "TICKET_CATEGORY_ID", required: true }],
            commands: [{ name: "ticket", description: "Open ticket", execute: () => {} }],
            onLoad: (ctx) => {
                leakedToken = ctx.env.get("DISCORD_TOKEN");
                leakedOther = ctx.env.get("UNRELATED_SECRET");
                allowedKey = ctx.env.require("TICKET_CATEGORY_ID");
            }
        })
    );

    host.registerModule(
        defineModule({
            id: "welcome-bot",
            intents: ["Guilds", "GuildMembers"]
        })
    );

    await host.start();
    assert.equal(loggedInToken, "mfa.super-secret-bot-token");
    assert.equal(leakedToken, undefined);
    assert.equal(leakedOther, undefined);
    assert.equal(allowedKey, "1234567890");
    assert.deepEqual(host.getRequiredIntents(), ["Guilds", "GuildMessages", "GuildMembers"]);
    assert.equal(registeredCommands.length, 1);
    assert.equal(registeredCommands[0].name, "ticket");
});

test("defineModule rejects invalid module identifiers and malformed component IDs", () => {
    assert.throws(
        () => defineModule({ id: "Invalid_Upper", commands: [] }),
        ModuleValidationError
    );
    assert.throws(
        () =>
            defineModule({
                id: "valid-mod",
                components: [{ id: "bad:colon", execute: () => {} }]
            }),
        ModuleValidationError
    );
});
