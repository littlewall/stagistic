import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';

export const lockfileFix = 'pnpm install --frozen-lockfile';

/** Warning text when installed dependencies do not match pnpm-lock.yaml, otherwise null. Never throws. */
export const lockfileDriftMessage = root => {
    const lockfile = path.join(root, 'pnpm-lock.yaml');
    const installed = path.join(root, 'node_modules/.pnpm/lock.yaml');

    try {
        if (!existsSync(lockfile)) {
            return null;
        }

        if (!existsSync(installed)) {
            return `node_modules/.pnpm/lock.yaml is missing; dependencies are not installed. Run: ${lockfileFix}`;
        }

        return readFileSync(lockfile, 'utf8') === readFileSync(installed, 'utf8')
            ? null
            : `Installed dependencies differ from pnpm-lock.yaml. Run: ${lockfileFix}`;
    } catch {
        return null;
    }
};

/** SessionStart hook output: empty when installed dependencies match, otherwise a context warning. Never blocks. */
export const lockfileDriftHook = root => {
    const message = lockfileDriftMessage(root);

    return {
        exitCode: 0,
        stdout: message === null ? '' : `${JSON.stringify({hookSpecificOutput: {
            hookEventName: 'SessionStart',
            additionalContext: `Dependency warning: ${message}\nTell the user once.`,
        }})}\n`,
        stderr: '',
    };
};
