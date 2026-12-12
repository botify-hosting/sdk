import type { DiscordInteractionLike, GatewayIntentName } from "./types.js";

interface PortableButtonSpec {
    readonly customId: string;
    readonly label: string;
    readonly style?: number | "primary" | "secondary" | "success" | "danger";
    readonly disabled?: boolean;
}

interface PortableActionRowSpec {
    readonly type: "actionRow";
    readonly buttons: readonly PortableButtonSpec[];
}

function resolveButtonStyle(style?: PortableButtonSpec["style"]): number {
    if (typeof style === "number") return style;
    switch (style) {
        case "primary":
            return 1;
        case "success":
            return 3;
        case "danger":
            return 4;
        case "secondary":
        default:
            return 2;
    }
}

/**
 * Translates portable `@botify/sdk` reply payloads (including `{ type: "actionRow", buttons: [...] }`)
 * into Discord API v10 component JSON accepted directly by `discord.js` v14.
 */
export function normalizeDiscordReplyPayload(
    payload: string | Record<string, unknown>
): string | Record<string, unknown> {
    if (typeof payload === "string" || !payload || typeof payload !== "object") {
        return payload;
    }
    const rawComponents = payload.components;
    if (!Array.isArray(rawComponents)) {
        return payload;
    }
    const converted = rawComponents.map((row) => {
        if (row && typeof row === "object" && (row as PortableActionRowSpec).type === "actionRow") {
            const portable = row as PortableActionRowSpec;
            return {
                type: 1, // ActionRow
                components: (portable.buttons ?? []).map((btn) => ({
                    type: 2, // Button
                    style: resolveButtonStyle(btn.style),
                    custom_id: btn.customId,
                    label: btn.label,
                    disabled: Boolean(btn.disabled)
                }))
            };
        }
        return row;
    });
    return { ...payload, components: converted };
}

/**
 * Wraps a `discord.js` interaction so modules using `ctx.replyOnce(...)` get portable
 * component conversion while retaining access to `interaction.user`, `interaction.options`, etc.
 */
export function adaptDiscordInteraction<T extends DiscordInteractionLike>(raw: T): T {
    return new Proxy(raw, {
        get(target, prop, receiver) {
            if (prop === "reply") {
                return (payload: string | Record<string, unknown>) =>
                    target.reply(normalizeDiscordReplyPayload(payload));
            }
            if (prop === "followUp" && typeof target.followUp === "function") {
                return (payload: string | Record<string, unknown>) =>
                    target.followUp!(normalizeDiscordReplyPayload(payload));
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
}

export interface NormalizedMessagePayload {
    readonly authorId: string;
    readonly authorUsername: string;
    readonly authorIsBot: boolean;
    readonly content: string;
    readonly channelId: string;
    readonly guildId: string | null;
    readonly raw: unknown;
}

/**
 * Normalizes a `discord.js` Message object into the portable payload expected by SDK event hooks.
 */
export function normalizeDiscordMessage(raw: {
    readonly author?: { readonly id?: string; readonly username?: string; readonly bot?: boolean };
    readonly content?: string;
    readonly channelId?: string;
    readonly guildId?: string | null;
}): NormalizedMessagePayload {
    return {
        authorId: raw?.author?.id ?? "",
        authorUsername: raw?.author?.username ?? "Member",
        authorIsBot: Boolean(raw?.author?.bot),
        content: raw?.content ?? "",
        channelId: raw?.channelId ?? "",
        guildId: raw?.guildId ?? null,
        raw
    };
}

/**
 * Resolves SDK intent names (e.g. `"Guilds"`, `"GuildMessages"`) against `discord.js` `GatewayIntentBits`.
 */
export function mapIntentNamesToBits(
    intentNames: readonly GatewayIntentName[],
    gatewayIntentBits: Readonly<Record<string, number>>
): number[] {
    const bits = new Set<number>();
    for (const name of intentNames) {
        const bit = gatewayIntentBits[name];
        if (typeof bit === "number") {
            bits.add(bit);
        }
    }
    return Array.from(bits);
}
