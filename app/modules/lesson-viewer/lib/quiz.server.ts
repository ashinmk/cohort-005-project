import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "~/db";
import {
  quizAnswers,
  quizAttempts,
  quizOptions,
  quizQuestions,
  quizzes,
} from "~/db/schema";

export type QuestionResult = {
  questionId: number;
  correct: boolean;
  selectedOptionId: number | null;
  correctOptionId: number | null;
};

export function getQuizByLessonId(lessonId: number) {
  return db.select().from(quizzes).where(eq(quizzes.lessonId, lessonId)).get();
}

export function getQuizById(quizId: number) {
  return db.select().from(quizzes).where(eq(quizzes.id, quizId)).get();
}

export function getQuizForViewer(lessonId: number) {
  const quizRecord = getQuizByLessonId(lessonId);
  if (!quizRecord) return null;

  const questions = db
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizId, quizRecord.id))
    .orderBy(quizQuestions.position)
    .all();

  const questionIds = questions.map((question) => question.id);
  const allOptions =
    questionIds.length > 0
      ? db
          .select()
          .from(quizOptions)
          .where(inArray(quizOptions.questionId, questionIds))
          .all()
      : [];

  const optionsByQuestion = new Map<
    number,
    Array<{ id: number; optionText: string }>
  >();
  for (const option of allOptions) {
    const list = optionsByQuestion.get(option.questionId) ?? [];
    list.push({ id: option.id, optionText: option.optionText });
    optionsByQuestion.set(option.questionId, list);
  }

  return {
    id: quizRecord.id,
    title: quizRecord.title,
    passingScore: quizRecord.passingScore,
    questions: questions.map((question) => ({
      id: question.id,
      questionText: question.questionText,
      questionType: question.questionType,
      position: question.position,
      options: optionsByQuestion.get(question.id) ?? [],
    })),
  };
}

export function getBestAttempt(userId: number, quizId: number) {
  return db
    .select()
    .from(quizAttempts)
    .where(
      and(eq(quizAttempts.userId, userId), eq(quizAttempts.quizId, quizId))
    )
    .orderBy(desc(quizAttempts.score))
    .limit(1)
    .get();
}

function calculateGrade(score: number): string {
  if (score >= 0.9) return "A";
  if (score >= 0.8) return "B";
  if (score >= 0.7) return "C";
  if (score >= 0.6) return "D";
  return "F";
}

function findCorrectOptionsByQuestion(
  questionIds: number[]
): Map<number, number> {
  const correctByQuestion = new Map<number, number>();
  if (questionIds.length === 0) return correctByQuestion;

  const rows = db
    .select({
      questionId: quizOptions.questionId,
      id: quizOptions.id,
    })
    .from(quizOptions)
    .where(
      and(
        inArray(quizOptions.questionId, questionIds),
        eq(quizOptions.isCorrect, true)
      )
    )
    .all();

  for (const row of rows) {
    correctByQuestion.set(row.questionId, row.id);
  }
  return correctByQuestion;
}

function gradeQuestion(
  questionId: number,
  selected: number | undefined,
  correctOptionId: number | null
): QuestionResult {
  if (!selected) {
    return {
      questionId,
      correct: false,
      selectedOptionId: null,
      correctOptionId: null,
    };
  }
  return {
    questionId,
    correct: selected === correctOptionId,
    selectedOptionId: selected,
    correctOptionId,
  };
}

function recordQuizAttempt(input: {
  userId: number;
  quizId: number;
  score: number;
  passed: boolean;
  questionResults: QuestionResult[];
}) {
  const { userId, quizId, score, passed, questionResults } = input;
  return db.transaction((tx) => {
    const inserted = tx
      .insert(quizAttempts)
      .values({ userId, quizId, score, passed })
      .returning()
      .get();

    const answerRows = questionResults.flatMap((result) =>
      result.selectedOptionId !== null
        ? [
            {
              attemptId: inserted.id,
              questionId: result.questionId,
              selectedOptionId: result.selectedOptionId,
            },
          ]
        : []
    );

    if (answerRows.length > 0) {
      tx.insert(quizAnswers).values(answerRows).run();
    }

    return inserted;
  });
}

export function scoreQuizAttempt(
  userId: number,
  quizId: number,
  selectedAnswers: Record<number, number>
) {
  const quiz = getQuizById(quizId);
  if (!quiz) return null;

  const questions = db
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizId, quizId))
    .orderBy(quizQuestions.position)
    .all();

  const correctByQuestion = findCorrectOptionsByQuestion(
    questions.map((question) => question.id)
  );
  const questionResults = questions.map((question) =>
    gradeQuestion(
      question.id,
      selectedAnswers[question.id],
      correctByQuestion.get(question.id) ?? null
    )
  );
  const correct = questionResults.filter((item) => item.correct).length;
  const total = questions.length;
  const scoreValue = total > 0 ? correct / total : 0;
  const passed = scoreValue > 0.7;

  const attempt = recordQuizAttempt({
    userId,
    quizId,
    score: scoreValue,
    passed,
    questionResults,
  });

  return {
    attemptId: attempt.id,
    score: scoreValue,
    passed,
    grade: calculateGrade(scoreValue),
    totalCorrect: correct,
    totalQuestions: total,
    questionResults,
  };
}
