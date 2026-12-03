import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import type {ScriptDocument} from '../document';
import {removeMusicFromScriptDocument} from './removeMusicFromScriptDocument';

describe('removeMusicFromScriptDocument', () => {
    it('removes the selected start and paired out while preserving other music', async () => {
        const scriptApi = await import('../index');
        const removeMusic = scriptApi.removeMusicFromScriptDocument;
        const document: ScriptDocument = {
            type: 'doc',
            content: [
                {
                    type: 'stageDirection',
                    attrs: {id: 'block-1'},
                    content: [
                        {type: 'text', text: 'First'},
                        {
                            type: 'musicStart',
                            attrs: {
                                musicId: 'music-1',
                                mode: 'open',
                                title: 'Opening',
                                kind: 'song',
                            },
                        },
                    ],
                },
                {
                    type: 'stageDirection',
                    attrs: {id: 'block-2'},
                    content: [{type: 'text', text: 'Middle'}, {type: 'musicOut'}],
                },
                {
                    type: 'stageDirection',
                    attrs: {id: 'block-3'},
                    content: [
                        {type: 'text', text: 'Second'},
                        {
                            type: 'musicStart',
                            attrs: {
                                musicId: 'music-2',
                                mode: 'hit',
                                title: 'Sting',
                                kind: 'instrumental',
                            },
                        },
                    ],
                },
            ],
        };

        expect(removeMusic).toBeTypeOf('function');

        if (!removeMusic) {
            return;
        }

        const result = removeMusic(document, 'music-1');

        expect(result.changed).toBe(true);
        expect(result.value.content).toEqual([
            {
                type: 'stageDirection',
                attrs: {id: 'block-1'},
                content: [{type: 'text', text: 'First'}],
            },
            {
                type: 'stageDirection',
                attrs: {id: 'block-2'},
                content: [{type: 'text', text: 'Middle'}],
            },
            document.content?.[2],
        ]);
        expect(document.content?.[0]?.content).toHaveLength(2);
        expect(document.content?.[1]?.content).toHaveLength(2);
    });
});

describe('removeMusicFromScriptDocument with two outs in one block', () => {
    const start = (musicId: string) => ({
        type: 'musicStart',
        attrs: {
            musicId,
            mode: 'open',
            title: musicId,
            kind: 'song',
        },
    });
    const out = {type: 'musicOut'};
    const direction = (id: string, content: ScriptDocument['content']): ScriptDocument['content'][number] => ({
        type: 'stageDirection',
        attrs: {id},
        content,
    });

    it('keeps the out of a later music when the removed music ends in the same block', () => {
        const document: ScriptDocument = {
            type: 'doc',
            content: [
                direction('block-1', [start('underscore')]),
                direction('block-2', [
                    out,
                    {type: 'text', text: 'Lights up.'},
                    start('fanfare'),
                    out,
                ]),
            ],
        };

        expect(removeMusicFromScriptDocument(document, 'underscore').value.content).toEqual([
            direction('block-1', []),
            direction('block-2', [
                {type: 'text', text: 'Lights up.'},
                start('fanfare'),
                out,
            ]),
        ]);
    });

    it('keeps the out of an earlier music when the removed music starts and ends in the same block', () => {
        const document: ScriptDocument = {
            type: 'doc',
            content: [
                direction('block-1', [start('underscore')]),
                direction('block-2', [
                    out,
                    start('fanfare'),
                    out,
                ]),
            ],
        };

        expect(removeMusicFromScriptDocument(document, 'fanfare').value.content).toEqual([
            document.content[0],
            direction('block-2', [out]),
        ]);
    });
});
