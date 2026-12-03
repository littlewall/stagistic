import assert from 'node:assert/strict';
import {
    mkdirSync,
    mkdtempSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, it} from 'node:test';

import {lockfileDriftHook, lockfileDriftMessage} from '../lib/lockfileDrift.mjs';

const temporaryDirs = [];

afterEach(() => {
    for (const dir of temporaryDirs.splice(0)) {
        rmSync(dir, {recursive: true, force: true});
    }
});

const project = ({lockfile, installed}) => {
    const root = mkdtempSync(path.join(tmpdir(), 'lockfile-drift-'));

    temporaryDirs.push(root);

    if (lockfile !== undefined) {
        writeFileSync(path.join(root, 'pnpm-lock.yaml'), lockfile);
    }

    if (installed !== undefined) {
        mkdirSync(path.join(root, 'node_modules/.pnpm'), {recursive: true});
        writeFileSync(path.join(root, 'node_modules/.pnpm/lock.yaml'), installed);
    }

    return root;
};

it('is silent when the installed lockfile matches', () => {
    const root = project({lockfile: 'a', installed: 'a'});

    assert.equal(lockfileDriftMessage(root), null);
    assert.deepEqual(lockfileDriftHook(root), {
        exitCode: 0,
        stdout: '',
        stderr: '',
    });
});

it('warns with the fix when the installed lockfile differs', () => {
    const root = project({lockfile: 'a', installed: 'b'});
    const result = lockfileDriftHook(root);
    const output = JSON.parse(result.stdout);

    assert.equal(result.exitCode, 0);
    assert.equal(output.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(output.hookSpecificOutput.additionalContext, /pnpm install --frozen-lockfile/);
});

it('warns when node_modules has no installed lockfile', () => {
    const root = project({lockfile: 'a'});

    assert.match(lockfileDriftMessage(root), /missing.*pnpm install --frozen-lockfile/);
    assert.equal(lockfileDriftHook(root).exitCode, 0);
});

it('stays silent without a pnpm-lock.yaml', () => {
    assert.equal(lockfileDriftMessage(project({})), null);
});
