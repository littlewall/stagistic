import {
    createInMemoryReactiveQuerySource,
    type ScriptEditorSettingsRecord,
    type ScriptRepository,
} from '@stagistic/db';
import {
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';

import {createScriptEditorSettingsStore} from './scriptEditorSettingsStore';

describe('script editor settings store', () => {
    it('confirms saves and deletes empty overrides through one source', async () => {
        const initial: ScriptEditorSettingsRecord = {
            scriptId: 'script-1',
            settings: {visual: {characterDecoration: 'underline-tint'}},
        };
        const source = createInMemoryReactiveQuerySource([initial]);
        const saveScriptSettings = vi.fn((
            scriptId: string,
            settings: ScriptEditorSettingsRecord['settings'],
        ) => {
            source.emit([{scriptId, settings}]);

            return Promise.resolve();
        });
        const deleteScriptSettings = vi.fn(() => {
            source.emit([]);

            return Promise.resolve();
        });
        const repository = {
            getScriptEditorSettingsSource: () => source,
            saveScriptSettings,
            deleteScriptSettings,
        } as unknown as ScriptRepository;
        const store = createScriptEditorSettingsStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({page: {widthPx: 720}});

        expect(await source.read()).toEqual([
            {
                scriptId: 'script-1',
                settings: {page: {widthPx: 720}},
            },
        ]);

        await store.save({page: {widthPx: undefined}});

        expect(deleteScriptSettings).toHaveBeenCalledOnce();
        expect(await source.read()).toEqual([]);
    });

    it('confirms the first save of a script that has no settings and no template yet', async () => {
        const source = createInMemoryReactiveQuerySource<ScriptEditorSettingsRecord>([]);
        const repository = {
            getScriptEditorSettingsSource: () => source,
            // Like the repository source: a script without a template reads as null, never as a missing field.
            saveScriptSettings: (scriptId: string, settings: ScriptEditorSettingsRecord['settings'], formatTemplateId?: ScriptEditorSettingsRecord['formatTemplateId']) => {
                source.emit([
                    {
                        scriptId,
                        settings,
                        formatTemplateId: formatTemplateId ?? null,
                    },
                ]);

                return Promise.resolve();
            },
        } as unknown as ScriptRepository;
        const store = createScriptEditorSettingsStore(repository, 'script-1');

        await store.collection.preload();
        await store.save({page: {widthPx: 720}});

        expect(store.collection.get('script-1')).toMatchObject({settings: {page: {widthPx: 720}}, formatTemplateId: null});
        expect(store.status.getSnapshot().mutations).toEqual([]);
    });
});
