import type {ScriptRepository, ScriptTitlePageRecord} from '@stagistic/db';
import type {TitlePageSettings} from '@stagistic/script';
import {structuralValueEquals} from '@stagistic/shared';

import {createReactiveCollection, createRepositoryStoreRegistry} from '../collections';

/*
 * The repository does not store an empty text field or an empty credit list, trims the subtitle,
 * and a title page with nothing stored has no record. The optimistic record must say the same, or
 * the save is never confirmed and times out although it was written. A draft keeps what the
 * writer typed; only the collection is normalized.
 */
const toStoredTitlePageSettings = (settings: TitlePageSettings): TitlePageSettings => {
    const stored = {
        ...settings,
        subtitle: settings.subtitle?.trim(),
        credits: settings.credits?.length ? settings.credits : undefined,
    };

    return Object.fromEntries(Object.entries(stored).filter(([, value]) => value !== '' && value !== undefined));
};

/** Draft equality: settings the repository would store identically are the same. */
export const titlePageSettingsEqual = (left: TitlePageSettings, right: TitlePageSettings) => {
    return structuralValueEquals(toStoredTitlePageSettings(left), toStoredTitlePageSettings(right));
};

const createScriptTitlePageStore = (repository: ScriptRepository, scriptId: string) => {
    const source = repository.getScriptTitlePageSource(scriptId);
    const {
        collection,
        status,
        confirmed,
    } = createReactiveCollection<ScriptTitlePageRecord, string>({
        id: `script-title-page:${scriptId}`,
        source,
        getKey: record => record.scriptId,
        handlers: {
            insert: record => repository.saveTitlePage(scriptId, record.settings),
            update: (_original, modified) => repository.saveTitlePage(scriptId, modified.settings),
            delete: () => repository.deleteTitlePage(scriptId),
        },
    });

    const save = async (draft: TitlePageSettings) => {
        const settings = toStoredTitlePageSettings(draft);
        const existing = collection.get(scriptId);

        if (Object.keys(settings).length === 0) {
            if (existing) {
                await collection.delete(scriptId).isPersisted.promise;
            }

            return;
        }

        const transaction = existing
            ? collection.update(scriptId, record => {
                record.settings = settings;
            })
            : collection.insert({scriptId, settings});

        await transaction.isPersisted.promise;
    };

    return {
        collection,
        status,
        confirmed,
        save,
    };
};

export type ScriptTitlePageStore = ReturnType<typeof createScriptTitlePageStore>;

export const getScriptTitlePageStore = createRepositoryStoreRegistry(createScriptTitlePageStore);
