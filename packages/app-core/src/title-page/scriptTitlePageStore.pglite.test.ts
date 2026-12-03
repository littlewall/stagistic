import {createLocalPgliteRepository, InMemoryFileStorage} from '@stagistic/db';
import {createLiveTestDb, loadMigratedDataDir} from '@stagistic/db/testing';
import {
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {getScriptEditorSettingsStore} from '../editor-settings/scriptEditorSettingsStore';
import {getScriptTitlePageStore} from './scriptTitlePageStore';

/*
 * The title page and editor settings stores on a real PGlite repository. A save the repository
 * stores differently from what the store sent (trimmed subtitle, dropped empty field, no record for
 * empty settings, no template as null) is never confirmed and times out after 2 s.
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
    const scriptId = await repository.createScript('Script');

    return {repository, scriptId};
};

const withinTimeout = async (save: () => Promise<void>) => {
    const startedAt = Date.now();

    await save();
    expect(Date.now() - startedAt).toBeLessThan(1_500);
};

describe('title page store on a real repository', () => {
    it('confirms a subtitle that ends in a space', async () => {
        const {repository, scriptId} = await setup();
        const store = getScriptTitlePageStore(repository, scriptId);

        await store.collection.preload();
        await withinTimeout(() => store.save({subtitle: 'Act '}));

        expect(store.collection.get(scriptId)?.settings.subtitle).toBe('Act');
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });

    it('confirms a save that clears a text field', async () => {
        const {repository, scriptId} = await setup();
        const store = getScriptTitlePageStore(repository, scriptId);

        await store.collection.preload();
        await withinTimeout(() => store.save({contact: 'anna@example.com', source: 'A novel'}));
        await withinTimeout(() => store.save({contact: '', source: 'A novel'}));

        expect(store.collection.get(scriptId)?.settings).toEqual({source: 'A novel'});
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });

    it('confirms a save that removes every credit row', async () => {
        const {repository, scriptId} = await setup();
        const store = getScriptTitlePageStore(repository, scriptId);

        await store.collection.preload();
        await withinTimeout(() => store.save({contact: 'a', credits: [{credit: 'Written by', authors: ['Anna']}]}));
        await withinTimeout(() => store.save({contact: 'a', credits: []}));

        expect(store.collection.get(scriptId)?.settings).toEqual({contact: 'a'});
    });

    it('removes the record when a save leaves nothing to store', async () => {
        const {repository, scriptId} = await setup();
        const store = getScriptTitlePageStore(repository, scriptId);

        await store.collection.preload();
        await withinTimeout(() => store.save({contact: 'a'}));
        await withinTimeout(() => store.save({contact: ''}));

        expect(store.collection.has(scriptId)).toBe(false);
    });
});

describe('editor settings store on a real repository', () => {
    it('confirms the first settings save on a script without settings', async () => {
        const {repository, scriptId} = await setup();
        const store = getScriptEditorSettingsStore(repository, scriptId);

        await store.collection.preload();
        await withinTimeout(() => store.save({visual: {characterDecoration: 'underline-tint'}}));

        expect(store.collection.get(scriptId)?.settings).toEqual({visual: {characterDecoration: 'underline-tint'}});
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });
});
