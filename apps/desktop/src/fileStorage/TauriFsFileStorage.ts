import type {FileStorage} from '@stagistic/db';
import {uuidv7} from '@stagistic/shared';
import {
    BaseDirectory,
    exists,
    mkdir,
    readDir,
    readFile,
    remove,
    writeFile,
} from '@tauri-apps/plugin-fs';

const ATTACHMENTS_DIR = 'attachments';

/** Beside the attachments folder, not in it, so it never shows up as a blob key. */
const MANIFEST_PATH = 'unreferenced-files.json';

const pathFor = (key: string): string => `${ATTACHMENTS_DIR}/${key}`;

/*
 * Stores attachment blobs as real files under the app data folder
 * (…/attachments/<uuid>), instead of IndexedDB. Durable, inspectable, and
 * portable alongside the database backups.
 */
export class TauriFsFileStorage implements FileStorage {
    private ready: Promise<void> | null = null;

    private ensureDir(): Promise<void> {
        this.ready ??= mkdir(ATTACHMENTS_DIR, {baseDir: BaseDirectory.AppData, recursive: true});

        return this.ready;
    }

    async save(blob: Blob): Promise<string> {
        await this.ensureDir();

        const key = uuidv7();
        const bytes = new Uint8Array(await blob.arrayBuffer());

        await writeFile(pathFor(key), bytes, {baseDir: BaseDirectory.AppData});

        return key;
    }

    async get(key: string): Promise<Blob | null> {
        if (!await exists(pathFor(key), {baseDir: BaseDirectory.AppData})) {
            return null;
        }

        const bytes = await readFile(pathFor(key), {baseDir: BaseDirectory.AppData});

        return new Blob([bytes]);
    }

    async delete(key: string): Promise<void> {
        if (await exists(pathFor(key), {baseDir: BaseDirectory.AppData})) {
            await remove(pathFor(key), {baseDir: BaseDirectory.AppData});
        }
    }

    async listKeys(): Promise<string[]> {
        await this.ensureDir();

        const entries = await readDir(ATTACHMENTS_DIR, {baseDir: BaseDirectory.AppData});

        return entries.filter(entry => entry.isFile).map(entry => entry.name);
    }

    async readManifest(): Promise<string | null> {
        if (!await exists(MANIFEST_PATH, {baseDir: BaseDirectory.AppData})) {
            return null;
        }

        return new TextDecoder().decode(await readFile(MANIFEST_PATH, {baseDir: BaseDirectory.AppData}));
    }

    async writeManifest(text: string): Promise<void> {
        await writeFile(MANIFEST_PATH, new TextEncoder().encode(text), {baseDir: BaseDirectory.AppData});
    }
}
