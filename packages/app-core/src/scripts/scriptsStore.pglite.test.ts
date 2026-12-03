import {createLocalPgliteRepository, InMemoryFileStorage} from '@stagistic/db';
import {createLiveTestDb, loadMigratedDataDir} from '@stagistic/db/testing';
import {
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {createScriptsStore} from './scriptsStore';

/*
 * The store on a real PGlite repository. Fake repositories echo what the store sends; the real one
 * decides part of a row itself (a copy starts without the source's subtitle), and a save it stores
 * differently is never confirmed and times out after 2 s.
 */
beforeAll(async () => {
    await loadMigratedDataDir();
});

const clients: Array<{close: () => Promise<void>}> = [];

afterEach(async () => {
    await Promise.all(clients.splice(0).map(client => client.close()));
});

const setup = async () => {
    const {db, client} = await createLiveTestDb();

    clients.push(client);

    const repository = createLocalPgliteRepository({
        getLocalDb: () => Promise.resolve(db),
        syncToFs: () => Promise.resolve(),
        fileStorage: new InMemoryFileStorage(),
    });
    const store = createScriptsStore(repository);

    await store.scriptsStore.init();

    return store;
};

describe('scripts store on a real repository', () => {
    it('confirms a duplicate of a script that has a subtitle', async () => {
        const {
            scriptsStore,
            scriptsCollection,
            scriptsStatus,
        } = await setup();
        const sourceId = await scriptsStore.createScript('Source');

        await scriptsStore.renameScript(sourceId, {title: 'Source', subtitle: 'Act One'});

        const startedAt = Date.now();
        const copyId = await scriptsStore.duplicateScript(sourceId, {
            title: 'Copy',
            copySettings: true,
            copyAttributes: true,
        });

        expect(Date.now() - startedAt).toBeLessThan(1_500);
        expect(scriptsCollection.get(copyId)).toMatchObject({title: 'Copy', subtitle: null});
        expect(scriptsCollection.get(sourceId)?.subtitle).toBe('Act One');
        expect(scriptsStatus.getSnapshot().mutations).toEqual([]);
    });
});
