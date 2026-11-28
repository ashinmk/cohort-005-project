import { useEffect, useRef, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  Check,
  ExternalLink,
  Lock,
  MessageSquare,
  NotebookPen,
} from "lucide-react";
import {
  CommentThread,
  type RenderedComment,
} from "~/components/comment-thread";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Textarea } from "~/components/ui/textarea";
import { cn, formatRelativeTime } from "~/lib/utils";
import {
  countDiscussionComments,
  getNoteDraftState,
  resolveLessonPanelTab,
  type LessonPanelTab,
  type NoteDraftState,
} from "~/modules/lesson-notes";

export type LessonNoteData = {
  body: string;
  updatedAt: string;
} | null;

function NoteStatusBadge({
  draft,
  note,
}: {
  draft: NoteDraftState;
  note: LessonNoteData;
}) {
  if (draft.status === "too-long") {
    return (
      <span className="text-xs font-medium text-destructive">
        Over character limit
      </span>
    );
  }
  if (draft.status === "unsaved") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
        <span className="size-1.5 rounded-full bg-current" />
        Unsaved changes
      </span>
    );
  }
  if (draft.status === "saved" && note) {
    return (
      <span
        suppressHydrationWarning
        className="inline-flex items-center gap-1 text-xs text-muted-foreground"
      >
        <Check className="size-3.5 text-green-600 dark:text-green-400" />
        Saved {formatRelativeTime(note.updatedAt)}
      </span>
    );
  }
  return null;
}

function NoteEditorFooter({
  draft,
  isSaving,
  hasSavedNote,
  error,
  onDiscard,
}: {
  draft: NoteDraftState;
  isSaving: boolean;
  hasSavedNote: boolean;
  error?: string;
  onDiscard: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" size="sm" disabled={isSaving || !draft.canSave}>
        {isSaving ? "Saving..." : "Save note"}
      </Button>

      {draft.isDirty && hasSavedNote && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onDiscard}
          disabled={isSaving}
        >
          Discard
        </Button>
      )}

      {error && <span className="text-sm text-destructive">{error}</span>}

      <div className="ml-auto flex items-center gap-3">
        <span className="hidden text-xs text-muted-foreground sm:inline">
          Ctrl/⌘ + Enter to save
        </span>
        <span
          className={cn(
            "text-xs tabular-nums",
            draft.isTooLong
              ? "font-medium text-destructive"
              : "text-muted-foreground"
          )}
        >
          {draft.length.toLocaleString("en")} /{" "}
          {draft.maxLength.toLocaleString("en")}
        </span>
      </div>
    </div>
  );
}

function useNoteSaveFeedback(
  state: string,
  data: { ok: boolean; error?: string } | undefined,
  onSaved: () => void
) {
  const lastHandledRef = useRef(data);

  useEffect(() => {
    if (state !== "idle" || !data || data === lastHandledRef.current) return;
    lastHandledRef.current = data;
    if (data.error) {
      toast.error(data.error);
    } else if (data.ok) {
      onSaved();
      toast.success("Note saved");
    }
  }, [state, data, onSaved]);
}

function NoteEditorHeader({
  draft,
  note,
}: {
  draft: NoteDraftState;
  note: LessonNoteData;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Lock className="size-3.5" />
        Private to you — instructors and other students cannot see your notes.
      </span>
      <NoteStatusBadge draft={draft} note={note} />
    </div>
  );
}

function LessonNotesEditor({ note }: { note: LessonNoteData }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const formRef = useRef<HTMLFormElement>(null);
  const [body, setBody] = useState(note?.body ?? "");
  const isSaving = fetcher.state !== "idle";
  const draft = getNoteDraftState(body, note?.body ?? null);

  useNoteSaveFeedback(fetcher.state, fetcher.data, () =>
    setBody((current) => current.trim())
  );

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      if (draft.canSave && !isSaving) {
        event.preventDefault();
        formRef.current?.requestSubmit();
      }
    }
  }

  return (
    <div className="space-y-3">
      <NoteEditorHeader draft={draft} note={note} />
      <fetcher.Form ref={formRef} method="post" className="space-y-3">
        <input type="hidden" name="intent" value="save-note" />
        <Textarea
          name="body"
          rows={6}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Jot down key takeaways, timestamps, or reminders for yourself..."
          aria-label="Lesson notes"
          className={cn(
            "min-h-36 resize-y",
            draft.isTooLong &&
              "border-destructive focus-visible:ring-destructive/30"
          )}
        />
        <NoteEditorFooter
          draft={draft}
          isSaving={isSaving}
          hasSavedNote={note !== null}
          error={fetcher.data?.error}
          onDiscard={() => note && setBody(note.body)}
        />
      </fetcher.Form>
    </div>
  );
}

function LessonPanelHeader({
  commentCount,
  canUseNotes,
  hasSavedNote,
  activeTab,
}: {
  commentCount: number;
  canUseNotes: boolean;
  hasSavedNote: boolean;
  activeTab: LessonPanelTab;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-6 py-3">
      <TabsList>
        <TabsTrigger value="discussion">
          <MessageSquare className="size-4" />
          Discussion
          {commentCount > 0 && (
            <span className="ml-0.5 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">
              {commentCount}
            </span>
          )}
        </TabsTrigger>

        {canUseNotes && (
          <TabsTrigger value="notes">
            <NotebookPen className="size-4" />
            My Notes
            {hasSavedNote && (
              <span
                className="size-1.5 rounded-full bg-primary"
                title="You have a saved note on this lesson"
              />
            )}
          </TabsTrigger>
        )}
      </TabsList>

      {canUseNotes && activeTab === "notes" && (
        <Link
          to="/saved"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          All saved notes
          <ExternalLink className="size-3" />
        </Link>
      )}
    </div>
  );
}

type LessonBottomPanelProps = {
  comments: RenderedComment[];
  currentUserId: number | null;
  canModerate: boolean;
  canPost: boolean;
  instructorName: string;
  note: LessonNoteData;
};

export function LessonBottomPanel({
  comments,
  currentUserId,
  canModerate,
  canPost,
  instructorName,
  note,
}: LessonBottomPanelProps) {
  const [searchParams] = useSearchParams();
  const canUseNotes = currentUserId !== null;
  const [activeTab, setActiveTab] = useState<LessonPanelTab>(() =>
    resolveLessonPanelTab(searchParams, canUseNotes)
  );

  return (
    <Card id="lesson-panel" className="mb-8 gap-0 overflow-hidden py-0">
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "discussion" || value === "notes") setActiveTab(value);
        }}
        className="gap-0"
      >
        <LessonPanelHeader
          commentCount={countDiscussionComments(comments)}
          canUseNotes={canUseNotes}
          hasSavedNote={note !== null}
          activeTab={activeTab}
        />
        <div className="p-6">
          <TabsContent value="discussion">
            <CommentThread
              comments={comments}
              currentUserId={currentUserId}
              canModerate={canModerate}
              canPost={canPost}
              instructorName={instructorName}
              embedded
            />
          </TabsContent>
          {canUseNotes && (
            <TabsContent value="notes">
              <LessonNotesEditor note={note} />
            </TabsContent>
          )}
        </div>
      </Tabs>
    </Card>
  );
}
