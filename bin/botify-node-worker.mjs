#!/usr/bin/env node
/**
 * Botify Node.js Polyglot Module Worker (NDJSON stdin/stdout).
 * Allows Python and Java bots to run any @botify/sdk Node.js module
 * inside an isolated subprocess with zero access to DISCORD_TOKEN.
 */
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { register } from "node:module";
import { BotifyRuntimeHost } from "../dist/index.js";

const entryArg = process.argv[2];
if (!entryArg) {
  console.error("Usage: botify-node-worker <path-to-module-entry.js>");
  process.exit(1);
}

// Resolve "@botify/sdk" imports from the target module directly to this SDK's dist/index.js
const sdkDistUrl = new URL("../dist/index.js", import.meta.url).href;
const hookCode = `export async function resolve(s, c, n) { return s === "@botify/sdk" ? { url: ${JSON.stringify(sdkDistUrl)}, shortCircuit: true } : n(s, c); }`;
register(`data:text/javascript;base64,${Buffer.from(hookCode).toString("base64")}`);

const modNamespace = await import(pathToFileURL(resolve(entryArg)).href);
const definition = modNamespace.default ?? modNamespace.module;
if (!definition || !definition.id) {
  console.error("Module did not export a valid defineModule(...) object.");
  process.exit(1);
}

const host = new BotifyRuntimeHost({
  env: process.env,
  logger: (level, moduleId, message, detail) => {
    console.error(`[${level}][${moduleId}] ${message}`, detail ?? "");
  }
});
host.registerModule(definition);

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params = {} } = req;
  try {
    if (method === "describe") {
      const hooks = {};
      for (const [eventName, hook] of Object.entries(definition.hooks ?? {})) {
        hooks[eventName] = { priority: hook.priority ?? 50 };
      }
      send({
        id,
        ok: true,
        result: {
          id: definition.id,
          intents: definition.intents ?? [],
          commands: (definition.commands ?? []).map((c) => ({ name: c.name, description: c.description })),
          components: (definition.components ?? []).map((c) => ({ id: c.id })),
          hooks
        }
      });
    } else if (method === "onLoad") {
      await host.start();
      send({ id, ok: true, result: {} });
    } else if (method === "onReady") {
      send({ id, ok: true, result: {} });
    } else if (method === "onUnload") {
      await host.stop();
      send({ id, ok: true, result: {} });
    } else if (method === "command") {
      let capturedReply;
      await host.handleInteraction({
        commandName: params.name,
        user: params.interaction?.user,
        reply: async (payload) => {
          capturedReply = payload;
        }
      });
      send({ id, ok: true, result: { reply: capturedReply } });
    } else if (method === "component") {
      let capturedReply;
      await host.handleInteraction({
        customId: `mod:${definition.id}:${params.localId}`,
        user: params.interaction?.user,
        reply: async (payload) => {
          capturedReply = payload;
        }
      });
      send({ id, ok: true, result: { reply: capturedReply } });
    } else if (method === "event") {
      const report = await host.emitEvent(params.eventName, params.payload);
      send({
        id,
        ok: true,
        result: {
          claim: Boolean(report.claimedBy),
          stopPropagation: report.propagationStopped
        }
      });
    } else {
      send({ id, ok: false, error: `Unknown RPC method: ${method}` });
    }
  } catch (err) {
    send({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
