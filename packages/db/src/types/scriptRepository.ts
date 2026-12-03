import type {
    EditorSettingsOverride,
    FormatTemplateId,
    ScriptDocument,
    ScriptFormatSelection,
    ScriptSummaryMetadata,
    TitlePageSettings,
} from '@stagistic/script';

import type {ReactiveQuerySource} from '../reactive';
import type {
    CommentAnchorKind,
    CommentThreadStatus,
    MusicAttachmentRole,
    ScriptAttachment,
    ScriptCharacterGenderOption,
    ScriptCharacterGroupRef,
    ScriptCharacterRef,
    ScriptCommentMessage,
    ScriptCommentThread,
    ScriptLocation,
    ScriptMusic,
    ScriptMusicAttachment,
    ScriptMusicAttachmentBinding,
    ScriptSnapshot,
    ScriptSummary,
} from './';
import type {ScriptSceneMetadataRepository} from './sceneMetadata';
import type {ScriptPackageSource} from './scriptPackageSource';
import type {ScriptPackageWrite} from './scriptPackageWrite';
import type {
    CreateScriptSnapshotInput,
    ReplaceScriptSnapshotPayloadInput,
    UpdateScriptSnapshotInput,
} from './scriptSnapshotsRepository';

export type {
    ScriptCharacterGenderOption,
    ScriptCharacterGroupRef,
    ScriptCharacterRef,
} from './';
export type {ScriptPackageWrite} from './scriptPackageWrite';
export type {
    CreateScriptSnapshotInput,
    ReplaceScriptSnapshotPayloadInput,
    ScriptSnapshotsRepository,
    UpdateScriptSnapshotInput,
} from './scriptSnapshotsRepository';

export interface ListScriptsOptions {
    limit?: number,
}

export interface RenameScriptInput {
    title: string,
    subtitle: string | null,
}

export interface DuplicateScriptInput {
    title: string,
    copySettings: boolean,
    copyAttributes: boolean,
}

export interface CreateScriptWithIdInput {
    format?: ScriptFormatSelection,
    id: string,
    title: string,
    initialContent?: ScriptDocument,
    activeBlockId?: string | null,
    timestamp?: number,
}

export interface DuplicateScriptWithIdInput extends DuplicateScriptInput {
    targetScriptId: string,
    timestamp?: number,
}

export interface CreateScriptMusicInput {
    title: string,
    kind: 'song' | 'instrumental',
}

export interface CreateScriptMusicWithIdInput extends CreateScriptMusicInput {
    id: string,
    timestamp?: number,
}

export type UpdateScriptMusicInput = CreateScriptMusicInput;

export interface ConfirmScriptCharacterWithIdInput {
    id: string,
    key: string,
    colorHex?: string | null,
    timestamp?: number,
}

export interface UpsertScriptCharacterGenderWithIdInput {
    id: string,
    label: string,
    timestamp?: number,
}

export interface CreateScriptLocationInput {
    name: string,
}

export interface CreateScriptLocationWithIdInput extends CreateScriptLocationInput {
    id: string,
    timestamp?: number,
}

export interface ScriptMusicRepository {
    list(scriptId: string): Promise<ScriptMusic[]>,
    create(scriptId: string, input: CreateScriptMusicInput): Promise<ScriptMusic | null>,
    createWithId(scriptId: string, input: CreateScriptMusicWithIdInput): Promise<ScriptMusic | null>,
    update(scriptId: string, musicId: string, input: UpdateScriptMusicInput): Promise<ScriptMusic | null>,
    delete(scriptId: string, musicId: string): Promise<void>,
}

export interface CreateScriptCommentThreadInput {
    id: string,
    messageId: string,
    anchorKind: CommentAnchorKind,
    anchorBlockId: string | null,
    quotedText: string,
    body: string,
    timestamp?: number,
}

export interface AddScriptCommentMessageInput {
    id: string,
    threadId: string,
    body: string,
    timestamp?: number,
}

export interface ScriptCommentThreadSnapshot {
    thread: ScriptCommentThread,
    messages: ScriptCommentMessage[],
}

