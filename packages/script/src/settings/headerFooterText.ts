const ROMAN_NUMERALS: ReadonlyArray<readonly [number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
];

export const toRoman = (value: number): string => {
    let remaining = Math.floor(value);

    if (remaining <= 0) {
        return '';
    }

    let result = '';

    for (const [numeral, symbol] of ROMAN_NUMERALS) {
        while (remaining >= numeral) {
            result += symbol;
            remaining -= numeral;
        }
    }

    return result;
};

export interface PageMarkParts {
    actIndex: number | null,
    sceneNumber: number,
    pageNumber: number,
}

export const buildPageMark = ({
    actIndex,
    sceneNumber,
    pageNumber,
}: PageMarkParts): string => {
    const scene = Math.max(1, sceneNumber);

    if (actIndex === null || actIndex === undefined || actIndex <= 0) {
        return `${scene}-${pageNumber}`;
    }

    return `${toRoman(actIndex)}-${scene}-${pageNumber}`;
};

export interface HeaderFooterTextContext {
    scriptTitle: string,
    draftDate: string,
    pageMark: string,
    pageNumber: number,
}

const HEADER_FOOTER_TOKEN_PATTERN = /\{\{(page_number|page|script_title|draft_date)\}\}/gu;

/**
 * One pass with a replacer function: a value is written as it is, so `$` in a
 * title is not a replacement pattern and a token inside a value stays text.
 */
export const resolveHeaderFooterText = (
    text: string,
    ctx: HeaderFooterTextContext,
): string => {
    const values: Record<string, string> = {
        page_number: `${ctx.pageNumber}.`,
        page: ctx.pageMark,
        script_title: ctx.scriptTitle || 'Untitled',
        draft_date: ctx.draftDate,
    };

    return text.replace(HEADER_FOOTER_TOKEN_PATTERN, (token, name: string) => values[name] ?? token);
};
