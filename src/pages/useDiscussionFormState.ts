/**
 * Discussion-form controller hook. It manages draft text, mode changes, date
 * fields, and Redux synchronization for the discussion editor page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { updateDiscussionDraft } from '../store/forecastSlice';
import type { DiscussionData, DiscussionMode } from '../types/outlooks';
import { isoToDatetimeLocal, toDatetimeLocal } from '../utils/datetimeLocal';

export type GuidedContentState = NonNullable<DiscussionData['guidedContent']>;

export interface DiscussionFormDefaults {
  mode: DiscussionMode;
  validStart: string;
  validEnd: string;
  forecasterName: string;
  diyContent: string;
  guidedContent: GuidedContentState;
}

export interface DiscussionFormStateOptions {
  existingDiscussion: DiscussionData | undefined;
  defaultForecasterName: string;
  discussionKey: string;
  resetToken?: number;
  dispatch: ReturnType<typeof import('react-redux').useDispatch>;
}

export const VALID_RANGE_ERROR = 'Valid To must be after Valid From.';

/**
 * Returns a message when Valid To is not after Valid From. Incomplete or
 * unparseable values return null, since the browser is still collecting input.
 */
export const getValidRangeError = (validStart: string, validEnd: string): string | null => {
  const start = Date.parse(validStart);
  const end = Date.parse(validEnd);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return end > start ? null : VALID_RANGE_ERROR;
};

/** Creates an empty guided-editor state for a new discussion. */
const createDefaultGuidedContent = (): GuidedContentState => ({
  synopsis: '', meteorologicalSetup: '', severeWeatherExpectations: '', timing: '',
  regionalBreakdown: '', additionalConsiderations: '',
});

/** Returns the existing valid-end time or a default 24-hour discussion window in local wall-clock. */
const getInitialValidEnd = (existingDiscussion?: DiscussionData): string => {
  if (existingDiscussion?.validEnd) return isoToDatetimeLocal(existingDiscussion.validEnd);
  const end = new Date();
  end.setHours(end.getHours() + 24);
  return toDatetimeLocal(end);
};

/** Builds initial form values from saved discussion data and editor defaults, using local wall-clock times. */
export const getDiscussionFormDefaults = (existingDiscussion?: DiscussionData): DiscussionFormDefaults => ({
  mode: existingDiscussion?.mode ?? 'diy',
  validStart: existingDiscussion?.validStart
    ? isoToDatetimeLocal(existingDiscussion.validStart)
    : toDatetimeLocal(new Date()),
  validEnd: getInitialValidEnd(existingDiscussion),
  forecasterName: existingDiscussion?.forecasterName ?? '',
  diyContent: existingDiscussion?.diyContent ?? '',
  guidedContent: existingDiscussion?.guidedContent ?? createDefaultGuidedContent(),
});

/** Converts form fields into the persisted discussion shape for the active editor mode. */
export const buildDiscussionDataFrom = (fields: DiscussionFormDefaults): DiscussionData => ({
  ...fields,
  diyContent: fields.mode === 'diy' ? fields.diyContent : undefined,
  guidedContent: fields.mode === 'guided' ? fields.guidedContent : undefined,
  lastModified: new Date().toISOString(),
});

/** Builds form defaults for a scope, preferring its discussion author when present. */
const buildScopeDefaults = (
  existingDiscussion: DiscussionData | undefined,
  defaultForecasterName: string,
): DiscussionFormDefaults => ({
  ...getDiscussionFormDefaults(existingDiscussion),
  forecasterName: existingDiscussion?.forecasterName ?? defaultForecasterName,
});

/** Returns true when restored content should refresh an untouched, unchanged scope. */
const shouldRefreshFromExisting = (
  previousExisting: DiscussionData | undefined,
  existingDiscussion: DiscussionData | undefined,
  hasUnsavedChanges: boolean,
): existingDiscussion is DiscussionData => {
  if (previousExisting === existingDiscussion) return false;
  if (hasUnsavedChanges) return false;
  return existingDiscussion !== undefined;
};

