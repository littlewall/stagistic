import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {
    applyDeviceCapabilities,
    detectDesktop,
    detectMacDesktop,
    type SystemHints,
} from '../src/lib/detectMacDesktop';

const safariOnMac: SystemHints = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 0,
};

describe('detectMacDesktop', () => {
    it('recognises Safari and Firefox on a Mac', () => {
        expect(detectMacDesktop(safariOnMac)).toBe(true);
        expect(detectMacDesktop({
            ...safariOnMac,
            userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0',
        })).toBe(true);
    });

    it('recognises Chromium on a Mac through user agent data', () => {
        expect(detectMacDesktop({
            userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'MacIntel',
            userAgentDataPlatform: 'macOS',
            userAgentDataMobile: false,
            maxTouchPoints: 0,
        })).toBe(true);
    });

    it('rejects an iPad that asks for the desktop site', () => {
        expect(detectMacDesktop({...safariOnMac, maxTouchPoints: 5})).toBe(false);
    });

    it('rejects iPhone and Android', () => {
        expect(detectMacDesktop({
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
            platform: 'iPhone',
            maxTouchPoints: 5,
        })).toBe(false);
        expect(detectMacDesktop({
            userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
            platform: 'Linux armv81',
            userAgentDataPlatform: 'Android',
            userAgentDataMobile: true,
            maxTouchPoints: 5,
        })).toBe(false);
    });

    it('rejects Windows and Linux desktops', () => {
        expect(detectMacDesktop({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'Win32',
            userAgentDataPlatform: 'Windows',
            maxTouchPoints: 0,
        })).toBe(false);
        expect(detectMacDesktop({
            userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'Linux x86_64',
            maxTouchPoints: 0,
        })).toBe(false);
    });
});

describe('detectDesktop', () => {
    it('accepts Mac, Windows (including touchscreen laptops) and Linux desktops', () => {
        expect(detectDesktop(safariOnMac)).toBe(true);
        expect(detectDesktop({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'Win32',
            userAgentDataPlatform: 'Windows',
            userAgentDataMobile: false,
            maxTouchPoints: 10,
        })).toBe(true);
        expect(detectDesktop({
            userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'Linux x86_64',
            maxTouchPoints: 0,
        })).toBe(true);
    });

    it('rejects iPad desktop-mode, iPhone and Android', () => {
        expect(detectDesktop({...safariOnMac, maxTouchPoints: 5})).toBe(false);
        expect(detectDesktop({
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
            platform: 'iPhone',
            maxTouchPoints: 5,
        })).toBe(false);
        expect(detectDesktop({
            userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
            platform: 'Linux armv81',
            userAgentDataPlatform: 'Android',
            userAgentDataMobile: true,
            maxTouchPoints: 5,
        })).toBe(false);
    });
});

describe('applyDeviceCapabilities', () => {
    const createMockRoot = () => {
        const attributes = new Map<string, string>();

        return {
            attributes,
            setAttribute: (name: string, value: string) => {
                attributes.set(name, value);
            },
            toggleAttribute: (name: string, force?: boolean) => {
                if (force) {
                    attributes.set(name, '');

                    return true;
                }

                attributes.delete(name);

                return false;
            },
        } as unknown as HTMLElement & {attributes: Map<string, string>};
    };

    it('sets desktop and Mac capabilities on a Mac desktop', () => {
        const root = createMockRoot();

        applyDeviceCapabilities(root, safariOnMac);

        expect(root.attributes.has('data-device-ready')).toBe(true);
        expect(root.attributes.has('data-desktop')).toBe(true);
        expect(root.attributes.has('data-mac-desktop')).toBe(true);
    });

    it('sets only desktop on Windows and clears both on mobile', () => {
        const root = createMockRoot();

        applyDeviceCapabilities(root, {
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
            platform: 'Win32',
            userAgentDataPlatform: 'Windows',
            maxTouchPoints: 0,
        });

        expect(root.attributes.has('data-device-ready')).toBe(true);
        expect(root.attributes.has('data-desktop')).toBe(true);
        expect(root.attributes.has('data-mac-desktop')).toBe(false);

        applyDeviceCapabilities(root, {...safariOnMac, maxTouchPoints: 5});

        expect(root.attributes.has('data-device-ready')).toBe(true);
        expect(root.attributes.has('data-desktop')).toBe(false);
        expect(root.attributes.has('data-mac-desktop')).toBe(false);
    });
});
