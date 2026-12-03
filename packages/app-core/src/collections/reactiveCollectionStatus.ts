export type ReactiveMutationStatus = 'pending' | 'failed';

export interface ReactiveMutationState {
    action: string,
    entityKey: string | number,
    error: Error | null,
    status: ReactiveMutationStatus,
}

export interface ReactiveCollectionSnapshot {
    isReady: boolean,
    sourceError: Error | null,
    mutations: readonly ReactiveMutationState[],
}

type Listener = () => void;

export interface ReactiveCollectionStatusStore {
    getSnapshot: () => ReactiveCollectionSnapshot,
    subscribe: (listener: Listener) => () => void,
    setReady: () => void,
    setSourceError: (error: Error | null) => void,
    startMutation: (mutation: Omit<ReactiveMutationState, 'error' | 'status'>) => void,
    finishMutation: (entityKey: string | number, action: string) => void,
    failMutation: (
        entityKey: string | number,
        action: string,
        error: Error,
    ) => void,
}

export const createReactiveCollectionStatusStore = (): ReactiveCollectionStatusStore => {
    const listeners = new Set<Listener>();
    let snapshot: ReactiveCollectionSnapshot = {
        isReady: false,
        sourceError: null,
        mutations: [],
    };

    const emit = (nextSnapshot: ReactiveCollectionSnapshot) => {
        snapshot = nextSnapshot;
        listeners.forEach(listener => listener());
    };

    const isWrite = (action: string) => action === 'insert' || action === 'update';

    const removeMutation = (
        entityKey: string | number,
        action: string,
    ) => snapshot.mutations.filter(mutation => mutation.entityKey !== entityKey || mutation.action !== action);

    /*
     * A success supersedes the failures it makes obsolete: a delete, every failure of the entity;
     * an insert or update, a failed insert or update. A failed delete outlives a later update.
     */
    const isSuperseded = (succeeded: string, failed: string) => succeeded === 'delete'
        || (isWrite(succeeded) && isWrite(failed));

    return {
        getSnapshot: () => snapshot,
        subscribe: listener => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        setReady: () => emit({...snapshot, isReady: true}),
        setSourceError: sourceError => emit({...snapshot, sourceError}),
        startMutation: mutation => emit({
            ...snapshot,
            mutations: [
                ...removeMutation(mutation.entityKey, mutation.action),
                {
                    ...mutation,
                    error: null,
                    status: 'pending',
                },
            ],
        }),
        // Entity writes are serialized, so a success makes earlier superseded failures obsolete.
        finishMutation: (entityKey, action) => emit({
            ...snapshot,
            mutations: removeMutation(entityKey, action).filter(mutation => mutation.entityKey !== entityKey
                || mutation.status !== 'failed'
                || !isSuperseded(action, mutation.action)),
        }),
        failMutation: (entityKey, action, error) => emit({
            ...snapshot,
            mutations: [
                ...removeMutation(entityKey, action),
                {
                    entityKey,
                    action,
                    error,
                    status: 'failed',
                },
            ],
        }),
    };
};