export interface ScriptCommentsRepository {
    listThreads(scriptId: string): Promise<ScriptCommentThread[]>,
    listMessages(scriptId: string): Promise<ScriptCommentMessage[]>,
    create(scriptId: string, input: CreateScriptCommentThreadInput): Promise<ScriptCommentThread | null>,
    addMessage(scriptId: string, input: AddScriptCommentMessageInput): Promise<ScriptCommentMessage | null>,
    updateMessage(scriptId: string, messageId: string, body: string): Promise<ScriptCommentMessage | null>,
    deleteMessage(scriptId: string, messageId: string): Promise<void>,
    setStatus(scriptId: string, threadId: string, status: CommentThreadStatus): Promise<ScriptCommentThread | null>,
    moveBlockAnchors(scriptId: string, fromBlockId: string, toBlockId: string): Promise<void>,
    delete(scriptId: string, threadId: string): Promise<void>,
    restore(scriptId: string, snapshot: ScriptCommentThreadSnapshot): Promise<void>,
}

export interface ScriptLocationsRepository {
    list(scriptId: string): Promise<ScriptLocation[]>,
    listSceneAssignments(scriptId: string): Promise<ScriptSceneLocationAssignment[]>,
    create(scriptId: string, input: CreateScriptLocationInput): Promise<ScriptLocation | null>,
    createWithId(scriptId: string, input: CreateScriptLocationWithIdInput): Promise<ScriptLocation | null>,
    rename(scriptId: string, locationId: string, name: string): Promise<ScriptLocation | null>,
    delete(scriptId: string, locationId: string): Promise<void>,
    replaceSceneAssignments(scriptId: string, sceneHeadingBlockId: string, locationIds: string[]): Promise<string[]>,
}

export interface ScriptSceneLocationAssignment {
    sceneHeadingBlockId: string,
    locationId: string,
}

export interface MusicAttachmentUpload {
    name: string,
    type: string,
    size: number,
    blob: Blob,
}

export interface ScriptAttachmentsRepository {
    getByMusicRole(musicId: string, role: MusicAttachmentRole): Promise<ScriptMusicAttachment | null>,
    setForMusic(scriptId: string, musicId: string, role: MusicAttachmentRole, file: MusicAttachmentUpload): Promise<ScriptMusicAttachment | null>,
    removeFromMusic(scriptId: string, musicId: string, role: MusicAttachmentRole): Promise<void>,
    getBlob(storageKey: string): Promise<Blob | null>,
}

export interface ScriptTitlePageRepository {
    load(scriptId: string): Promise<TitlePageSettings | null>,
    save(scriptId: string, settings: TitlePageSettings): Promise<void>,
    delete(scriptId: string): Promise<void>,
}

export interface ScriptTitlePageRecord {
    scriptId: string,
    settings: TitlePageSettings,
}

export interface ScriptEditorSettingsRecord {
    formatTemplateId?: FormatTemplateId | null,
    scriptId: string,
    settings: EditorSettingsOverride,
}

