import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";

const sdkEntryUrl = pathToFileURL(resolvePath(process.cwd(), "lib/botify-sdk/index.js")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@botify/sdk") {
    return { url: sdkEntryUrl, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
