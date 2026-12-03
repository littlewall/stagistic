import {arbitraryScriptDocument, oracleParameters} from '@stagistic/test-oracles';
import * as fc from 'fast-check';
import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import type {ScriptDocument} from '../document';
import {buildScriptBlockIndex} from '../indexing';
import {removeMusicFromScriptDocument} from './removeMusicFromScriptDocument';

/*
 * Oracle for removing one music (docs/adr/0001-property-oracles-fixed-seed.md). Rules, stated
 * without the removal code:
 * 1. every other music keeps its start block, end block, effective end block and end kind
 *    (observed through the block index, which is built by other code than the removal). The one
 *    exception: the open music that the removed music had cut short (end kind `next-music`)
 *    only keeps its start; its end now depends on what follows (the next open music, the end of the
 *    scene or document, or a later out that was an orphan before);
 * 2. the document loses exactly one music start, and one out only when that music ended on one
 *    (counted straight from the nodes);
 * 3. an unknown id changes nothing.
 */

const countInline = (document: ScriptDocument, type: string) => {
    return document.content.reduce((total, block) => total + (block.content ?? []).filter(child => child.type === type).length, 0);
};
const observe = (document: ScriptDocument) => buildScriptBlockIndex(document).snapshot.music.map(music => ({
    musicId: music.musicId,
    mode: music.mode,
    startBlockId: music.startBlockId,
    endBlockId: music.endBlockId,
    effectiveEndBlockId: music.effectiveEndBlockId,
    endKind: music.endKind,
}));

describe('remove music oracle', () => {
    it('leaves every other music with its start, end block and end kind', () => {
        fc.assert(
            fc.property(arbitraryScriptDocument, fc.nat(), (document, pick) => {
                const before = observe(document);

                fc.pre(before.length > 0);

                const target = before[pick % before.length];
                const result = removeMusicFromScriptDocument(document, target.musicId);
                const after = observe(result.value);

                expect(result.changed).toBe(true);

                const index = before.indexOf(target);
                const cutShort = target.mode === 'open' ? before.slice(0, index).filter(music => music.mode === 'open').at(-1) : undefined;
                const others = before.filter(music => music.musicId !== target.musicId);

                expect(after.map(music => music.musicId)).toEqual(others.map(music => music.musicId));
                others.forEach((music, position) => {
                    if (music === cutShort && music.endKind === 'next-music') {
                        /*
                         * Its end depends on what follows: the next open music, the end of the scene or
                         * document, or a later out the removed music had kept from it (an orphan out).
                         */
                        expect(after[position].startBlockId).toBe(music.startBlockId);
                        expect(after[position].mode).toBe('open');
                    } else {
                        expect(after[position]).toEqual(music);
                    }
                });
                expect(countInline(result.value, 'musicStart')).toBe(countInline(document, 'musicStart') - 1);
                expect(countInline(result.value, 'musicOut')).toBe(countInline(document, 'musicOut') - (target.endKind === 'explicit' ? 1 : 0));
            }),
            oracleParameters(),
        );
    }, 60_000);

    it('changes nothing for an unknown music id', () => {
        fc.assert(
            fc.property(arbitraryScriptDocument, document => {
                const result = removeMusicFromScriptDocument(document, 'no-such-music');

                expect(result.changed).toBe(false);
                expect(result.value).toBe(document);
            }),
            oracleParameters(),
        );
    });
});
