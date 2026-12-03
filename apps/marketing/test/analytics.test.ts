import {
    existsSync,
    readdirSync,
    readFileSync,
} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';

import {
    type BetterlyticsClient,
    resolveLinkAnalyticsEvent,
    trackBetterlyticsEvent,
} from '../src/lib/analytics';

const ORIGIN = 'https://stagistic.com';
const dist = `${fileURLToPath(new URL('../', import.meta.url))}dist/`;
const read = (file: string) => readFileSync(`${dist}${file}`, 'utf8');

describe('resolveLinkAnalyticsEvent', () => {
    it('tracks Mac download links with their CTA location and page', () => {
        expect(resolveLinkAnalyticsEvent({
            href: '/download/mac',
            location: 'download_page',
            pagePathname: '/download',
            origin: ORIGIN,
        })).toEqual({
            name: 'download_mac',
            properties: {
                location: 'download_page',
                page: '/download',
            },
        });

        expect(resolveLinkAnalyticsEvent({
            href: 'https://stagistic.com/download/mac/',
            location: 'system_cta_mac',
            pagePathname: '/',
            origin: ORIGIN,
        })).toEqual({
            name: 'download_mac',
            properties: {
                location: 'system_cta_mac',
                page: '/',
            },
        });
    });

    it('tracks browser editor links across placements', () => {
        expect(resolveLinkAnalyticsEvent({
            href: 'https://editor.stagistic.app',
            location: 'hero',
            pagePathname: '/',
            origin: ORIGIN,
        })).toEqual({
            name: 'open_browser_editor',
            properties: {
                location: 'hero',
                page: '/',
            },
        });

        expect(resolveLinkAnalyticsEvent({
            href: 'https://editor.stagistic.app/',
            location: 'article_footer',
            pagePathname: '/articles/some-article/',
            origin: ORIGIN,
        })).toEqual({
            name: 'open_browser_editor',
            properties: {
                location: 'article_footer',
                page: '/articles/some-article',
            },
        });
    });

    it('falls back to the normalized page path when location is absent', () => {
        expect(resolveLinkAnalyticsEvent({
            href: '/download/mac',
            location: null,
            pagePathname: '/download/',
            origin: ORIGIN,
        })).toEqual({
            name: 'download_mac',
            properties: {
                location: '/download',
                page: '/download',
            },
        });
    });

    it('ignores navigation and unrelated external links', () => {
        for (const href of [
            '/download',
            '/open-source',
            'https://docs.stagistic.com',
            'https://github.com/littlewall/stagistic',
            'https://other.example/download/mac',
            '',
            'http://[::1',
        ]) {
            expect(resolveLinkAnalyticsEvent({
                href,
                location: 'header',
                pagePathname: '/',
                origin: ORIGIN,
            })).toBeNull();
        }
    });
});

describe('trackBetterlyticsEvent', () => {
    it('calls window.betterlytics.event when analytics.js is loaded', () => {
        const event = vi.fn();
        const targetWindow: {betterlytics?: BetterlyticsClient} = {betterlytics: {event}};

        trackBetterlyticsEvent(targetWindow, {
            name: 'download_mac',
            properties: {
                location: 'download_page',
                page: '/download',
            },
        });

        expect(event).toHaveBeenCalledTimes(1);
        expect(event).toHaveBeenCalledWith('download_mac', {
            location: 'download_page',
            page: '/download',
        });
    });

    it('queues the event on window.betterlytics.q before analytics.js initializes', () => {
        const targetWindow: {betterlytics?: BetterlyticsClient} = {};

        trackBetterlyticsEvent(targetWindow, {
            name: 'open_browser_editor',
            properties: {
                location: 'hero',
                page: '/',
            },
        });

        expect(targetWindow.betterlytics?.q).toEqual([
            [
                'open_browser_editor',
                {
                    location: 'hero',
                    page: '/',
                },
            ],
        ]);
    });
});

const readModuleScripts = (html: string): string => {
    const inline = Array.from(html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g), match => match[1]);
    const visited = new Set<string>();
    const queue = Array.from(html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g), match => match[1].replace(/^\//, ''));
    const external: string[] = [];

    while (queue.length > 0) {
        const rel = queue.shift();

        if (!rel || visited.has(rel)) continue;

        visited.add(rel);

        const source = read(rel);

        external.push(source);

        for (const imported of source.matchAll(/from\s*["']\.\/([^"']+)["']/g)) {
            queue.push(`_astro/${imported[1]}`);
        }
    }

    return [...inline, ...external].join('\n');
};

describe('built marketing site analytics wiring', () => {
    it('bundles the Betterlytics link click tracker on pages', () => {
        const bundled = readModuleScripts(read('index.html'));

        expect(bundled).toContain('download_mac');
        expect(bundled).toContain('open_browser_editor');
        expect(bundled).toContain('auxclick');
    });

    it('annotates Mac download and browser editor CTAs with track locations', () => {
        const homeHtml = read('index.html');
        const downloadHtml = read('download.html');
        const playwritingHtml = read('editor/playwriting.html');
        const notFoundHtml = read('404.html');

        expect(homeHtml).toContain('href="https://editor.stagistic.app" class="_btnOutline_');
        expect(homeHtml).toContain('data-track-location="hero"');
        expect(homeHtml).toContain('data-track-location="system_cta_browser"');
        expect(homeHtml).toContain('data-track-location="system_cta_mac"');
        expect(downloadHtml).toContain('data-track-location="download_page"');
        expect(playwritingHtml).toContain('data-track-location="editor_hero"');
        expect(notFoundHtml).toContain('data-track-location="not_found"');

        const articlesDir = `${dist}articles/`;
        const firstArticle = existsSync(articlesDir)
            ? readdirSync(articlesDir).find(file => file.endsWith('.html'))
            : undefined;

        if (firstArticle) {
            expect(read(`articles/${firstArticle}`)).toContain('data-track-location="article_footer"');
        }
    });
});
