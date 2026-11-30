import { useState, useEffect, useCallback } from "react";
import {
  Link,
  data,
  isRouteErrorResponse,
  useFetcher,
  useNavigate,
} from "react-router";
import { AlertTriangle, Clock, Github } from "lucide-react";
import { z } from "zod";
import type { Route } from "./+types/courses.$slug.lessons.$lessonId";
import {
  coursePermissions,
  type Capability,
  type CourseRef,
  type DenialReason,
} from "~/modules/permissions/course-permissions.server";
import { lessonNotes } from "~/modules/lesson-notes/index.server";
import {
  calculateWatchProgress,
  getCommentById,
  getCourseWithDetails,
  getLastWatchPosition,
  getLessonById,
  getLessonProgress,
  getLessonProgressForCourse,
  getModuleById,
  getRenderedLessonThread,
  getUserById,
  markLessonComplete,
  markLessonInProgress,
} from "~/modules/lesson-viewer/lesson.server";
import {
  getBestAttempt,
  getQuizById,
  getQuizForViewer,
  scoreQuizAttempt,
} from "~/modules/lesson-viewer/quiz.server";
import {
  createComment,
  deleteComment,
  editComment,
} from "~/lib/comments.server";
import { defaultNotifications } from "~/lib/notifications.server";
import { isBookmarked, toggleBookmark } from "~/lib/bookmarks.server";
import { renderMarkdown } from "~/lib/markdown.server";
import { formatDuration } from "~/lib/utils";
import { parseFormData } from "~/lib/validation";
import { db } from "~/db";
import { LessonProgressStatus } from "~/db/schema";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { YouTubePlayer } from "~/components/youtube-player";
import { LessonBottomPanel } from "~/components/lesson-bottom-panel";
import {
  CurriculumSidebar,
  LessonBreadcrumb,
} from "~/components/lesson-curriculum-sidebar";
import { LockedLesson } from "~/components/lesson-locked-view";
import {
  BookmarkToggle,
  LessonCompletionControl,
  LessonPrevNextNav,
} from "~/components/lesson-navigation";
import { QuizSection } from "~/components/lesson-quiz-section";

const positiveIntSchema = z.coerce.number().int().positive();

const submitQuizSchema = z.object({
  intent: z.literal("submit-quiz"),
  quizId: positiveIntSchema,
});

const createCommentSchema = z.object({
  intent: z.literal("create-comment"),
  body: z.string(),
  parentId: z.coerce.number().int().optional(),
});

const editCommentSchema = z.object({
  intent: z.literal("edit-comment"),
  commentId: z.coerce.number().int(),
  body: z.string(),
});

const deleteCommentSchema = z.object({
  intent: z.literal("delete-comment"),
  commentId: z.coerce.number().int(),
});

function lessonRef(params: { slug: string; lessonId: string }): CourseRef {
  return { slug: params.slug, lessonId: params.lessonId };
}

const INTENT_CAPABILITY: Record<string, Capability | undefined> = {
  "create-comment": "view",
  "edit-comment": "view",
  "delete-comment": "view",
  "toggle-bookmark": "view",
  "save-note": "view",
  "mark-complete": "take",
  "submit-quiz": "take",
};

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData?.lesson?.title ?? "Lesson";
  const courseTitle = loaderData?.course?.title ?? "Course";
  return [{ title: `${title} — ${courseTitle} — Cadence` }];
}

