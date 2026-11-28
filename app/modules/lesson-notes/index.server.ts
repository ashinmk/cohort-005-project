import { db } from "~/db";
import {
  getLessonNote,
  listStudentNotes,
  saveLessonNote,
  saveLessonNoteFromForm,
  type Db,
  type SaveLessonNoteFormInput,
  type SaveLessonNoteInput,
} from "./lib/notes.server";

export type {
  Db,
  SaveLessonNoteFormInput,
  SaveLessonNoteInput,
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
    save(input: SaveLessonNoteInput) {
      return saveLessonNote(database, input);
    },
    saveFromForm(input: SaveLessonNoteFormInput) {
      return saveLessonNoteFromForm(database, input);
    },
  };
}

// Pure so a route importing this only for its loader doesn't pull the
// database into the client bundle (see `~/db`).
export const lessonNotes = /* @__PURE__ */ createLessonNotes(db);
