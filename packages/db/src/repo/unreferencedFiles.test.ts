import {getUuidv7Timestamp, requireValue} from '@stagistic/shared';
import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {dbSchema} from '../schema';
import {InMemoryFileStorage} from '../storage/fileStorage';
import {createTestDb, seedScript} from '../testing/createTestDb';
import {createLocalPgliteRepository} from './createLocalPgliteRepository';
import {UNREFERENCED_FILE_GRACE_MS, UNREFERENCED_FILE_MIN_AGE_MS} from './unreferencedFiles';

const SCRIPT_ID = 'script-1';

const setup = async () => {
    const {db} = await createTestDb();
    const fileStorage = new InMemoryFileStorage();
    const repository = createLocalPgliteRepository({
        getLocalDb: () => Promise.resolve(db),
        syncToFs: () => Promise.resolve(),
        fileStorage,
    });

    await seedScript(db, SCRIPT_ID);

    const snapshot = requireValue(await repository.createScriptSnapshot(SCRIPT_ID, {
        id: repository.allocateScriptSnapshotId(),
        kind: 'draft',
        payload: new Blob(['payload']),
        documentSchemaVersion: 1,
        summaryMetadata: null,
        attachmentStorageKeys: [],
    }));

    return {
        db,
        fileStorage,
        repository,
        snapshot,
    };
};

