import { Link, useFetcher } from "react-router";
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "~/components/ui/button";

export function BookmarkToggle({ bookmarked }: { bookmarked: boolean }) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const isSaving = fetcher.state !== "idle";

  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="toggle-bookmark" />
      <Button type="submit" variant="outline" size="sm" disabled={isSaving}>
        {bookmarked ? (
          <BookmarkCheck className="mr-1.5 size-4" />
        ) : (
          <Bookmark className="mr-1.5 size-4" />
        )}
        {bookmarked ? "Bookmarked" : "Bookmark"}
      </Button>
    </fetcher.Form>
  );
}

type LessonCompletionProps = {
  courseSlug: string;
  nextLesson: { id: number; title: string } | null;
  isCompleted: boolean;
  isMarking: boolean;
  fetcher: ReturnType<typeof useFetcher>;
};

export function LessonCompletionControl({
  courseSlug,
  nextLesson,
  isCompleted,
  isMarking,
  fetcher,
}: LessonCompletionProps) {
  if (isCompleted) {
    return (
      <div className="mb-8 flex items-center gap-3">
        <div className="flex items-center gap-2 text-green-600">
          <CheckCircle2 className="size-5" />
          <span className="font-medium">Lesson completed</span>
        </div>
        {nextLesson && (
          <Link to={`/courses/${courseSlug}/lessons/${nextLesson.id}`}>
            <Button variant="outline" size="sm">
              Up next: {nextLesson.title}
              <ChevronRight className="ml-1 size-4" />
            </Button>
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="mb-8">
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="mark-complete" />
        <Button disabled={isMarking}>
          {nextLesson ? (
            isMarking ? (
              "Completing..."
            ) : (
              <>
                Up next: {nextLesson.title}
                <ChevronRight className="ml-1 size-4" />
              </>
            )
          ) : (
            <>
              <CheckCircle2 className="mr-2 size-4" />
              {isMarking ? "Marking..." : "Mark as Complete"}
            </>
          )}
        </Button>
      </fetcher.Form>
    </div>
  );
}

type LessonPrevNextProps = {
  course: { title: string; slug: string };
  prevLesson: { id: number; title: string } | null;
  nextLesson: { id: number; title: string } | null;
};

export function LessonPrevNextNav({
  course,
  prevLesson,
  nextLesson,
}: LessonPrevNextProps) {
  const nextHref = nextLesson
    ? `/courses/${course.slug}/lessons/${nextLesson.id}`
    : `/courses/${course.slug}`;

  return (
    <div className="flex items-center justify-between border-t pt-6">
      {prevLesson ? (
        <Link
          to={`/courses/${course.slug}/lessons/${prevLesson.id}`}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          <div>
            <div className="text-xs text-muted-foreground">Previous</div>
            <div className="font-medium text-foreground">
              {prevLesson.title}
            </div>
          </div>
        </Link>
      ) : (
        <div />
      )}

      <Link
        to={nextHref}
        className="flex items-center gap-2 text-right text-sm text-muted-foreground hover:text-foreground"
      >
        <div>
          <div className="text-xs text-muted-foreground">
            {nextLesson ? "Next" : "Back to"}
          </div>
          <div className="font-medium text-foreground">
            {nextLesson ? nextLesson.title : course.title}
          </div>
        </div>
        <ChevronRight className="size-4" />
      </Link>
    </div>
  );
}