export interface ScriptRepository extends ScriptSceneMetadataRepository {
    scriptSummaries: ReactiveQuerySource<ScriptSummary>,
    allocateScriptId(): string,
    allocateScriptCharacterId(): string,
    allocateScriptCharacterGroupId(): string,
    allocateScriptCharacterGenderId(): string,
    allocateScriptMusicId(): string,
    allocateScriptLocationId(): string,
    allocateScriptCommentThreadId(): string,
    allocateScriptCommentMessageId(): string,
    allocateScriptSnapshotId(): string,
    getScriptCharactersSource(scriptId: string): ReactiveQuerySource<ScriptCharacterRef>,
    getScriptCharacterGroupsSource(scriptId: string): ReactiveQuerySource<ScriptCharacterGroupRef>,
    getScriptCharacterGendersSource(scriptId: string): ReactiveQuerySource<ScriptCharacterGenderOption>,
    getScriptMusicSource(scriptId: string): ReactiveQuerySource<ScriptMusic>,
    getScriptLocationsSource(scriptId: string): ReactiveQuerySource<ScriptLocation>,
    getScriptSceneLocationsSource(scriptId: string): ReactiveQuerySource<ScriptSceneLocationAssignment>,
    getScriptTitlePageSource(scriptId: string): ReactiveQuerySource<ScriptTitlePageRecord>,
    getScriptEditorSettingsSource(scriptId: string): ReactiveQuerySource<ScriptEditorSettingsRecord>,
    getScriptAttachmentsSource(scriptId: string): ReactiveQuerySource<ScriptAttachment>,
    getScriptMusicAttachmentBindingsSource(scriptId: string): ReactiveQuerySource<ScriptMusicAttachmentBinding>,
    getScriptCommentThreadsSource(scriptId: string): ReactiveQuerySource<ScriptCommentThread>,
    getScriptCommentMessagesSource(scriptId: string): ReactiveQuerySource<ScriptCommentMessage>,
    getScriptSnapshotsSource(scriptId: string): ReactiveQuerySource<ScriptSnapshot>,
    listScripts(options?: ListScriptsOptions): Promise<ScriptSummary[]>,
    getScriptSummary(scriptId: string): Promise<ScriptSummary | null>,
    getScriptPackageSource(scriptId: string): Promise<ScriptPackageSource | null>,
    listScriptCharacters(scriptId: string): Promise<ScriptCharacterRef[]>,
    listScriptCharacterGroups(scriptId: string): Promise<ScriptCharacterGroupRef[]>,
    listScriptCharacterGenders(scriptId: string): Promise<ScriptCharacterGenderOption[]>,
    listScriptMusic(scriptId: string): Promise<ScriptMusic[]>,
    createScriptMusic(scriptId: string, input: CreateScriptMusicInput): Promise<ScriptMusic | null>,
    createScriptMusicWithId(scriptId: string, input: CreateScriptMusicWithIdInput): Promise<ScriptMusic | null>,
    updateScriptMusic(scriptId: string, musicId: string, input: UpdateScriptMusicInput): Promise<ScriptMusic | null>,
    deleteScriptMusic(scriptId: string, musicId: string): Promise<void>,
    createScriptCommentThread(scriptId: string, input: CreateScriptCommentThreadInput): Promise<ScriptCommentThread | null>,
    addScriptCommentMessage(scriptId: string, input: AddScriptCommentMessageInput): Promise<ScriptCommentMessage | null>,
    updateScriptCommentMessage(scriptId: string, messageId: string, body: string): Promise<ScriptCommentMessage | null>,
    deleteScriptCommentMessage(scriptId: string, messageId: string): Promise<void>,
    setScriptCommentThreadStatus(scriptId: string, threadId: string, status: CommentThreadStatus): Promise<ScriptCommentThread | null>,
    moveScriptCommentBlockAnchors(scriptId: string, fromBlockId: string, toBlockId: string): Promise<void>,
    deleteScriptCommentThread(scriptId: string, threadId: string): Promise<void>,
    restoreScriptCommentThread(scriptId: string, snapshot: ScriptCommentThreadSnapshot): Promise<void>,
    listScriptSnapshots(scriptId: string): Promise<ScriptSnapshot[]>,
    getScriptSnapshot(scriptId: string, snapshotId: string): Promise<ScriptSnapshot | null>,
    createScriptSnapshot(scriptId: string, input: CreateScriptSnapshotInput): Promise<ScriptSnapshot | null>,
    updateScriptSnapshot(scriptId: string, snapshotId: string, input: UpdateScriptSnapshotInput): Promise<ScriptSnapshot | null>,
    deleteScriptSnapshot(scriptId: string, snapshotId: string): Promise<void>,
    /** Store a snapshot's re-serialized state after its settings were edited; the old blob is collected later. */
    replaceScriptSnapshotPayload(scriptId: string, snapshotId: string, input: ReplaceScriptSnapshotPayloadInput): Promise<ScriptSnapshot | null>,
    loadScriptSnapshotPayload(scriptId: string, snapshotId: string): Promise<Blob | null>,
    listScriptLocations(scriptId: string): Promise<ScriptLocation[]>,
    listScriptSceneLocations(scriptId: string): Promise<ScriptSceneLocationAssignment[]>,
    createScriptLocation(scriptId: string, input: CreateScriptLocationInput): Promise<ScriptLocation | null>,
    createScriptLocationWithId(scriptId: string, input: CreateScriptLocationWithIdInput): Promise<ScriptLocation | null>,
    renameScriptLocation(scriptId: string, locationId: string, name: string): Promise<ScriptLocation | null>,
    deleteScriptLocation(scriptId: string, locationId: string): Promise<void>,
    replaceScriptSceneLocations(scriptId: string, sceneHeadingBlockId: string, locationIds: string[]): Promise<string[]>,
    getMusicAttachment(musicId: string, role: MusicAttachmentRole): Promise<ScriptMusicAttachment | null>,
    setMusicAttachment(scriptId: string, musicId: string, role: MusicAttachmentRole, file: MusicAttachmentUpload): Promise<ScriptMusicAttachment | null>,
    removeMusicAttachment(scriptId: string, musicId: string, role: MusicAttachmentRole): Promise<void>,
    getAttachmentBlob(storageKey: string): Promise<Blob | null>,
    createScript(title: string, initialContent?: ScriptDocument, format?: ScriptFormatSelection): Promise<string>,
    createScriptWithId(input: CreateScriptWithIdInput): Promise<void>,
    createScriptFromPackage(input: ScriptPackageWrite): Promise<void>,
    restoreScriptFromPackage(input: ScriptPackageWrite): Promise<void>,
    renameScript(scriptId: string, input: RenameScriptInput): Promise<void>,
    renameScriptTitle(scriptId: string, title: string): Promise<void>,
    duplicateScript(sourceScriptId: string, input: DuplicateScriptInput): Promise<string>,
    duplicateScriptWithId(sourceScriptId: string, input: DuplicateScriptWithIdInput): Promise<void>,
    deleteScript(scriptId: string): Promise<void>,
    /** Delete stored blobs no row has referenced for the grace period (see `createUnreferencedFilesCollector`); returns how many. */
    collectUnreferencedFiles(options?: {
        minAgeMs?: number,
        graceMs?: number,
        now?: number,
    }): Promise<number>,
    setActiveBlock(scriptId: string, blockId: string | null): Promise<void>,
    confirmScriptCharacter(scriptId: string, characterKey: string): Promise<ScriptCharacterRef | null>,
    createScriptCharacterGroup(scriptId: string, key: string): Promise<ScriptCharacterGroupRef | null>,
    createScriptCharacterGroupWithId(
        scriptId: string,
        input: {
            id: string,
            key: string,
            colorHex?: string | null,
            timestamp?: number,
        },
    ): Promise<ScriptCharacterGroupRef | null>,
    confirmScriptCharacterWithId(scriptId: string, input: ConfirmScriptCharacterWithIdInput): Promise<ScriptCharacterRef | null>,
    deleteScriptCharacter(scriptId: string, characterId: string): Promise<void>,
    deleteScriptCharacterGroup(scriptId: string, groupId: string): Promise<void>,
    renameScriptCharacter(scriptId: string, characterId: string, nextCharacterKey: string): Promise<ScriptCharacterRef | null>,
    renameScriptCharacterGroup(scriptId: string, groupId: string, key: string): Promise<ScriptCharacterGroupRef | null>,
    setScriptCharacterColor(scriptId: string, characterId: string, colorHex: string | null): Promise<ScriptCharacterRef | null>,
    setScriptCharacterGroupColor(scriptId: string, groupId: string, colorHex: string | null): Promise<ScriptCharacterGroupRef | null>,
    replaceScriptCharacterGroupMembers(scriptId: string, groupId: string, memberIds: string[]): Promise<ScriptCharacterGroupRef | null>,
    setScriptCharacterGender(scriptId: string, characterId: string, genderKey: string | null): Promise<ScriptCharacterRef | null>,
    setScriptCharacterOutline(scriptId: string, characterId: string, outline: string | null): Promise<ScriptCharacterRef | null>,
    setScriptCharacterVoiceType(scriptId: string, characterId: string, voiceType: string | null): Promise<ScriptCharacterRef | null>,
    setScriptCharacterVocalRange(
        scriptId: string,
        characterId: string,
        vocalRangeLow: string | null,
        vocalRangeHigh: string | null,
    ): Promise<ScriptCharacterRef | null>,
    upsertScriptCharacterGender(scriptId: string, label: string): Promise<ScriptCharacterGenderOption | null>,
    upsertScriptCharacterGenderWithId(scriptId: string, input: UpsertScriptCharacterGenderWithIdInput): Promise<ScriptCharacterGenderOption | null>,
    loadLatest(scriptId: string): Promise<ScriptDocument | null>,
    saveLatest(
        scriptId: string,
        value: ScriptDocument,
        metadata?: ScriptSummaryMetadata,
        expectedSettings?: EditorSettingsOverride | null,
    ): Promise<void>,
    saveSummaryMetadata(
        scriptId: string,
        expectedDocument: ScriptDocument,
        metadata: ScriptSummaryMetadata,
        expectedSettings?: EditorSettingsOverride | null,
    ): Promise<boolean>,
    loadScriptSettings(scriptId: string): Promise<EditorSettingsOverride | null>,
    saveScriptSettings(scriptId: string, settings: EditorSettingsOverride, formatTemplateId?: FormatTemplateId | null): Promise<void>,
    deleteScriptSettings(scriptId: string): Promise<void>,
    loadTitlePage(scriptId: string): Promise<TitlePageSettings | null>,
    saveTitlePage(scriptId: string, settings: TitlePageSettings): Promise<void>,
    deleteTitlePage(scriptId: string): Promise<void>,
}
