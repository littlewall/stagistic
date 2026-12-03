import {
    createInMemoryReactiveQuerySource,
    type ScriptRepository,
    type ScriptTitlePageRecord,
} from '@stagistic/db';
import type {TitlePageSettings} from '@stagistic/script';
import {
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';

import {getScriptTitlePageStore, titlePageSettingsEqual} from './scriptTitlePageStore';

/*
 * A source that stores like the repository (writeTitlePageFieldsTx): an empty text field is
 * not stored, and a title page without any stored value has no record.
 */
const createRepository = (initial: TitlePageSettings | null) => {
    const source = createInMemoryReactiveQuerySource<ScriptTitlePageRecord>(initial ? [{scriptId: 'script-1', settings: initial}] : []);
    const saveTitlePage = vi.fn((scriptId: string, settings: TitlePageSettings) => {
        const stored = Object.fromEntries(Object.entries({
            ...settings,
            subtitle: settings.subtitle?.trim(),
            credits: settings.credits?.length ? settings.credits : undefined,
        }).filter(([, value]) => value !== '' && value !== undefined));

        source.emit(Object.keys(stored).length > 0 ? [{scriptId, settings: stored}] : []);

        return Promise.resolve();
    });
    const deleteTitlePage = vi.fn(() => {
        source.emit([]);

        return Promise.resolve();
    });
    const repository = {
        getScriptTitlePageSource: () => source,
        saveTitlePage,
        deleteTitlePage,
    } as unknown as ScriptRepository;

    return {
        repository,
        source,
        saveTitlePage,
        deleteTitlePage,
    };
};

describe('script title page store', () => {
    it('confirms a save that clears a text field', async () => {
        const {repository, source} = createRepository({contact: 'anna@example.com', source: 'A novel'});
        const store = getScriptTitlePageStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({contact: '', source: 'A novel'});

        expect(await source.read()).toEqual([{scriptId: 'script-1', settings: {source: 'A novel'}}]);
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });

    it('confirms a subtitle that ends in a space (the repository trims it)', async () => {
        const {repository, source} = createRepository(null);
        const store = getScriptTitlePageStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({subtitle: 'Act '});

        expect(await source.read()).toEqual([{scriptId: 'script-1', settings: {subtitle: 'Act'}}]);
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });

    it('confirms a save that removes every credit row', async () => {
        const {repository, source} = createRepository({
            contact: 'anna@example.com',
            credits: [{credit: 'Written by', authors: ['Anna']}],
        });
        const store = getScriptTitlePageStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({contact: 'anna@example.com', credits: []});

        expect(await source.read()).toEqual([{scriptId: 'script-1', settings: {contact: 'anna@example.com'}}]);
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });

    it('removes the record when a save leaves nothing to store', async () => {
        const {
            repository,
            source,
            deleteTitlePage,
        } = createRepository({contact: 'anna@example.com'});
        const store = getScriptTitlePageStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({contact: ''});

        expect(deleteTitlePage).toHaveBeenCalledOnce();
        expect(await source.read()).toEqual([]);
        expect(store.collection.has('script-1')).toBe(false);
    });

    it('writes nothing when there is no record and nothing to store', async () => {
        const {
            repository,
            saveTitlePage,
            deleteTitlePage,
        } = createRepository(null);
        const store = getScriptTitlePageStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({contact: ''});

        expect(saveTitlePage).not.toHaveBeenCalled();
        expect(deleteTitlePage).not.toHaveBeenCalled();
    });
});

describe('titlePageSettingsEqual', () => {
    it('ignores whitespace around the subtitle, empty fields and an empty credit list', () => {
        expect(titlePageSettingsEqual({
            subtitle: 'Act ',
            contact: '',
            credits: [],
        }, {subtitle: 'Act'})).toBe(true);
        expect(titlePageSettingsEqual({subtitle: ' '}, {})).toBe(true);
    });

    it('tells apart values that would be stored differently', () => {
        expect(titlePageSettingsEqual({subtitle: 'Act One'}, {subtitle: 'ActOne'})).toBe(false);
        expect(titlePageSettingsEqual({contact: 'a'}, {})).toBe(false);
    });
});
