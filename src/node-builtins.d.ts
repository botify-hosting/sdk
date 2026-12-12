declare module "node:fs" {
    export interface Dirent {
        readonly name: string;
        isDirectory(): boolean;
    }
    export function existsSync(path: string): boolean;
    export function readFileSync(path: string, encoding: "utf8"): string;
    export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[];
}

declare module "node:path" {
    export function join(...paths: string[]): string;
    export function resolve(...paths: string[]): string;
}

declare module "node:url" {
    export function pathToFileURL(path: string): { readonly href: string };
}

declare module "node:child_process" {
    export interface ChildProcess {
        readonly stdin: { write(chunk: string): boolean } | null;
        readonly stdout: { on(event: "data", cb: (chunk: { toString(enc?: string): string }) => void): void } | null;
        readonly stderr: { on(event: "data", cb: (chunk: { toString(enc?: string): string }) => void): void } | null;
        on(event: "exit", cb: (code: number | null) => void): void;
        kill(signal?: string): boolean;
    }
    export function spawn(
        command: string,
        args: readonly string[],
        options?: { cwd?: string; env?: Record<string, string | undefined>; stdio?: [string, string, string] }
    ): ChildProcess;
}