const resetDiscussionScopeDraft = ({
  drafts,
  discussionKey,
  existingDiscussion,
  defaultForecasterName,
  applyFields,
}: {
  drafts: Map<string, DiscussionFormDefaults>;
  discussionKey: string;
  existingDiscussion: DiscussionData | undefined;
  defaultForecasterName: string;
  applyFields: (fields: DiscussionFormDefaults, hasChanges: boolean) => void;
}) => {
  drafts.delete(discussionKey);
  applyFields(buildScopeDefaults(existingDiscussion, defaultForecasterName), false);
};

/** Loads a newly selected scope while preserving the outgoing unsaved fields. */
const switchDiscussionScopeDraft = (options: {
  drafts: Map<string, DiscussionFormDefaults>;
  discussionKey: string;
  previousKey: string;
  existingDiscussion: DiscussionData | undefined;
  defaultForecasterName: string;
  fields: DiscussionFormDefaults;
  hasUnsavedChanges: boolean;
  applyFields: (fields: DiscussionFormDefaults, hasChanges: boolean) => void;
}) => {
  const {
    drafts, discussionKey, previousKey, existingDiscussion,
    defaultForecasterName, fields, hasUnsavedChanges, applyFields,
  } = options;
  if (hasUnsavedChanges) drafts.set(previousKey, fields);
  const saved = drafts.get(discussionKey);
  // Loading a saved scope restores its fields, but does not make them edited.
  // Only an explicit field handler should arm autosave.
  applyFields(saved ?? buildScopeDefaults(existingDiscussion, defaultForecasterName), false);
};

/**
 * Resets the editor after a forecast import. An import replaces the whole cycle,
 * including its discussions, so unsaved fields for every scope describe data that
 * no longer exists. Keeping any of them would let a later scope switch or autosave
 * overwrite the imported discussion with stale text, so all drafts are cleared.
 */
const resetDiscussionScopeAfterImport = (options: {
  drafts: Map<string, DiscussionFormDefaults>;
  discussionKey: string;
  resetToken: number;
  previousResetTokenRef: { current: number };
  previousKeyRef: { current: string };
  existingDiscussion?: DiscussionData;
  defaultForecasterName: string;
  applyFields: (fields: DiscussionFormDefaults, hasChanges: boolean) => void;
}) => {
  const {
    drafts, discussionKey, resetToken, previousResetTokenRef, previousKeyRef,
    existingDiscussion, defaultForecasterName, applyFields,
  } = options;
  drafts.clear();
  resetDiscussionScopeDraft({ drafts, discussionKey, existingDiscussion, defaultForecasterName, applyFields });
  previousResetTokenRef.current = resetToken;
  previousKeyRef.current = discussionKey;
};

/** Keeps unsaved discussion fields isolated while the user changes discussion scope. */
const useDiscussionScopeDrafts = (options: {
  discussionKey: string;
  resetToken: number;
  existingDiscussion?: DiscussionData;
  defaultForecasterName: string;
  fields: DiscussionFormDefaults;
  hasUnsavedChanges: boolean;
  applyFields: (fields: DiscussionFormDefaults, hasChanges: boolean) => void;
}) => {
  const { discussionKey, resetToken, existingDiscussion, defaultForecasterName, fields, hasUnsavedChanges, applyFields } = options;
  const previousKeyRef = useRef(discussionKey);
  const previousResetTokenRef = useRef(resetToken);
  const previousExistingRef = useRef(existingDiscussion);
  const scopeChangedRef = useRef(false);
  const draftsRef = useRef(new Map<string, DiscussionFormDefaults>());

  useEffect(() => {
    const previousExisting = previousExistingRef.current;
    previousExistingRef.current = existingDiscussion;
    if (previousResetTokenRef.current !== resetToken) {
      resetDiscussionScopeAfterImport({
        drafts: draftsRef.current,
        discussionKey,
        resetToken,
        previousResetTokenRef,
        previousKeyRef,
        existingDiscussion,
        defaultForecasterName,
        applyFields,
      });
      scopeChangedRef.current = true;
      return;
    }
    const previousKey = previousKeyRef.current;
    if (previousKey !== discussionKey) {
      scopeChangedRef.current = true;
      switchDiscussionScopeDraft({
        drafts: draftsRef.current,
        discussionKey,
        previousKey,
        existingDiscussion,
        defaultForecasterName,
        fields,
        hasUnsavedChanges,
        applyFields,
      });
      previousKeyRef.current = discussionKey;
      return;
    }
    // A restored draft can arrive after mount (for example after a workspace
    // switch), so refresh an untouched form when its scope receives content.
    if (!shouldRefreshFromExisting(previousExisting, existingDiscussion, hasUnsavedChanges)) return;
    if (draftsRef.current.has(discussionKey)) return;
    applyFields(buildScopeDefaults(existingDiscussion, defaultForecasterName), false);
  }, [discussionKey, resetToken, existingDiscussion, defaultForecasterName, hasUnsavedChanges, fields, applyFields]);

  useEffect(() => {
    if (scopeChangedRef.current) { scopeChangedRef.current = false; return; }
    if (previousKeyRef.current === discussionKey && hasUnsavedChanges) draftsRef.current.set(discussionKey, fields);
  }, [discussionKey, hasUnsavedChanges, fields]);
};

