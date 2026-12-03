import type {
    EditorSettingsOverride,
    ScriptDocument,
    ScriptSummaryMetadata,
} from '@stagistic/script';
import {createRoot, type Root} from 'react-dom/client';
import {
    afterEach,
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {useScriptSaveHandlers} from './useScriptSaveHandlers';

type Handlers = ReturnType<typeof useScriptSaveHandlers>;
type StoredSnapshot = {
    scriptId: string,
    value: ScriptDocument,
    metadata?: ScriptSummaryMetadata,
    expectedSettings?: EditorSettingsOverride | null,
};

let root: Root | null = null;

const value: ScriptDocument = {type: 'doc', content: [{type: 'scene', attrs: {id: 'scene'}}]};
const metadata: ScriptSummaryMetadata = {
    pageCount: 5,
    sceneCount: 1,
    actSceneCounts: [],
    unassignedSceneCount: 1,
};

type Reported = {
    storageErrors: (string | null)[],
    toasts: {title: string, variant?: string}[],
    finishedSaves: boolean[],
    /** Which started save (0-based, in start order) each finish call belonged to. */
    finishedSaveIds: number[],
    startedSaves: number,
};

const createControls = (reported: Reported) => ({
    startSaveIndicator: () => {
        const id = reported.startedSaves++;
        let finished = false;

        return (didSave: boolean) => {
            if (finished) return;

            finished = true;
            reported.finishedSaves.push(didSave);
            reported.finishedSaveIds.push(id);
        };
    },
    // Like the real indicator: finishes the oldest save still running.
    finishSaveIndicator: (didSave: boolean) => {
        reported.finishedSaves.push(didSave);
        reported.finishedSaveIds.push(reported.finishedSaveIds.length);
    },
});

const Harness = ({
    handlersRef,
    stored,
    reported,
    controls,
    canSave,
    hangSaves,
}: {
    handlersRef: {current: Handlers | null},
    stored: StoredSnapshot[],
    reported: Reported,
    controls: ReturnType<typeof createControls>,
    canSave?: () => boolean,
    hangSaves?: boolean,
}) => {
    const handlers = useScriptSaveHandlers({
        context: {
            currentScriptId: 'script-id',
            currentScript: {id: 'script-id', name: 'Script'},
            canSave,
        },
        repository: {
            saveLatest: (scriptId, snapshotValue, snapshotMetadata) => {
                stored.push({
                    scriptId,
                    value: snapshotValue,
                    metadata: snapshotMetadata,
                });

                return hangSaves ? new Promise<void>(() => {}) : Promise.resolve();
            },
            saveSummaryMetadata: (scriptId, snapshotValue, snapshotMetadata, expectedSettings) => {
                stored.push({
                    scriptId,
                    value: snapshotValue,
                    metadata: snapshotMetadata,
                    expectedSettings,
                });

                return Promise.resolve(true);
            },
        },
        notifications: {
            setStorageError: error => reported.storageErrors.push(error),
            addToast: toast => reported.toasts.push(toast),
        },
        state: {
            saveIndicatorControls: controls,
        },
    });

    useLayoutEffect(() => {
        handlersRef.current = handlers;
    }, [handlers, handlersRef]);

    return null;
};

const mount = async (canSave?: () => boolean, hangSaves?: boolean) => {
    const stored: StoredSnapshot[] = [];
    const reported: Reported = {
        storageErrors: [],
        toasts: [],
        finishedSaves: [],
        finishedSaveIds: [],
        startedSaves: 0,
    };
    const controls = createControls(reported);
    const handlersRef: {current: Handlers | null} = {current: null};
    const host = document.createElement('div');

    document.body.append(host);
    root = createRoot(host);
    root.render(<Harness stored={stored} handlersRef={handlersRef} reported={reported} controls={controls} canSave={canSave} hangSaves={hangSaves} />);

    const deadline = Date.now() + 1000;

    while (!handlersRef.current && Date.now() < deadline) {
        await new Promise(resolve => window.setTimeout(resolve, 10));
    }

    if (!handlersRef.current) {
        throw new Error('Save handlers did not mount');
    }

    return {
        stored,
        reported,
        controls,
        handlers: handlersRef.current,
    };
};

afterEach(() => {
    root?.unmount();
    root = null;
    document.body.innerHTML = '';
});

describe('workspace editor save snapshots', () => {
    it('shows a save that ran out of time like any other failed save', async () => {
        const {handlers, reported} = await mount(undefined, true);

        void handlers.handleAutoSave(value, metadata);
        handlers.handleSaveTimedOut();

        expect(reported.storageErrors).toEqual(['Failed to save script data.']);
        expect(reported.toasts).toEqual([expect.objectContaining({title: 'Failed to save', variant: 'error'})]);
        expect(reported.finishedSaves).toEqual([false]);
    });

    it('finishes the document save that ran out of time, not an older metadata save', async () => {
        const {
            handlers,
            reported,
            controls,
        } = await mount(undefined, true);

        // A metadata save (trackSave) started first and is still running.
        const finishMetadataSave = controls.startSaveIndicator();

        void handlers.handleAutoSave(value, metadata);
        handlers.handleSaveTimedOut();

        expect(reported.finishedSaveIds).toEqual([1]);
        expect(reported.finishedSaves).toEqual([false]);

        finishMetadataSave(true);

        expect(reported.finishedSaveIds).toEqual([1, 0]);
    });

    it('forwards autosave document metadata to the repository', async () => {
        const {stored, handlers} = await mount();

        expect(await handlers.handleAutoSave(value, metadata)).toBe(true);
        expect(stored).toEqual([
            {
                scriptId: 'script-id',
                value,
                metadata,
            },
        ]);
    });

    it('forwards manual save document metadata to the repository', async () => {
        const {stored, handlers} = await mount();

        expect(await handlers.handleManualSave(value, metadata)).toBe(true);
        expect(stored).toEqual([
            {
                scriptId: 'script-id',
                value,
                metadata,
            },
        ]);
    });

    it('forwards a measured metadata refresh with the expected document snapshot', async () => {
        const {stored, handlers} = await mount();
        const expectedSettings: EditorSettingsOverride = {page: {heightPx: 900}};

        expect(await handlers.handleSummaryMetadataChange(value, metadata, expectedSettings)).toBe(true);
        expect(stored).toEqual([
            {
                scriptId: 'script-id',
                value,
                metadata,
                expectedSettings,
            },
        ]);
    });

    it('writes nothing once this tab may no longer edit the script', async () => {
        const {stored, handlers} = await mount(() => false);

        expect(await handlers.handleAutoSave(value, metadata)).toBe(false);
        expect(await handlers.handleManualSave(value, metadata)).toBe(false);
        expect(await handlers.handleSummaryMetadataChange(value, metadata)).toBe(false);
        expect(stored).toEqual([]);
    });
});
import {useLayoutEffect} from 'react';
