import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
    BotifyRuntimeHost,
    adaptDiscordInteraction,
    loadModulesFromDirectory,
    mapIntentNamesToBits,
    normalizeDiscordMessage,
    normalizeDiscordReplyPayload
} from "../dist/index.js";

test("normalizeDiscordReplyPayload translates portable action rows into Discord v10 component JSON", () => {
    const out = normalizeDiscordReplyPayload({
        content: "Leaderboard",
        components: [
            {
                type: "actionRow",
                buttons: [
                    { customId: "mod:xp:refresh", label: "Refresh", style: "primary" },
                    { customId: "mod:xp:delete", label: "Reset", style: "danger", disabled: true }
                ]
            }
        ]
    }) as { content: string; components: { type: number; components: { type: number; style: number; custom_id: string; label: string; disabled: boolean }[] }[] };

    assert.equal(out.content, "Leaderboard");
    assert.equal(out.components.length, 1);
    assert.equal(out.components[0].type, 1);
    assert.equal(out.components[0].components[0].style, 1);
    assert.equal(out.components[0].components[0].custom_id, "mod:xp:refresh");
    assert.equal(out.components[0].components[1].style, 4);
    assert.equal(out.components[0].components[1].disabled, true);
});

test("adaptDiscordInteraction converts portable replies while preserving user and commandName properties", async () => {
    let captured: unknown = null;
    const raw = {
        commandName: "rank",
        user: { id: "u1", username: "Abdelaziz" },
        async reply(payload: unknown) {
            captured = payload;
        }
    };

    const adapted = adaptDiscordInteraction(raw);
    assert.equal(adapted.commandName, "rank");
    assert.equal((adapted as typeof raw).user.username, "Abdelaziz");

    await adapted.reply({
        content: "Rank Card",
        components: [{ type: "actionRow", buttons: [{ customId: "mod:xp:me", label: "Me" }] }]
    });

    const payload = captured as { components: { type: number; components: { custom_id: string }[] }[] };
    assert.equal(payload.components[0].type, 1);
    assert.equal(payload.components[0].components[0].custom_id, "mod:xp:me");
});

test("normalizeDiscordMessage extracts portable message fields safely with defaults", () => {
    const normalized = normalizeDiscordMessage({
        author: { id: "42", username: "Zizo", bot: false },
        content: "hello",
        channelId: "ch1",
        guildId: "g1"
    });
    assert.equal(normalized.authorId, "42");
    assert.equal(normalized.authorUsername, "Zizo");
    assert.equal(normalized.authorIsBot, false);
    assert.equal(normalized.guildId, "g1");

    const empty = normalizeDiscordMessage({});
    assert.equal(empty.authorId, "");
    assert.equal(empty.authorUsername, "Member");
    assert.equal(empty.authorIsBot, false);
});

test("mapIntentNamesToBits deduplicates known intents and ignores unknown names", () => {
    const bits = mapIntentNamesToBits(["Guilds", "GuildMessages", "Guilds", "UnknownIntent"], {
        Guilds: 1,
        GuildMessages: 512
    });
    assert.deepEqual(bits, [1, 512]);
});

test("loadModulesFromDirectory returns empty list for missing directory and blocks path traversal entries", async () => {
    const host = new BotifyRuntimeHost();
    const missing = await loadModulesFromDirectory(host, join(tmpdir(), "non-existent-botify-dir-999999"));
    assert.deepEqual(missing, []);

    const tempRoot = mkdtempSync(join(tmpdir(), "botify-loader-test-"));
    try {
        const evilDir = join(tempRoot, "evil-mod");
        mkdirSync(evilDir, { recursive: true });
        writeFileSync(
            join(evilDir, "botify-module.json"),
            JSON.stringify({ schemaVersion: 1, name: "evil-mod", version: "1.0.0", main: "../../outside.js" })
        );

        const loaded = await loadModulesFromDirectory(host, tempRoot);
        assert.deepEqual(loaded, []);
    } finally {
        rmSync(tempRoot, { recursive: true, force: true });
    }
});
