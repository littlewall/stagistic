import type {ScriptNode} from '../document';
import {normalizeCharacterKey} from '../syntax';

export const CHARACTER_TAG_MARK_NAME = 'characterTag';
export const CHARACTER_TAG_KEY_ATTR = 'characterKey';
export const CHARACTER_TAG_ID_ATTR = 'characterId';

/**
 * Block types whose inline content can carry `characterTag` marks. Tags are
 * authored only in stage directions today; character blocks contribute to the
 * roster via cue refs (text + `characterRefs`), not tag marks. Extend this list
 * if tag authoring opens up to other block types.
 */
export const CHARACTER_TAG_BLOCK_TYPES = ['stageDirection'] as const;

const CHARACTER_TAG_BLOCK_TYPE_SET: ReadonlySet<string> = new Set(CHARACTER_TAG_BLOCK_TYPES);

export const canBlockTypeHaveCharacterTags = (blockType: string): boolean => {
    return CHARACTER_TAG_BLOCK_TYPE_SET.has(blockType);
};

export interface CharacterTagRef {
    key: string,
    characterId: string | null,
    text: string,
}

type InlineMark = NonNullable<ScriptNode['marks']>[number];

const EMPTY_TAG_PLACEHOLDER_PATTERN = /\u200b/gu;

const normalizeCharacterTagKey = (value: string) => {
    return normalizeCharacterKey(value.replace(EMPTY_TAG_PLACEHOLDER_PATTERN, ''));
};

const findTagMark = (node: ScriptNode): InlineMark | undefined => {
    if (!Array.isArray(node.marks)) {
        return undefined;
    }

    return node.marks.find(mark => mark.type === CHARACTER_TAG_MARK_NAME);
};

const readTagCharacterId = (mark: InlineMark | undefined): string | null => {
    const raw = mark?.attrs?.[CHARACTER_TAG_ID_ATTR];

    return typeof raw === 'string' && raw.length > 0 ? raw : null;
};

interface CharacterTagRun {
    /** Index of the run's first text node in the block content. */
    start: number,
    /** Index after the run's last text node. */
    end: number,
    text: string,
    characterId: string | null,
}

/**
 * One tag is one run: consecutive text nodes that carry a characterTag mark
 * with the same characterId. Other marks (bold, a comment anchor) on part of
 * a tag make the editor store it as several text nodes, so every reader and
 * writer of tags must work on runs, never on single text nodes.
 */
const collectCharacterTagRuns = (content: ScriptNode[]): CharacterTagRun[] => {
    const runs: CharacterTagRun[] = [];
    let current: CharacterTagRun | null = null;

    content.forEach((child, index) => {
        const mark = findTagMark(child);

        if (!mark || typeof child.text !== 'string') {
            current = null;

            return;
        }

        const characterId = readTagCharacterId(mark);

        if (current?.characterId === characterId) {
            current.end = index + 1;
            current.text += child.text;

            return;
        }

        current = {
            start: index,
            end: index + 1,
            text: child.text,
            characterId,
        };
        runs.push(current);
    });

    return runs;
};

const withTagMarkAttrs = (node: ScriptNode, attrs: Record<string, unknown>): ScriptNode => ({
    ...node,
    marks: (node.marks ?? []).map(mark => {
        return mark.type === CHARACTER_TAG_MARK_NAME ? {...mark, attrs: {...mark.attrs, ...attrs}} : mark;
    }),
});

/**
 * Collects each tagged span in a block as one per-occurrence tag. The key is
 * re-derived from the visible text of the whole run (the name is the source
 * of truth, not the stale attr).
 */
export const collectCharacterTags = (blockNode: ScriptNode): CharacterTagRef[] => {
    const content = Array.isArray(blockNode.content) ? blockNode.content : [];

    return collectCharacterTagRuns(content)
        .map(run => ({
            key: normalizeCharacterTagKey(run.text),
            characterId: run.characterId,
            text: run.text,
        }))
        .filter(tag => tag.key.length > 0);
};

export const countCharacterTagsByKey = (blockNode: ScriptNode): Map<string, number> => {
    const counts = new Map<string, number>();

    collectCharacterTags(blockNode).forEach(tag => {
        counts.set(tag.key, (counts.get(tag.key) ?? 0) + 1);
    });

    return counts;
};

export const collectCharacterTagRefByKey = (blockNode: ScriptNode): Record<string, string> => {
    const refByKey: Record<string, string> = {};

    collectCharacterTags(blockNode).forEach(tag => {
        if (tag.characterId) {
            refByKey[tag.key] = tag.characterId;
        }
    });

    return refByKey;
};

/**
 * Returns a new block node with the characterTag mark attrs of each tag
 * patched by `patch(tag)`. Returning null leaves that tag unchanged. Immutable.
 */
export const mapCharacterTagMarks = (
    blockNode: ScriptNode,
    patch: (tag: CharacterTagRef) => Partial<{characterId: string | null}> | null,
): ScriptNode => {
    const {content} = blockNode;

    if (!Array.isArray(content)) {
        return blockNode;
    }

    const patchedByIndex = new Map<number, ScriptNode>();

    collectCharacterTagRuns(content).forEach(run => {
        const result = patch({
            key: normalizeCharacterTagKey(run.text),
            characterId: run.characterId,
            text: run.text,
        });

        if (!result || !('characterId' in result) || result.characterId === run.characterId) {
            return;
        }

        for (let index = run.start; index < run.end; index += 1) {
            patchedByIndex.set(index, withTagMarkAttrs(content[index], {[CHARACTER_TAG_ID_ATTR]: result.characterId}));
        }
    });

    if (patchedByIndex.size === 0) {
        return blockNode;
    }

    return {...blockNode, content: content.map((child, index) => patchedByIndex.get(index) ?? child)};
};

interface RenameCharacterTagsArgs {
    /** Normalized old key. */
    fromKey: string,
    /** Display name to write into the matching spans. */
    newName: string,
    /** When set, match confirmed tags by id (and unconfirmed ones by key). */
    characterId?: string,
}

/**
 * Rewrites the text + key of the tags that match the renamed character. A tag
 * stored as several text nodes becomes one: the new name takes the marks of
 * the first node, as replacing the range in the editor does. Immutable.
 */
export const renameCharacterTagsInNode = (
    blockNode: ScriptNode,
    {
        fromKey,
        newName,
        characterId,
    }: RenameCharacterTagsArgs,
): ScriptNode => {
    const {content} = blockNode;

    if (!Array.isArray(content) || newName.length === 0) {
        return blockNode;
    }

    const newKey = normalizeCharacterKey(newName);
    const nextContent: ScriptNode[] = [];
    let copiedUntil = 0;

    collectCharacterTagRuns(content).forEach(run => {
        const tagKey = normalizeCharacterTagKey(run.text);
        const matches = characterId
            ? run.characterId === characterId || (!run.characterId && tagKey === fromKey)
            : tagKey === fromKey;

        if (!matches) {
            return;
        }

        nextContent.push(
            ...content.slice(copiedUntil, run.start),
            {...withTagMarkAttrs(content[run.start], {[CHARACTER_TAG_KEY_ATTR]: newKey}), text: newName},
        );
        copiedUntil = run.end;
    });

    if (copiedUntil === 0) {
        return blockNode;
    }

    return {...blockNode, content: [...nextContent, ...content.slice(copiedUntil)]};
};