function flattenCourseLessons(course: {
  modules: Array<{
    id: number;
    title: string;
    lessons: Array<{ id: number; title: string; moduleId: number }>;
  }>;
}) {
  return course.modules.flatMap((mod) =>
    mod.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      moduleId: mod.id,
      moduleTitle: mod.title,
    }))
  );
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const decisions = await coursePermissions.getCourseDecisions(
    request,
    lessonRef(params)
  );
  if (!decisions.found) {
    throw data("Lesson not found", { status: 404 });
  }

  const { course, person, enrolled, view, take, manage } = decisions;
  const currentUserId = person?.id ?? null;
  const parsedLessonId = positiveIntSchema.safeParse(params.lessonId);
  if (!parsedLessonId.success) {
    throw data("Lesson not found", { status: 404 });
  }
  const lessonId = parsedLessonId.data;

  const courseWithDetails = getCourseWithDetails(course.id);
  const lesson = getLessonById(lessonId);
  const mod = lesson ? getModuleById(lesson.moduleId) : undefined;
  if (!courseWithDetails || !lesson || !mod) {
    throw data("Lesson not found", { status: 404 });
  }

  const curriculum = courseWithDetails.modules.map((item) => ({
    id: item.id,
    title: item.title,
    lessons: item.lessons.map((itemLesson) => ({
      id: itemLesson.id,
      title: itemLesson.title,
    })),
  }));

  if (!view.allowed) {
    const lockedReason: DenialReason = view.reason;
    return {
      view: "locked" as const,
      course: {
        id: courseWithDetails.id,
        title: courseWithDetails.title,
        slug: courseWithDetails.slug,
      },
      curriculum,
      module: { id: mod.id, title: mod.title },
      lesson: { id: lesson.id, title: lesson.title },
      enrolled,
      lockedReason,
    };
  }

  let lessonStatus: string | null = null;
  let lastWatchPosition = 0;
  let watchProgress = 0;
  const lessonProgressMap: Record<number, string> = {};

  if (currentUserId && take.allowed) {
    markLessonInProgress(currentUserId, lessonId);
    lessonStatus = getLessonProgress(currentUserId, lessonId)?.status ?? null;
    for (const record of getLessonProgressForCourse(currentUserId, course.id)) {
      lessonProgressMap[record.lessonId] = record.status;
    }
    if (lesson.videoUrl) {
      lastWatchPosition = getLastWatchPosition(currentUserId, lessonId);
      const videoDurationSeconds = (lesson.durationMinutes ?? 0) * 60;
      if (videoDurationSeconds > 0) {
        watchProgress = calculateWatchProgress(
          currentUserId,
          lessonId,
          videoDurationSeconds
        );
      }
    }
  }

  const instructor = getUserById(course.instructorId);
  const comments = await getRenderedLessonThread(lessonId);
  const bookmarked = currentUserId
    ? isBookmarked(db, currentUserId, lessonId)
    : false;
  const note = currentUserId
    ? lessonNotes.get(currentUserId, lessonId)
    : undefined;
  const contentHtml = lesson.content
    ? await renderMarkdown(lesson.content)
    : null;

  const allLessons = flattenCourseLessons(courseWithDetails);
  const currentIndex = allLessons.findIndex((item) => item.id === lessonId);
  const prevLesson = currentIndex > 0 ? allLessons[currentIndex - 1] : null;
  const nextLesson =
    currentIndex < allLessons.length - 1 ? allLessons[currentIndex + 1] : null;

  const quiz = getQuizForViewer(lessonId);
  const best =
    quiz && currentUserId ? getBestAttempt(currentUserId, quiz.id) : null;
  const bestAttempt = best ? { score: best.score, passed: best.passed } : null;

  return {
    view: "full" as const,
    course: {
      id: courseWithDetails.id,
      title: courseWithDetails.title,
      slug: courseWithDetails.slug,
    },
    curriculum,
    module: { id: mod.id, title: mod.title },
    lesson,
    contentHtml,
    lessonStatus,
    enrolled,
    currentUserId,
    prevLesson,
    nextLesson,
    quiz,
    bestAttempt,
    lastWatchPosition,
    watchProgress,
    lessonProgressMap,
    comments,
    canModerate: manage.allowed,
    instructorName: instructor?.name ?? "your instructor",
    bookmarked,
    note: note ? { body: note.body, updatedAt: note.updatedAt } : null,
  };
}

