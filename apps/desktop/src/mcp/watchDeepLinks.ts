import {parseDeepLink} from './deepLink';

export interface DeepLinkSource {
    /** Calls `handler` for every link that arrives while the page listens. */
    listen: (handler: (url: string) => void) => Promise<() => void>,
    /** Returns and clears the last link Rust received, if any. */
    takePending: () => Promise<string | null>,
}

const targetOf = (rawUrl: string): string | null => {
    const parsed = parseDeepLink(rawUrl);

    if (!parsed) {
        return null;
    }

    const queryParams = new URLSearchParams();

    if (parsed.blockId) {
        queryParams.set('block', parsed.blockId);
    }

    if (parsed.sceneId) {
        queryParams.set('scene', parsed.sceneId);
    }

    const queryStr = queryParams.toString();

    return `/script/${encodeURIComponent(parsed.scriptId)}/editor${queryStr ? `?${queryStr}` : ''}`;
};

/**
 * Opens script links. A link that launched the app arrived before the page
 * listened, so the stored one is taken once after listening starts. A link
 * received live also clears the stored copy, so a link is used once.
 */
export const watchDeepLinks = (source: DeepLinkSource, open: (target: string) => void): () => void => {
    let active = true;
    const openLink = (rawUrl: string | null) => {
        const target = rawUrl && active ? targetOf(rawUrl) : null;

        if (target) {
            open(target);
        }
    };
    const unlisten = source.listen(url => {
        openLink(url);
        void source.takePending().catch(() => null);
    });

    void unlisten
        .then(() => source.takePending())
        .then(openLink)
        .catch(() => null);

    return () => {
        active = false;
        void unlisten.then(dispose => dispose()).catch(() => null);
    };
};
