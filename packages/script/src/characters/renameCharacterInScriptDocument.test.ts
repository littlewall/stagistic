import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import type {ScriptDocument} from '../document';
import {renameCharacterInScriptDocument} from './renameCharacterInScriptDocument';

describe('renameCharacterInScriptDocument with tags', () => {
    it('renames the text and key of tagged spans for the character', () => {
        const doc: ScriptDocument = {
            type: 'doc',
            content: [
                {
                    type: 'stageDirection',
                    attrs: {id: 'b1'},
                    content: [
                        {
                            type: 'text',
                            text: 'Anna',
                            marks: [{type: 'characterTag', attrs: {characterKey: 'ANNA', characterId: 'char-anna'}}],
                        },
                        {type: 'text', text: ' waits for Anna.'},
                    ],
                },
            ],
        };
        const {value, changed} = renameCharacterInScriptDocument(
            doc,
            'Anna',
            'Anička',
            name => name,
            {characterId: 'char-anna'},
        );

        expect(changed).toBe(true);

        const span = value.content[0].content?.[0];

        expect(span?.text).toBe('Anička');
        expect(span?.marks?.[0]?.attrs?.characterKey).toBe('ANIČKA');
        // plain prose untouched
        expect(value.content[0].content?.[1]?.text).toBe(' waits for Anna.');
    });

    it('writes the new name once when formatting splits the tag into two text nodes', () => {
        const tagMark = {type: 'characterTag', attrs: {characterKey: 'ANNA', characterId: 'char-anna'}};
        const doc: ScriptDocument = {
            type: 'doc',
            content: [
                {
                    type: 'stageDirection',
                    attrs: {id: 'b1'},
                    content: [
                        {
                            type: 'text',
                            text: 'An',
                            marks: [tagMark],
                        },
                        {
                            type: 'text',
                            text: 'na',
                            marks: [{type: 'bold'}, tagMark],
                        },
                        {type: 'text', text: ' waits.'},
                    ],
                },
            ],
        };
        const {value} = renameCharacterInScriptDocument(doc, 'Anna', 'Bella', name => name, {characterId: 'char-anna'});

        expect(value.content[0].content?.map(child => child.text).join('')).toBe('Bella waits.');
    });
});

describe('renameCharacterInScriptDocument cue delimiter', () => {
    it.each(['ANNA+BOB', 'ANNA/BOB'])('writes `/` between names when renaming in the cue %s by id', cue => {
        const doc: ScriptDocument = {
            type: 'doc',
            content: [
                {
                    type: 'character',
                    attrs: {id: 'b1', characterRefs: {ANNA: 'char-anna', BOB: 'char-bob'}},
                    content: [{type: 'text', text: cue}],
                },
            ],
        };
        const {value} = renameCharacterInScriptDocument(doc, 'ANNA', 'CLARA', name => name, {characterId: 'char-anna'});

        expect(value.content[0].content?.[0].text).toBe('CLARA/BOB');
    });
});