export async function action({ params, request }: Route.ActionArgs) {
  const formData = await request.formData();
  const intent = formData.get("intent");
  const capability =
    typeof intent === "string" ? INTENT_CAPABILITY[intent] : undefined;
  if (!capability) {
    throw data("Invalid action", { status: 400 });
  }

  const ref = lessonRef(params);
  const { person } = await coursePermissions.requireCapability(
    request,
    capability,
    ref
  );
  const currentUserId = person.id;
  const parsedLessonId = positiveIntSchema.safeParse(params.lessonId);
  if (!parsedLessonId.success) {
    throw data("Lesson not found", { status: 404 });
  }
  const lessonId = parsedLessonId.data;

  if (
    intent === "create-comment" ||
    intent === "edit-comment" ||
    intent === "delete-comment"
  ) {
    try {
      if (intent === "create-comment") {
        const parsed = parseFormData(formData, createCommentSchema);
        if (!parsed.success) {
          return { ok: false, error: "Enter a comment before posting." };
        }
        const created = await createComment(
          db,
          currentUserId,
          lessonId,
          parsed.data.parentId ?? null,
          parsed.data.body,
          new Date(),
          await defaultNotifications()
        );
        return created.ok ? { ok: true } : created;
      }

      if (intent === "edit-comment") {
        const parsed = parseFormData(formData, editCommentSchema);
        if (!parsed.success) {
          return { ok: false, error: "Enter a comment before saving." };
        }
        const existing = getCommentById(parsed.data.commentId);
        if (!existing || existing.lessonId !== lessonId) {
          throw data("Comment not found", { status: 404 });
        }
        const edited = editComment(
          db,
          parsed.data.commentId,
          currentUserId,
          parsed.data.body,
          new Date()
        );
        return edited.ok ? { ok: true } : edited;
      }

      const parsed = parseFormData(formData, deleteCommentSchema);
      if (!parsed.success) {
        return { ok: false, error: "Could not delete that comment." };
      }
      const existing = getCommentById(parsed.data.commentId);
      if (!existing || existing.lessonId !== lessonId) {
        throw data("Comment not found", { status: 404 });
      }
      const decisions = coursePermissions.decide(person, ref);
      const canModerate = decisions.found && decisions.manage.allowed;
      const deleted = await deleteComment(
        db,
        parsed.data.commentId,
        currentUserId,
        canModerate,
        new Date(),
        await defaultNotifications()
      );
      return deleted.ok ? { ok: true } : deleted;
    } catch (error) {
      if (error instanceof Error) return { ok: false, error: error.message };
      throw error;
    }
  }

  if (intent === "toggle-bookmark") {
    const bookmarked = toggleBookmark(db, currentUserId, lessonId, new Date());
    return { ok: true, bookmarked };
  }

  if (intent === "save-note") {
    const saved = lessonNotes.saveFromForm({
      studentId: currentUserId,
      lessonId,
      formData,
      now: new Date(),
    });
    return saved.ok ? { ok: true } : saved;
  }

  if (intent === "mark-complete") {
    markLessonComplete(currentUserId, lessonId, new Date());
    return { success: true };
  }

  if (intent === "submit-quiz") {
    const parsedQuiz = parseFormData(formData, submitQuizSchema);
    if (!parsedQuiz.success) throw data("Invalid quiz ID", { status: 400 });
    const { quizId } = parsedQuiz.data;
    const quiz = getQuizById(quizId);
    if (!quiz || quiz.lessonId !== lessonId) {
      throw data("Quiz not found", { status: 404 });
    }
    const selectedAnswers: Record<number, number> = {};
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("question-")) {
        const questionId = positiveIntSchema.safeParse(
          key.slice("question-".length)
        );
        const optionId = positiveIntSchema.safeParse(value);
        if (questionId.success && optionId.success) {
          selectedAnswers[questionId.data] = optionId.data;
        }
      }
    }
    const result = scoreQuizAttempt(currentUserId, quizId, selectedAnswers);
    if (!result) throw data("Failed to score quiz", { status: 500 });
    return { quizResult: result };
  }

  throw data("Invalid action", { status: 400 });
}

const AUTOPLAY_KEY = "cadence-autoplay";

function useAutoplay() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(AUTOPLAY_KEY) === "true");
    } catch {
      /* silently fail */
    }
  }, []);

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTOPLAY_KEY, String(next));
      } catch {
        /* silently fail */
      }
      return next;
    });
  }, []);

  return [enabled, toggle] as const;
}

type LessonLoaderData = Route.ComponentProps["loaderData"];

export default function LessonViewer({ loaderData }: Route.ComponentProps) {
  if (loaderData.view === "locked") {
    return (
      <LockedLesson
        course={loaderData.course}
        curriculum={loaderData.curriculum}
        mod={loaderData.module}
        lesson={loaderData.lesson}
        enrolled={loaderData.enrolled}
        lockedReason={loaderData.lockedReason}
      />
    );
  }
  return <FullLesson data={loaderData} />;
}

