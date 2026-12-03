import type {StepkgImportIssue} from './importContracts';

interface AssetItem {
    id: string,
    assetPath: string,
    sizeBytes: number,
}

/**
 * Pick each attachment's bytes from the archive. An asset that is absent, or whose
 * byte length differs from `sizeBytes`, is refused: export refuses the same
 * mismatch, so importing it would store an attachment that can never be exported.
 */
export const readAssets = (
    items: AssetItem[],
    files: Map<string, Uint8Array>,
    issues: StepkgImportIssue[],
): Map<string, Uint8Array> => {
    const assets = new Map<string, Uint8Array>();

    items.forEach(item => {
        const content = files.get(item.assetPath);
        const entity = {type: 'attachment', id: item.id} as const;

        if (!content) {
            issues.push({
                code: 'asset_missing',
                stage: 'assets',
                path: item.assetPath,
                entity,
            });

            return;
        }

        if (content.byteLength !== item.sizeBytes) {
            issues.push({
                code: 'asset_size_mismatch',
                stage: 'assets',
                path: item.assetPath,
                entity,
                details: {expectedSize: item.sizeBytes, actualSize: content.byteLength},
            });

            return;
        }

        assets.set(item.assetPath, content);
    });

    return assets;
};