describe('collectUnreferencedFiles', () => {
    it('keeps blobs a row references and deletes the rest', async () => {
        const {
            fileStorage,
            repository,
            snapshot,
        } = await setup();
        const orphanKey = await fileStorage.save(new Blob(['orphan']));

        expect(await repository.collectUnreferencedFiles({minAgeMs: 0, graceMs: 0})).toBe(1);
        expect(await fileStorage.get(orphanKey)).toBeNull();
        expect(await fileStorage.get(snapshot.payloadStorageKey)).not.toBeNull();
    });

    it('keeps young blobs another tab may not have committed yet', async () => {
        const {fileStorage, repository} = await setup();
        const orphanKey = await fileStorage.save(new Blob(['orphan']));
        const savedAt = requireValue(getUuidv7Timestamp(orphanKey));

        expect(await repository.collectUnreferencedFiles({now: savedAt + UNREFERENCED_FILE_MIN_AGE_MS - 1, graceMs: 0})).toBe(0);
        expect(await fileStorage.get(orphanKey)).not.toBeNull();

        expect(await repository.collectUnreferencedFiles({now: savedAt + UNREFERENCED_FILE_MIN_AGE_MS, graceMs: 0})).toBe(1);
        expect(await fileStorage.get(orphanKey)).toBeNull();
    });

    it('keeps the payload of a deleted snapshot until collection', async () => {
        const {
            fileStorage,
            repository,
            snapshot,
        } = await setup();

        await repository.deleteScriptSnapshot(SCRIPT_ID, snapshot.id);

        expect(await fileStorage.get(snapshot.payloadStorageKey)).not.toBeNull();
    });

    describe('grace period', () => {
        const DAY_MS = 24 * 60 * 60 * 1000;

        it('keeps an unreferenced blob on day 1 and deletes it after the grace period', async () => {
            const {fileStorage, repository} = await setup();
            const orphanKey = await fileStorage.save(new Blob(['orphan']));
            const firstSeen = requireValue(getUuidv7Timestamp(orphanKey)) + UNREFERENCED_FILE_MIN_AGE_MS;

            expect(await repository.collectUnreferencedFiles({now: firstSeen})).toBe(0);
            expect(await repository.collectUnreferencedFiles({now: firstSeen + DAY_MS})).toBe(0);
            expect(await repository.collectUnreferencedFiles({now: firstSeen + UNREFERENCED_FILE_GRACE_MS - 1})).toBe(0);
            expect(await fileStorage.get(orphanKey)).not.toBeNull();

            expect(await repository.collectUnreferencedFiles({now: firstSeen + UNREFERENCED_FILE_GRACE_MS})).toBe(1);
            expect(await fileStorage.get(orphanKey)).toBeNull();
        });

        it('measures the grace period from the first time the key was seen unreferenced', async () => {
            const {fileStorage, repository} = await setup();
            const orphanKey = await fileStorage.save(new Blob(['orphan']));
            const created = requireValue(getUuidv7Timestamp(orphanKey));

            // Old blob, first collected 20 days after creation: it still waits the full grace period.
            const firstSeen = created + 20 * DAY_MS;

            expect(await repository.collectUnreferencedFiles({now: firstSeen})).toBe(0);
            expect(await repository.collectUnreferencedFiles({now: firstSeen + UNREFERENCED_FILE_GRACE_MS - 1})).toBe(0);
            expect(await repository.collectUnreferencedFiles({now: firstSeen + UNREFERENCED_FILE_GRACE_MS})).toBe(1);
        });

        it('keeps a re-referenced blob and drops its record', async () => {
            const {
                db,
                fileStorage,
                repository,
                snapshot,
            } = await setup();
            const created = requireValue(getUuidv7Timestamp(snapshot.payloadStorageKey));
            const firstSeen = created + UNREFERENCED_FILE_MIN_AGE_MS;
            const [row] = await db.select().from(dbSchema.scriptSnapshots);

            await db.delete(dbSchema.scriptSnapshots);
            expect(await repository.collectUnreferencedFiles({now: firstSeen})).toBe(0);
            expect(await fileStorage.readManifest()).toContain(snapshot.payloadStorageKey);

            await db.insert(dbSchema.scriptSnapshots).values(requireValue(row));
            expect(await repository.collectUnreferencedFiles({now: firstSeen + DAY_MS})).toBe(0);
            expect(await fileStorage.readManifest()).not.toContain(snapshot.payloadStorageKey);

            // Unreferenced again later: the grace period starts over.
            await db.delete(dbSchema.scriptSnapshots);

            const secondSeen = firstSeen + UNREFERENCED_FILE_GRACE_MS;

            expect(await repository.collectUnreferencedFiles({now: secondSeen})).toBe(0);
            expect(await fileStorage.get(snapshot.payloadStorageKey)).not.toBeNull();
        });

        it('keeps the files of a restored-then-undone database', async () => {
            const {
                db,
                fileStorage,
                repository,
                snapshot,
            } = await setup();
            const created = requireValue(getUuidv7Timestamp(snapshot.payloadStorageKey));
            const [row] = await db.select().from(dbSchema.scriptSnapshots);
            let now = created + 2 * DAY_MS;

            // Newer state running: the file is referenced.
            expect(await repository.collectUnreferencedFiles({now})).toBe(0);

            // Older backup restored: rows are gone, the app starts and collects.
            await db.delete(dbSchema.scriptSnapshots);
            now += DAY_MS;
            expect(await repository.collectUnreferencedFiles({now})).toBe(0);

            // Safety backup restored to undo: rows are back.
            await db.insert(dbSchema.scriptSnapshots).values(requireValue(row));
            now += DAY_MS;
            expect(await repository.collectUnreferencedFiles({now})).toBe(0);
            expect(await fileStorage.get(snapshot.payloadStorageKey)).not.toBeNull();
        });

        it('keeps the manifest out of the stored keys and forgets keys that vanished', async () => {
            const {fileStorage, repository} = await setup();
            const orphanKey = await fileStorage.save(new Blob(['orphan']));
            const firstSeen = requireValue(getUuidv7Timestamp(orphanKey)) + UNREFERENCED_FILE_MIN_AGE_MS;

            await repository.collectUnreferencedFiles({now: firstSeen});
            expect(await fileStorage.listKeys()).not.toContain('unreferenced-files');

            await fileStorage.delete(orphanKey);
            await repository.collectUnreferencedFiles({now: firstSeen + DAY_MS});
            expect(await fileStorage.readManifest()).not.toContain(orphanKey);
        });
    });
});
