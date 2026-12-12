import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
/**
 * Discovers and registers Marketplace modules mounted into {@code BOTIFY_MODULES_DIR}
 * (default {@code process.env.BOTIFY_MODULES_DIR}). Fault-isolated per module so one
 * invalid module cannot crash the host bot.
 */
export async function loadModulesFromDirectory(host, directory) {
    const procEnv = globalThis.process?.env;
    const rootDir = (directory ?? procEnv?.BOTIFY_MODULES_DIR ?? "").trim();
    if (!rootDir || !existsSync(rootDir)) {
        return [];
    }
    const candidates = discoverModuleDirs(rootDir);
    const loaded = [];
    for (const candidate of candidates) {
        try {
            const manifestPath = join(candidate.dir, "botify-module.json");
            let manifest;
            if (existsSync(manifestPath)) {
                manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
            }
            const mainRel = manifest?.main ?? candidate.main ?? "src/index.js";
            const entryAbs = resolve(candidate.dir, mainRel);
            const rootAbs = resolve(candidate.dir);
            if (!entryAbs.startsWith(rootAbs)) {
                console.error(`[botify-sdk] Refusing to load module outside its directory: ${candidate.dir}`);
                continue;
            }
            const imported = (await import(pathToFileURL(entryAbs).href));
            const definition = imported.default ?? imported.module;
            if (!definition || typeof definition !== "object" || !definition.id) {
                console.error(`[botify-sdk] Module entry '${entryAbs}' did not export a defineModule(...) default export.`);
                continue;
            }
            host.registerModule(definition, manifest);
            loaded.push({
                id: definition.id,
                name: manifest?.name ?? definition.id,
                version: manifest?.version ?? candidate.version ?? "1.0.0",
                directory: candidate.dir,
                main: mainRel
            });
            console.log(`[botify-sdk] Loaded attached module '${definition.id}' (${manifest?.version ?? candidate.version ?? "1.0.0"})`);
        }
        catch (err) {
            console.error(`[botify-sdk] Failed to load module from '${candidate.dir}':`, err);
        }
    }
    return loaded;
}
function discoverModuleDirs(rootDir) {
    const indexPath = join(rootDir, "modules.json");
    if (existsSync(indexPath)) {
        try {
            const parsed = JSON.parse(readFileSync(indexPath, "utf8"));
            if (Array.isArray(parsed)) {
                return parsed
                    .map((entry) => ({
                    dir: entry.dir ? resolve(entry.dir) : join(rootDir, entry.name),
                    main: entry.main,
                    version: entry.version
                }))
                    .filter((item) => existsSync(item.dir));
            }
        }
        catch (err) {
            console.warn("[botify-sdk] Could not parse modules.json; falling back to directory scan.", err);
        }
    }
    const entries = readdirSync(rootDir, { withFileTypes: true });
    return entries
        .filter((e) => e.isDirectory())
        .map((e) => ({ dir: join(rootDir, e.name) }))
        .filter((item) => existsSync(join(item.dir, "botify-module.json")));
}
