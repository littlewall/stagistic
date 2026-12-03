import {
    getScriptBlockId,
    type ScriptDocument,
    type ScriptNode,
} from '../document';
import {buildScriptBlockIndex} from '../indexing/scriptBlockIndex';
import {
    MUSIC_ID_ATTR,
    MUSIC_OUT_NODE_NAME,
    MUSIC_START_NODE_NAME,
} from './constants';

export interface RemoveMusicFromScriptDocumentResult {
    value: ScriptDocument,
    changed: boolean,
}

const getMusicId = (node: ScriptNode) => {
    const musicId = node.attrs?.[MUSIC_ID_ATTR];

    return typeof musicId === 'string' ? musicId : '';
};

const isMusicStartOf = (node: ScriptNode, musicId: string) => {
    return node.type === MUSIC_START_NODE_NAME && getMusicId(node) === musicId;
};

/**
 * The out that closes a music is the first one the music reaches: the first
 * out of its end block, or the first one after its start when it starts in
 * that block. Any other out in the block belongs to another music.
 */
const findPairedOutIndex = (content: ScriptNode[], musicId: string, startsInBlock: boolean): number => {
    const from = startsInBlock ? content.findIndex(child => isMusicStartOf(child, musicId)) + 1 : 0;

    return content.findIndex((child, index) => index >= from && child.type === MUSIC_OUT_NODE_NAME);
};

export const removeMusicFromScriptDocument = (document: ScriptDocument, musicId: string): RemoveMusicFromScriptDocumentResult => {
    const music = buildScriptBlockIndex(document).snapshot.music.find(candidate => candidate.musicId === musicId);

    if (!music) {
        return {value: document, changed: false};
    }

    const explicitEndBlockId = music.endKind === 'explicit' ? music.endBlockId : null;
    let changed = false;

    const transformNode = (node: ScriptNode): ScriptNode => {
        if (!Array.isArray(node.content)) {
            return node;
        }

        const isEndBlock = explicitEndBlockId !== null && getScriptBlockId(node) === explicitEndBlockId;
        const pairedOutIndex = isEndBlock
            ? findPairedOutIndex(node.content, musicId, music.startBlockId === explicitEndBlockId)
            : -1;
        const nextContent = node.content.flatMap((child, index) => {
            if (isMusicStartOf(child, musicId) || index === pairedOutIndex) {
                changed = true;

                return [];
            }

            return [transformNode(child)];
        });
        const contentChanged = nextContent.some((child, index) => child !== node.content?.[index]) || nextContent.length !== node.content.length;

        return contentChanged ? {...node, content: nextContent} : node;
    };
    const nextContent = document.content.map(transformNode);

    return changed ? {value: {...document, content: nextContent}, changed: true} : {value: document, changed: false};
};