function FullLesson({
  data: lessonData,
}: {
  data: Extract<LessonLoaderData, { view: "full" }>;
}) {
  const {
    course,
    curriculum,
    module: mod,
    lesson,
    contentHtml,
    lessonStatus,
    enrolled,
    currentUserId,
    prevLesson,
    nextLesson,
    quiz,
    bestAttempt,
    lastWatchPosition,
    watchProgress,
    lessonProgressMap,
    comments,
    canModerate,
    instructorName,
    bookmarked,
    note,
  } = lessonData;
  const [autoplay, toggleAutoplay] = useAutoplay();
  const fetcher = useFetcher({ key: `mark-complete-${lesson.id}` });
  const quizFetcher = useFetcher({ key: `quiz-${lesson.id}` });
  const navigate = useNavigate();

  const isMarking =
    fetcher.state !== "idle" &&
    fetcher.formData?.get("intent") === "mark-complete";
  const justCompleted = fetcher.data?.success;
  const isCompleted =
    lessonStatus === LessonProgressStatus.Completed || justCompleted;

  useEffect(() => {
    if (justCompleted && nextLesson) {
      navigate(`/courses/${course.slug}/lessons/${nextLesson.id}`);
    }
  }, [justCompleted, nextLesson, course.slug, navigate]);

  const quizResult = quizFetcher.data?.quizResult ?? null;
  const isSubmittingQuiz = quizFetcher.state !== "idle";

  return (
    <div className="flex">
      <CurriculumSidebar
        course={course}
        curriculum={curriculum}
        currentLessonId={lesson.id}
        lessonProgressMap={lessonProgressMap}
        enrolled={enrolled}
      />

      <div className="flex-1 p-6 lg:p-8">
        <LessonBreadcrumb
          course={course}
          mod={mod}
          lessonTitle={lesson.title}
        />

        <div className="mx-auto max-w-4xl">
          <div className="mb-2 flex items-start justify-between gap-3">
            <h1 className="text-3xl font-bold">{lesson.title}</h1>
            {currentUserId && <BookmarkToggle bookmarked={bookmarked} />}
          </div>
          <div className="mb-6 flex items-center gap-3">
            {lesson.durationMinutes && (
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <Clock className="size-4" />
                {formatDuration(lesson.durationMinutes, true, false, false)}
              </div>
            )}
            {lesson.githubRepoUrl && (
              <a
                href={lesson.githubRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button variant="outline" size="sm">
                  <Github className="mr-1.5 size-4" />
                  Open Code
                </Button>
              </a>
            )}
          </div>

          {lesson.videoUrl && (
            <YouTubePlayer
              videoUrl={lesson.videoUrl}
              lessonId={lesson.id}
              title={lesson.title}
              startPosition={lastWatchPosition}
              durationMinutes={lesson.durationMinutes}
              watchProgress={watchProgress}
              trackingEnabled={enrolled && !!currentUserId}
              autoplay={autoplay}
              onToggleAutoplay={toggleAutoplay}
            />
          )}

          {contentHtml && (
            <div
              className="prose prose-neutral dark:prose-invert mb-8 max-w-none"
              // oxlint-disable-next-line react/no-danger -- the instructor wrote this Markdown
              dangerouslySetInnerHTML={{ __html: contentHtml }}
            />
          )}

          {!contentHtml && !lesson.videoUrl && (
            <Card className="mb-8">
              <CardContent className="py-12 text-center text-muted-foreground">
                No content has been added to this lesson yet.
              </CardContent>
            </Card>
          )}

          {quiz && enrolled && currentUserId && (
            <QuizSection
              quiz={quiz}
              bestAttempt={bestAttempt}
              quizResult={quizResult}
              quizFetcher={quizFetcher}
              isSubmitting={isSubmittingQuiz}
            />
          )}

          {enrolled && currentUserId && (
            <LessonCompletionControl
              courseSlug={course.slug}
              nextLesson={nextLesson}
              isCompleted={isCompleted}
              isMarking={isMarking}
              fetcher={fetcher}
            />
          )}

          <LessonBottomPanel
            key={`${lesson.id}-${currentUserId ?? "guest"}`}
            comments={comments}
            currentUserId={currentUserId}
            canModerate={canModerate}
            canPost
            instructorName={instructorName}
            note={note}
          />

          <LessonPrevNextNav
            course={course}
            prevLesson={prevLesson}
            nextLesson={nextLesson}
          />
        </div>
      </div>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading this lesson.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      title = "Lesson not found";
      message =
        "The lesson you're looking for doesn't exist or may have been removed.";
    } else if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Link to="/courses">
            <Button variant="outline">Browse Courses</Button>
          </Link>
          <Link to="/dashboard">
            <Button>My Dashboard</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
