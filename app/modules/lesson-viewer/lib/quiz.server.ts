import { and, desc, eq } from "drizzle-orm";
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

  return {
    id: quizRecord.id,
    title: quizRecord.title,
    passingScore: quizRecord.passingScore,
    questions: questions.map((question) => {
      const options = db
        .select()
        .from(quizOptions)
        .where(eq(quizOptions.questionId, question.id))
        .all();
      return {
        id: question.id,
        questionText: question.questionText,
        questionType: question.questionType,
        position: question.position,
        options: options.map((option) => ({
          id: option.id,
          optionText: option.optionText,
        })),
      };
    }),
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

function findCorrectOptionId(questionId: number): number | null {
  const correctOpt = db
    .select()
    .from(quizOptions)
    .where(
      and(
        eq(quizOptions.questionId, questionId),
        eq(quizOptions.isCorrect, true)
      )
    )
    .get();
  return correctOpt?.id ?? null;
}

function gradeQuestion(
  questionId: number,
  selected: number | undefined
): QuestionResult {
  if (!selected) {
    return {
      questionId,
      correct: false,
      selectedOptionId: null,
      correctOptionId: null,
    };
  }
  const correctOptionId = findCorrectOptionId(questionId);
  return {
    questionId,
    correct: selected === correctOptionId,
    selectedOptionId: selected,
    correctOptionId,
  };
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

  const questionResults = questions.map((question) =>
    gradeQuestion(question.id, selectedAnswers[question.id])
  );
  const correct = questionResults.filter((item) => item.correct).length;
  const total = questions.length;
  const scoreValue = total > 0 ? correct / total : 0;
  const passed = scoreValue > 0.7;

  const attempt = db
    .insert(quizAttempts)
    .values({ userId, quizId, score: scoreValue, passed })
    .returning()
    .get();

  for (const result of questionResults) {
    if (result.selectedOptionId !== null) {
      db.insert(quizAnswers)
        .values({
          attemptId: attempt.id,
          questionId: result.questionId,
          selectedOptionId: result.selectedOptionId,
        })
        .run();
    }
  }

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
