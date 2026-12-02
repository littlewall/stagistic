import {MAC_DOWNLOAD_PATH, WEB_APP_URL} from '../data/site';

/*
 * Dispatches Betterlytics custom events for Mac download and browser-editor CTA clicks.
 * Event resolution is pure so unit tests can verify every link target without a browser DOM.
 */

export type MarketingEventName = 'download_mac' | 'open_browser_editor';

export interface MarketingEvent {
    name: MarketingEventName,
    properties: {
        location: string,
        page: string,
    },
}

export interface BetterlyticsClient {
    event?: (name: string, properties?: Record<string, string>) => void,
    q?: Array<[string, Record<string, string>]>,
}

interface EventTargetContext {
    href: string,
    location?: string | null,
    pagePathname: string,
    origin: string,
}

const WEB_APP_ORIGIN = new URL(WEB_APP_URL).origin;

const normalizePathname = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);

export const resolveLinkAnalyticsEvent = (context: EventTargetContext): MarketingEvent | null => {
    const {
        href,
        location,
        pagePathname,
        origin,
    } = context;

    if (!href) return null;

    let parsed: URL;

    try {
        parsed = new URL(href, origin);
    } catch {
        return null;
    }

    const page = normalizePathname(pagePathname) || '/';
    const resolvedLocation = location?.trim() || page;

    if (parsed.origin === origin && normalizePathname(parsed.pathname) === MAC_DOWNLOAD_PATH) {
        return {
            name: 'download_mac',
            properties: {
                location: resolvedLocation,
                page,
            },
        };
    }

    if (parsed.origin === WEB_APP_ORIGIN) {
        return {
            name: 'open_browser_editor',
            properties: {
                location: resolvedLocation,
                page,
            },
        };
    }

    return null;
};

export const trackBetterlyticsEvent = (
    targetWindow: {betterlytics?: BetterlyticsClient},
    event: MarketingEvent,
) => {
    if (typeof targetWindow.betterlytics?.event === 'function') {
        targetWindow.betterlytics.event(event.name, event.properties);

        return;
    }

    targetWindow.betterlytics ??= {};
    targetWindow.betterlytics.q ??= [];
    targetWindow.betterlytics.q.push([event.name, event.properties]);
};

export const installLinkClickAnalytics = (
    doc: Document,
    win: Window & {betterlytics?: BetterlyticsClient},
) => {
    const handleClick = (event: MouseEvent) => {
        if (event.type === 'auxclick' && event.button !== 1) return;

        const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;

        if (!anchor) return;

        const resolved = resolveLinkAnalyticsEvent({
            href: anchor.getAttribute('href') ?? '',
            location: anchor.getAttribute('data-track-location'),
            pagePathname: win.location.pathname,
            origin: win.location.origin,
        });

        if (!resolved) return;

        trackBetterlyticsEvent(win, resolved);
    };

    doc.addEventListener('click', handleClick);
    doc.addEventListener('auxclick', handleClick);
};
