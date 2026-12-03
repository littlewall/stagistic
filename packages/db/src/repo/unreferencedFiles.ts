import {getUuidv7Timestamp} from '@stagistic/shared';

import * as dbQueries from '../queries';
import type {FileStorage} from '../storage/fileStorage';
import type {GetDb} from './types';

/** Blobs younger than this may belong to a row another tab has not committed yet. */
export const UNREFERENCED_FILE_MIN_AGE_MS = 60 * 60 * 1000;

/**
 * A blob is deleted only after no row has referenced it for this long. A restored
 * backup (or a rollback to a "Before update" backup) leaves the newer state's
 * blobs unreferenced; restoring the safety backup to undo needs them again.
 */
export const UNREFERENCED_FILE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

export interface CollectUnreferencedFilesOptions {
    minAgeMs?: number,
    graceMs?: number,
    now?: number,
}

type FirstSeenUnreferenced = Record<string, number>;

const parseManifest = (text: string | null): FirstSeenUnreferenced => {
    if (text === null) {
        return {};
    }

    try {
        const parsed: unknown = JSON.parse(text);

        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            return {};
        }

        return Object.fromEntries(
            Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])),
        );
    } catch {
        return {};
    }
};

/**
 * Delete blobs no row has referenced for `graceMs`. Mutations never delete a blob
 * of a committed row themselves: with relaxed durability `syncToFs` does not wait
 * for the write, so a reload can bring back a deleted row whose blob is already
 * gone. Collecting at startup, against the state that actually persisted, avoids
 * that. Keys that are not UUIDv7 have no known age and are kept.
 *
 * The time a key was first seen unreferenced is kept in the file storage manifest,
 * not in the database, so replacing the database by a backup does not reset it.
 */
export const createUnreferencedFilesCollector = ({getDb, fileStorage}: {getDb: GetDb, fileStorage: FileStorage}) => {
    return async ({
        minAgeMs = UNREFERENCED_FILE_MIN_AGE_MS,
        graceMs = UNREFERENCED_FILE_GRACE_MS,
        now = Date.now(),
    }: CollectUnreferencedFilesOptions = {}): Promise<number> => {
        const [
            keys,
            referenced,
            manifestText,
        ] = await Promise.all([
            fileStorage.listKeys(),
            getDb().then(db => dbQueries.listReferencedStorageKeys(db)),
            fileStorage.readManifest(),
        ]);
        const previous = parseManifest(manifestText);
        const next: FirstSeenUnreferenced = {};
        const expired: string[] = [];

        for (const key of keys) {
            const createdAt = getUuidv7Timestamp(key);

            if (referenced.has(key) || createdAt === null || now - createdAt < minAgeMs) {
                continue;
            }

            const firstSeen = Math.min(previous[key] ?? now, now);

            if (now - firstSeen >= graceMs) {
                expired.push(key);
            } else {
                next[key] = firstSeen;
            }
        }

        const results = await Promise.allSettled(expired.map(key => fileStorage.delete(key)));

        results.forEach((result, index) => {
            const key = expired[index];

            if (result.status === 'rejected' && key !== undefined) {
                next[key] = Math.min(previous[key] ?? now, now);
            }
        });

        if (JSON.stringify(next) !== JSON.stringify(previous)) {
            await fileStorage.writeManifest(JSON.stringify(next)).catch((error: unknown) => {
                console.error('[files] Failed to save the unreferenced files manifest.', error);
            });
        }

        if (results.some(result => result.status === 'rejected')) {
            console.error('[files] Failed to clean up some unreferenced blobs.');
        }

        return results.filter(result => result.status === 'fulfilled').length;
    };
};
