import { db } from "~/db";
import {
  getLessonNote,
  listStudentNotes,
  saveLessonNoteFromForm,
  type Db,
  type SaveLessonNoteFormInput,
} from "./lib/notes.server";

export type {
  Db,
  SaveLessonNoteFormInput,
  SaveNoteResult,
} from "./lib/notes.server";

/**
 * Lesson notes bound to a database. The app uses `lessonNotes`; tests build
 * their own against a test database.
 */
export function createLessonNotes(database: Db) {
  return {
    get(studentId: number, lessonId: number) {
      return getLessonNote(database, studentId, lessonId);
    },
    listForStudent(studentId: number) {
      return listStudentNotes(database, studentId);
    },
    saveFromForm(input: SaveLessonNoteFormInput) {
      return saveLessonNoteFromForm(database, input);
    },
  };
}

// Pure so a route importing this only for its loader doesn't pull the
// database into the client bundle (see `~/db`).
export const lessonNotes = /* @__PURE__ */ createLessonNotes(db);