/** Manages editable discussion fields and persists changes for the active scope. */
const useDiscussionFormState = ({ existingDiscussion, defaultForecasterName, discussionKey, dispatch, resetToken = 0 }: DiscussionFormStateOptions) => {
  const initial = buildScopeDefaults(existingDiscussion, defaultForecasterName);
  const [mode, setMode] = useState<DiscussionMode>(initial.mode);
  const [validStart, setValidStart] = useState(initial.validStart);
  const [validEnd, setValidEnd] = useState(initial.validEnd);
  const [forecasterName, setForecasterName] = useState(initial.forecasterName);
  const [diyContent, setDiyContent] = useState(initial.diyContent);
  const [guidedContent, setGuidedContent] = useState<GuidedContentState>(initial.guidedContent);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const fields = useMemo(
    () => ({ mode, validStart, validEnd, forecasterName, diyContent, guidedContent }),
    [mode, validStart, validEnd, forecasterName, diyContent, guidedContent],
  );
  const applyFields = useCallback((next: DiscussionFormDefaults, hasChanges: boolean) => {
    setMode(next.mode); setValidStart(next.validStart); setValidEnd(next.validEnd);
    setForecasterName(next.forecasterName); setDiyContent(next.diyContent); setGuidedContent(next.guidedContent);
    setHasUnsavedChanges(hasChanges);
  }, []);
  useDiscussionScopeDrafts({ discussionKey, resetToken, existingDiscussion, defaultForecasterName, fields, hasUnsavedChanges, applyFields });

  const persist = useCallback((next: DiscussionFormDefaults) => dispatch(updateDiscussionDraft({ scopeId: discussionKey, draft: {
    ...next, diyContent: next.mode === 'diy' ? next.diyContent : undefined,
    guidedContent: next.mode === 'guided' ? next.guidedContent : undefined, lastModified: new Date().toISOString(),
  } })), [discussionKey, dispatch]);
  const update = useCallback((next: DiscussionFormDefaults) => { setHasUnsavedChanges(true); persist(next); }, [persist]);
  const handleModeChange = useCallback((value: string) => { const next = { ...fields, mode: value as DiscussionMode }; setMode(next.mode); update(next); }, [fields, update]);
  const handleValidStart = useCallback((value: string) => { const next = { ...fields, validStart: value }; setValidStart(value); update(next); }, [fields, update]);
  const handleValidEnd = useCallback((value: string) => { const next = { ...fields, validEnd: value }; setValidEnd(value); update(next); }, [fields, update]);
  const handleForecasterName = useCallback((value: string) => { const next = { ...fields, forecasterName: value }; setForecasterName(value); update(next); }, [fields, update]);
  const handleDiy = useCallback((value: string) => { const next = { ...fields, diyContent: value }; setDiyContent(value); update(next); }, [fields, update]);
  const handleGuided = useCallback((value: GuidedContentState) => { const next = { ...fields, guidedContent: value }; setGuidedContent(value); update(next); }, [fields, update]);
  return { mode, validStart, validEnd, forecasterName, diyContent, guidedContent, hasUnsavedChanges, setHasUnsavedChanges,
    handleModeChange, handleValidStart, handleValidEnd, handleForecasterName, handleDiy, handleGuided } as const;
};

export default useDiscussionFormState;
