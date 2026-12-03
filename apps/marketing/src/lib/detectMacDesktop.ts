/*
 * Decides whether a visitor is on a desktop browser (and specifically on a Mac), so pages can gate
 * the Mac download and browser editor CTAs and explain why either is unavailable. Pure detection
 * helpers take browser values as arguments so unit tests cover every device without a browser.
 */

export interface SystemHints {
    userAgent: string,
    /** `navigator.platform`; deprecated but still the only signal in Safari and Firefox. */
    platform: string,
    /** `navigator.userAgentData?.platform`, set in Chromium browsers. */
    userAgentDataPlatform?: string,
    maxTouchPoints: number,
    /** `navigator.userAgentData?.mobile`. */
    userAgentDataMobile?: boolean,
}

const MOBILE_PATTERN = /iPhone|iPad|iPod|Android|Mobile/i;

const claimsMacPlatform = (hints: SystemHints): boolean => hints.userAgentDataPlatform === 'macOS'
    || (/^Mac/i).test(hints.platform)
    || (/Macintosh/).test(hints.userAgent);

export const detectDesktop = (hints: SystemHints): boolean => {
    if (hints.userAgentDataMobile) return false;

    if (MOBILE_PATTERN.test(hints.userAgent)) return false;

    // iPadOS asks for the desktop site and reports as a Mac, but it has a touch screen; Macs report none.
    if (claimsMacPlatform(hints) && hints.maxTouchPoints > 1) return false;

    return true;
};

export const detectMacDesktop = (hints: SystemHints): boolean => claimsMacPlatform(hints) && detectDesktop(hints);

export const applyDeviceCapabilities = (root: HTMLElement, hints: SystemHints) => {
    root.toggleAttribute('data-desktop', detectDesktop(hints));
    root.toggleAttribute('data-mac-desktop', detectMacDesktop(hints));
    root.setAttribute('data-device-ready', '');
};

interface NavigatorWithUserAgentData extends Navigator {
    userAgentData?: {platform?: string, mobile?: boolean},
}

export const readSystemHints = (navigatorLike: Navigator): SystemHints => {
    const {userAgentData} = navigatorLike as NavigatorWithUserAgentData;

    return {
        userAgent: navigatorLike.userAgent,
        platform: navigatorLike.platform,
        userAgentDataPlatform: userAgentData?.platform,
        userAgentDataMobile: userAgentData?.mobile,
        maxTouchPoints: navigatorLike.maxTouchPoints,
    };
};
