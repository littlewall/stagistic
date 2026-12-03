import {
    type ScriptRepository,
    titlePageSettingsEqual,
    usePersistedDraft,
    useScriptTitlePageRecord,
} from '@stagistic/app-core';
import type {TitlePageSettings} from '@stagistic/script';
import {useCallback} from 'react';

import {titlePageRescueText} from './draftRescueText';

interface UseTitlePageDraftArgs {
    currentScriptId: string | null,
    repository: ScriptRepository,
}

const EMPTY_TITLE_PAGE: TitlePageSettings = {
    draftDateMode: 'auto',
    dateFormat: 'mdy',
    credits: [{credit: 'Written by', authors: ['']}],
};

export const useTitlePageDraft = ({currentScriptId, repository}: UseTitlePageDraftArgs) => {
    const record = useScriptTitlePageRecord(currentScriptId, repository);
    const {save} = record;
    const persist = useCallback(
        (_scriptId: string, value: TitlePageSettings) => {
            return save(value);
        },
        [save],
    );
    const draft = usePersistedDraft({
        entityKey: currentScriptId,
        confirmedValue: record.record?.settings ?? EMPTY_TITLE_PAGE,
        isHydrated: !record.isLoading,
        defaultValue: EMPTY_TITLE_PAGE,
        persist,
        equals: titlePageSettingsEqual,
        toText: titlePageRescueText,
    });
    const {setDraft} = draft;
    const updateTitlePage = useCallback(
        (patch: Partial<TitlePageSettings>) => {
            setDraft(previous => ({...previous, ...patch}));
        },
        [setDraft],
    );

    return {
        titlePageDraft: draft.draft,
        titlePageDraftStatus: draft.status,
        titlePageDraftError: draft.error ?? record.error,
        isTitlePageHydrated: !record.isLoading && draft.isHydrated,
        isLoading: record.isLoading || !draft.isHydrated,
        updateTitlePage,
        flushTitlePage: draft.flush,
        retryTitlePage: draft.retry,
    };
};
