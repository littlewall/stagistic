import {type ScriptSyncState} from '@stagistic/ui';
import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';

const SAVE_SLOW_INDICATOR_MS = 600;
const SAVE_SUCCESS_INDICATOR_MS = 1200;

/** Finishes one save; only the first call counts. */
type FinishSave = (success: boolean) => void;

type SaveIndicatorController = {
    saveIndicator: ScriptSyncState,
    /** Starts a save; the returned function finishes exactly that save, once. */
    startSaveIndicator: () => FinishSave,
    /**
     * Finishes the oldest save still running. For a save that ran out of time:
     * its own finish function is then a no-op, so it cannot end a later save.
     */
    finishSaveIndicator: FinishSave,
    trackSave: <T>(save: () => Promise<T>) => Promise<T>,
};

export const useSaveIndicator = (): SaveIndicatorController => {
    const [saveIndicator, setSaveIndicator] = useState<ScriptSyncState>('idle');
    const openSavesRef = useRef<Array<{finished: boolean}>>([]);
    const failedSaveRef = useRef(false);
    const slowSaveTimerRef = useRef<number | null>(null);

    const settle = useCallback((save: {finished: boolean} | undefined, success: boolean) => {
        if (save) {
            if (save.finished) return;

            save.finished = true;
            openSavesRef.current = openSavesRef.current.filter(open => open !== save);
        }

        if (!success) {
            failedSaveRef.current = true;
            setSaveIndicator('error');
        }

        if (openSavesRef.current.length === 0) {
            if (slowSaveTimerRef.current) {
                window.clearTimeout(slowSaveTimerRef.current);
                slowSaveTimerRef.current = null;
            }

            if (failedSaveRef.current) {
                setSaveIndicator('error');

                return;
            }

            setSaveIndicator('saved');
        }
    }, []);

    const startSaveIndicator = useCallback((): FinishSave => {
        const save = {finished: false};

        openSavesRef.current.push(save);

        if (openSavesRef.current.length === 1) {
            failedSaveRef.current = false;
            setSaveIndicator('idle');

            slowSaveTimerRef.current = window.setTimeout(() => {
                if (openSavesRef.current.length > 0 && !failedSaveRef.current) {
                    setSaveIndicator('saving');
                }
            }, SAVE_SLOW_INDICATOR_MS);
        }

        return success => settle(save, success);
    }, [settle]);

    const finishSaveIndicator = useCallback<FinishSave>(success => {
        settle(openSavesRef.current[0], success);
    }, [settle]);

    const trackSave = useCallback(async <T>(save: () => Promise<T>): Promise<T> => {
        const finish = startSaveIndicator();

        try {
            const result = await save();

            finish(true);

            return result;
        } catch (error) {
            finish(false);
            throw error;
        }
    }, [startSaveIndicator]);

    useEffect(() => {
        if (saveIndicator !== 'saved') {
            return;
        }

        const successTimer = window.setTimeout(() => {
            setSaveIndicator('idle');
        }, SAVE_SUCCESS_INDICATOR_MS);

        return () => {
            window.clearTimeout(successTimer);
        };
    }, [saveIndicator]);

    useEffect(() => {
        return () => {
            if (slowSaveTimerRef.current) {
                window.clearTimeout(slowSaveTimerRef.current);
            }
        };
    }, []);

    return {
        saveIndicator,
        startSaveIndicator,
        finishSaveIndicator,
        trackSave,
    };
};
