import {
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';

import {watchDeepLinks} from './watchDeepLinks';

const LINK = 'stagistic://script/s1/editor?block=b1&scene=sc1';
const TARGET = '/script/s1/editor?block=b1&scene=sc1';

const setup = (pending: string | null) => {
    let handler: (url: string) => void = () => {};
    let queued = pending;
    const takePending = vi.fn(() => {
        const taken = queued;

        queued = null;

        return Promise.resolve(taken);
    });
    const unlisten = vi.fn();
    const listen = vi.fn((next: (url: string) => void) => {
        handler = next;

        return Promise.resolve(unlisten);
    });
    const open = vi.fn();

    return {
        emit: (url: string) => handler(url),
        listen,
        open,
        takePending,
        unlisten,
    };
};

describe('watchDeepLinks', () => {
    it('opens a link that arrived before the page listened, once', async () => {
        const source = setup(LINK);

        watchDeepLinks(source, source.open);
        await vi.waitFor(() => expect(source.open).toHaveBeenCalledWith(TARGET));
        expect(source.open).toHaveBeenCalledTimes(1);

        watchDeepLinks(source, source.open);
        await vi.waitFor(() => expect(source.takePending).toHaveBeenCalledTimes(2));
        expect(source.open).toHaveBeenCalledTimes(1);
    });

    it('opens a link that arrives while the app is open and clears the stored copy', async () => {
        const source = setup(null);

        watchDeepLinks(source, source.open);
        await vi.waitFor(() => expect(source.takePending).toHaveBeenCalledTimes(1));
        source.emit(LINK);

        expect(source.open).toHaveBeenCalledWith(TARGET);
        await vi.waitFor(() => expect(source.takePending).toHaveBeenCalledTimes(2));
    });

    it('ignores links that are not script links', async () => {
        const source = setup('stagistic://settings');

        watchDeepLinks(source, source.open);
        await vi.waitFor(() => expect(source.takePending).toHaveBeenCalled());
        source.emit('https://example.com');

        expect(source.open).not.toHaveBeenCalled();
    });

    it('stops listening on cleanup', async () => {
        const source = setup(null);
        const stop = watchDeepLinks(source, source.open);

        await vi.waitFor(() => expect(source.takePending).toHaveBeenCalled());
        stop();
        await vi.waitFor(() => expect(source.unlisten).toHaveBeenCalled());
    });
});
