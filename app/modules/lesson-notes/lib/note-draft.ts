import { MAX_NOTE_LENGTH } from "~/lib/notes";

export { MAX_NOTE_LENGTH };

export type LessonPanelTab = "discussion" | "notes";

export type NoteDraftStatus = "empty" | "unsaved" | "saved" | "too-long";

export type NoteDraftState = {
  length: number;
  maxLength: number;
  isEmpty: boolean;
  isTooLong: boolean;
  isDirty: boolean;
  canSave: boolean;
  status: NoteDraftStatus;
};

/**
 * Picks which tab of the lesson bottom panel should open first.
 * Unknown values or guests who cannot take notes always fall back to discussion.
 */
export function resolveLessonPanelTab(
  searchParams: URLSearchParams,
  canUseNotes: boolean
): LessonPanelTab {
  if (canUseNotes && searchParams.get("tab") === "notes") {
    return "notes";
  }
  return "discussion";
}

/**
 * Derives editor status and button eligibility from the current draft and the
 * last saved body so the UI never stores duplicate flags.
 */
export function getNoteDraftState(
  draft: string,
  savedBody: string | null
): NoteDraftState {
  const length = draft.length;
  const trimmed = draft.trim();
  const isEmpty = trimmed.length === 0;
  const isTooLong = length > MAX_NOTE_LENGTH;
  const isDirty = trimmed !== (savedBody ?? "");
  const canSave = !isEmpty && !isTooLong && isDirty;

  let status: NoteDraftStatus;
  if (isTooLong) {
    status = "too-long";
  } else if (isDirty) {
    status = "unsaved";
  } else if (savedBody !== null) {
    status = "saved";
  } else {
    status = "empty";
  }

  return {
    length,
    maxLength: MAX_NOTE_LENGTH,
    isEmpty,
    isTooLong,
    isDirty,
    canSave,
    status,
  };
}

/**
 * Counts visible comments in a lesson thread, excluding deleted placeholders.
 */
export function countDiscussionComments(
  comments: ReadonlyArray<{
    deleted: boolean;
    replies: ReadonlyArray<{ deleted: boolean }>;
  }>
): number {
  let count = 0;
  for (const comment of comments) {
    if (!comment.deleted) count += 1;
    for (const reply of comment.replies) {
      if (!reply.deleted) count += 1;
    }
  }
  return count;
}

/**
 * Deep link to a lesson with the Notes tab open in the bottom panel.
 */
export function lessonNoteUrl(courseSlug: string, lessonId: number): string {
  return `/courses/${courseSlug}/lessons/${lessonId}?tab=notes#lesson-panel`;
}
