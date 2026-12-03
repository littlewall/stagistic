import type {
    ScriptEditorSettingsRecord,
    ScriptRepository,
} from '@stagistic/app-core';
import type {EditorSettingsOverride} from '@stagistic/script';
import {createRoot, type Root} from 'react-dom/client';
import {
    afterEach,
    describe,
    expect,
    it,
} from 'vite-plus/test';
import {userEvent} from 'vite-plus/test/browser';

import {useScriptEditorSettingsDraft} from './useScriptEditorSettingsDraft';

const roots: Root[] = [];

/*
 * The budget is generous because the whole browser suite shares one chromium:
 * the predicate below settles in milliseconds when this file runs alone, but a
 * 2s deadline occasionally expired under full-suite load.
 */
const waitFor = async (predicate: () => boolean) => {
    const deadline = Date.now() + 10_000;

    while (!predicate()) {
        if (Date.now() >= deadline) {
            throw new Error('Timed out waiting for settings draft');
        }

        await new Promise(resolve => window.setTimeout(resolve, 10));
    }
};

const createRepository = () => {
    let rows: readonly ScriptEditorSettingsRecord[] = [];
    let shouldFail = true;
    const listeners = new Set<(value: readonly ScriptEditorSettingsRecord[]) => void>();
    const saveCalls: EditorSettingsOverride[] = [];
    const source = {
        read: () => Promise.resolve(rows),
        subscribe: (listener: (value: readonly ScriptEditorSettingsRecord[]) => void) => {
            listeners.add(listener);
            listener(rows);

            return Promise.resolve(() => {
                listeners.delete(listener);
            });
        },
        refresh: () => {
            listeners.forEach(listener => listener(rows));

            return Promise.resolve();
        },
    };
    const repository = {
        getScriptEditorSettingsSource: () => source,
        saveScriptSettings: (scriptId: string, settings: EditorSettingsOverride) => {
            saveCalls.push(settings);

            if (shouldFail) {
                return Promise.reject(new Error('disk full'));
            }

            // Like the repository source: a script without a template reads as null.
            rows = [
                {
                    scriptId,
                    settings,
                    formatTemplateId: null,
                },
            ];
            listeners.forEach(listener => listener(rows));

            return Promise.resolve();
        },
        deleteScriptSettings: () => Promise.resolve(),
    } as unknown as ScriptRepository;

    return {
        repository,
        saveCalls,
        allowSaves: () => {
            shouldFail = false;
        },
    };
};

const Harness = ({repository}: {repository: ScriptRepository}) => {
    const settings = useScriptEditorSettingsDraft({
        currentScriptId: 'script-1',
        repository,
    });
    const override = settings.scriptSettingsDraft;

    return (
        <>
            <button
                type="button"
                data-testid="toggle"
                onClick={() => settings.updateInitialPagesSettings({
                    castAndPlace: {showOutline: false},
                })}
            >
                toggle
            </button>
            <button
                type="button"
                data-testid="format"
                onClick={() => settings.updateBlockSettings('dialogue', {isBold: true})}
            >
                format
            </button>
            <button
                type="button"
                data-testid="retry"
                onClick={() => void settings.retryScriptSettings()}
            >
                retry
            </button>
            <output>
                {String(override.initialPages?.castAndPlace?.showOutline)}:
                {String(override.blocks?.dialogue?.isBold)}:
                {settings.scriptSettingsDraftStatus}
            </output>
        </>
    );
};

afterEach(() => {
    roots.forEach(root => root.unmount());
    roots.length = 0;
    document.body.innerHTML = '';
});

describe('useScriptEditorSettingsDraft', () => {
    it('retains toggle and formatting changes after failure and retries them together', async () => {
        const {
            repository,
            saveCalls,
            allowSaves,
        } = createRepository();
        const host = document.createElement('div');
        const root = createRoot(host);

        roots.push(root);
        document.body.appendChild(host);
        root.render(<Harness repository={repository} />);
        await waitFor(() => host.textContent?.includes('undefined:undefined:idle') ?? false);

        await userEvent.click(host.querySelector('[data-testid="toggle"]') as HTMLButtonElement);
        await userEvent.click(host.querySelector('[data-testid="format"]') as HTMLButtonElement);
        /*
         * Saves fail until allowed: under load the debounced save may fire
         * between the clicks, so the toggle alone can fail first.
         */
        await waitFor(() => host.textContent?.includes('false:true:error') ?? false);

        const failedSaveCount = saveCalls.length;

        allowSaves();
        await userEvent.click(host.querySelector('[data-testid="retry"]') as HTMLButtonElement);
        await waitFor(() => host.textContent?.includes('false:true:saved') ?? false);

        expect(saveCalls).toHaveLength(failedSaveCount + 1);
        expect(saveCalls.at(-1)).toMatchObject({
            initialPages: {castAndPlace: {showOutline: false}},
            blocks: {dialogue: {isBold: true}},
        });
    });
});
