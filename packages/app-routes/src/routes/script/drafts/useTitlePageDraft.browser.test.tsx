import type {
    ScriptRepository,
    ScriptTitlePageRecord,
} from '@stagistic/app-core';
import type {TitlePageSettings} from '@stagistic/script';
import {StrictMode} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {
    afterEach,
    describe,
    expect,
    it,
} from 'vite-plus/test';
import {userEvent} from 'vite-plus/test/browser';

import {useTitlePageDraft} from './useTitlePageDraft';

const mountedRoots: Root[] = [];

const waitFor = async (predicate: () => boolean) => {
    const deadline = Date.now() + 2_000;

    while (!predicate()) {
        if (Date.now() >= deadline) {
            throw new Error('Timed out waiting for title-page draft');
        }

        await new Promise(resolve => window.setTimeout(resolve, 10));
    }
};

const createRepository = () => {
    let rows: readonly ScriptTitlePageRecord[] = [];
    const listeners = new Set<(value: readonly ScriptTitlePageRecord[]) => void>();
    const saveCalls: TitlePageSettings[] = [];
    const source = {
        read: () => Promise.resolve(rows),
        subscribe: async (listener: (value: readonly ScriptTitlePageRecord[]) => void) => {
            listeners.add(listener);
            await new Promise(resolve => window.setTimeout(resolve, 20));
            listener(rows);

            return () => {
                listeners.delete(listener);
            };
        },
        refresh: () => {
            listeners.forEach(listener => listener(rows));

            return Promise.resolve();
        },
    };
    const repository = {
        getScriptTitlePageSource: () => source,
        saveTitlePage: (scriptId: string, settings: TitlePageSettings) => {
            saveCalls.push(settings);
            // Like the repository: the subtitle is stored trimmed.
            rows = [{scriptId, settings: settings.subtitle === undefined ? settings : {...settings, subtitle: settings.subtitle.trim()}}];
            /*
             * Like a live query: the row arrives after the write has resolved, and arrives again when
             * another table of the same write changes (the subtitle also lives on the scripts row).
             */
            [30, 400].forEach(delay => window.setTimeout(() => {
                rows = rows.map(row => ({...row, settings: {...row.settings}}));
                listeners.forEach(listener => listener(rows));
            }, delay));

            return Promise.resolve();
        },
        deleteTitlePage: () => Promise.resolve(),
    } as unknown as ScriptRepository;

    return {repository, saveCalls};
};

const TestHarness = ({repository}: {repository: ScriptRepository}) => {
    const draft = useTitlePageDraft({
        currentScriptId: 'script-1',
        repository,
    });

    return (
        <button
            type="button"
            data-loaded={String(!draft.isLoading)}
            onClick={() => draft.updateTitlePage({subtitle: 'Hello'})}
        >
            {draft.titlePageDraft.subtitle ?? 'no-subtitle'}:{draft.titlePageDraftStatus}
        </button>
    );
};

const SubtitleHarness = ({repository}: {repository: ScriptRepository}) => {
    const draft = useTitlePageDraft({
        currentScriptId: 'script-1',
        repository,
    });

    return (
        <>
            <input
                aria-label="Subtitle"
                data-loaded={String(!draft.isLoading)}
                value={draft.titlePageDraft.subtitle ?? ''}
                onChange={event => draft.updateTitlePage({subtitle: event.target.value})}
            />
            <output>{draft.titlePageDraftError?.message ?? 'no-error'}</output>
        </>
    );
};

afterEach(() => {
    mountedRoots.forEach(root => root.unmount());
    mountedRoots.length = 0;
    document.body.innerHTML = '';
});

describe('useTitlePageDraft', () => {
    it('hydrates and saves under StrictMode', async () => {
        const {repository, saveCalls} = createRepository();
        const host = document.createElement('div');
        const root = createRoot(host);

        document.body.appendChild(host);
        mountedRoots.push(root);
        root.render(
            <StrictMode>
                <TestHarness repository={repository} />
            </StrictMode>,
        );
        await waitFor(() => host.querySelector('button')?.dataset.loaded === 'true');

        await userEvent.click(host.querySelector('button') as HTMLButtonElement);
        await waitFor(() => saveCalls.length === 1);
        await waitFor(() => host.textContent?.includes('Hello:saved') ?? false);

        expect(saveCalls[0]?.subtitle).toBe('Hello');
    });

    it('keeps a space typed between two words while the trimmed subtitle is confirmed', async () => {
        const {repository, saveCalls} = createRepository();
        const host = document.createElement('div');
        const root = createRoot(host);

        document.body.appendChild(host);
        mountedRoots.push(root);
        root.render(<SubtitleHarness repository={repository} />);

        await waitFor(() => host.querySelector('input')?.dataset.loaded === 'true');

        const input = host.querySelector('input') as HTMLInputElement;

        await userEvent.type(input, 'Act ');
        await waitFor(() => saveCalls.length === 1);
        // Past the 2 s confirmation timeout that an unconfirmed save would hit.
        await new Promise(resolve => window.setTimeout(resolve, 2_300));

        // The store hands the repository the trimmed subtitle; the draft keeps what was typed.
        expect(saveCalls[0]?.subtitle).toBe('Act');
        expect(input.value).toBe('Act ');
        expect(host.querySelector('output')?.textContent).toBe('no-error');

        await userEvent.type(input, 'One');

        expect(input.value).toBe('Act One');
        await waitFor(() => saveCalls.length === 2);
        expect(saveCalls[1]?.subtitle).toBe('Act One');
        expect(host.querySelector('output')?.textContent).toBe('no-error');
    }, 15_000);
});
