import {
    describe,
    expect,
    it,
} from 'vite-plus/test';

import {createReactiveCollectionStatusStore} from './reactiveCollectionStatus';

describe('reactive collection status', () => {
    it('drops an earlier failure of an entity once a later mutation on it succeeds', () => {
        const status = createReactiveCollectionStatusStore();

        status.startMutation({entityKey: 'row-1', action: 'insert'});
        status.failMutation('row-1', 'insert', new Error('timed out'));
        status.startMutation({entityKey: 'row-1', action: 'update'});

        expect(status.getSnapshot().mutations.map(mutation => mutation.status)).toEqual(['failed', 'pending']);

        status.finishMutation('row-1', 'update');

        expect(status.getSnapshot().mutations).toEqual([]);
    });

    it('keeps the failure of another entity and a mutation that is still pending', () => {
        const status = createReactiveCollectionStatusStore();

        status.failMutation('row-2', 'update', new Error('disk full'));
        status.startMutation({entityKey: 'row-1', action: 'delete'});
        status.startMutation({entityKey: 'row-1', action: 'update'});
        status.finishMutation('row-1', 'update');

        expect(status.getSnapshot().mutations.map(mutation => [
            mutation.entityKey,
            mutation.action,
            mutation.status,
        ])).toEqual([
            [
                'row-2',
                'update',
                'failed',
            ],
            [
                'row-1',
                'delete',
                'pending',
            ],
        ]);
    });

    const failedActions = (status: ReturnType<typeof createReactiveCollectionStatusStore>) => status
        .getSnapshot().mutations.filter(mutation => mutation.status === 'failed').map(mutation => mutation.action);

    it('keeps a failed delete after a later update of the entity succeeds', () => {
        const status = createReactiveCollectionStatusStore();

        status.failMutation('row-1', 'delete', new Error('locked'));
        status.failMutation('row-1', 'insert', new Error('timed out'));
        status.startMutation({entityKey: 'row-1', action: 'update'});
        status.finishMutation('row-1', 'update');

        expect(failedActions(status)).toEqual(['delete']);
    });

    it('drops every failure of an entity once its delete succeeds', () => {
        const status = createReactiveCollectionStatusStore();

        status.failMutation('row-1', 'update', new Error('a'));
        status.failMutation('row-1', 'delete', new Error('b'));
        status.failMutation('row-2', 'update', new Error('c'));
        status.startMutation({entityKey: 'row-1', action: 'delete'});
        status.finishMutation('row-1', 'delete');

        expect(status.getSnapshot().mutations.map(mutation => mutation.entityKey)).toEqual(['row-2']);
    });

    it('lets a successful insert supersede a failed update and a successful update a failed insert', () => {
        const status = createReactiveCollectionStatusStore();

        status.failMutation('row-1', 'update', new Error('a'));
        status.finishMutation('row-1', 'insert');

        expect(failedActions(status)).toEqual([]);

        status.failMutation('row-1', 'insert', new Error('b'));
        status.finishMutation('row-1', 'update');

        expect(failedActions(status)).toEqual([]);
    });

    it('keeps a failure under another action when an insert or update succeeds', () => {
        const status = createReactiveCollectionStatusStore();

        status.failMutation('row-1', 'renameKey', new Error('a'));
        status.finishMutation('row-1', 'update');

        expect(failedActions(status)).toEqual(['renameKey']);
    });
});
