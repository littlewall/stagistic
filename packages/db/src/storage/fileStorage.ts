import {uuidv7} from '@stagistic/shared';

export interface FileStorage {
    save(blob: Blob): Promise<string>,
    get(key: string): Promise<Blob | null>,
    delete(key: string): Promise<void>,
    /** Every stored key; used to collect blobs no row references any more. */
    listKeys(): Promise<string[]>,
    /**
     * Text of the unreferenced-files manifest (when each key was first seen unreferenced), or null.
     * It lives beside the blobs, not in the database, so a database restore does not reset it.
     * Never part of `listKeys`.
     */
    readManifest(): Promise<string | null>,
    writeManifest(text: string): Promise<void>,
}

export class InMemoryFileStorage implements FileStorage {
    private readonly blobs = new Map<string, Blob>();

    private manifest: string | null = null;

    save(blob: Blob): Promise<string> {
        const key = uuidv7();

        this.blobs.set(key, blob);

        return Promise.resolve(key);
    }

    get(key: string): Promise<Blob | null> {
        return Promise.resolve(this.blobs.get(key) ?? null);
    }

    delete(key: string): Promise<void> {
        this.blobs.delete(key);

        return Promise.resolve();
    }

    listKeys(): Promise<string[]> {
        return Promise.resolve([...this.blobs.keys()]);
    }

    readManifest(): Promise<string | null> {
        return Promise.resolve(this.manifest);
    }

    writeManifest(text: string): Promise<void> {
        this.manifest = text;

        return Promise.resolve();
    }
}
