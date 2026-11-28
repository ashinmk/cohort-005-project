import { z } from "zod";
import {
  getNote,
  listNotes,
  saveNote,
  type Db,
  type SaveNoteResult,
} from "~/lib/notes.server";
import { MAX_NOTE_LENGTH } from "~/lib/notes";
import { parseFormData } from "~/lib/validation";

export type { Db, SaveNoteResult };

const saveNoteFormSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Write something before saving your note.")
    .max(
      MAX_NOTE_LENGTH,
      `Your note is over ${MAX_NOTE_LENGTH.toLocaleString("en")} characters, so it was not saved.`
    ),
});

export function getLessonNote(db: Db, studentId: number, lessonId: number) {
  return getNote(db, studentId, lessonId);
}

export function listStudentNotes(db: Db, studentId: number) {
  return listNotes(db, studentId);
}

export type SaveLessonNoteInput = {
  studentId: number;
  lessonId: number;
  body: string;
  now: Date;
};

export type SaveLessonNoteFormInput = {
  studentId: number;
  lessonId: number;
  formData: FormData;
  now: Date;
};

export function saveLessonNote(
  db: Db,
  { studentId, lessonId, body, now }: SaveLessonNoteInput
): SaveNoteResult {
  return saveNote(db, studentId, lessonId, body, now);
}

export function saveLessonNoteFromForm(
  db: Db,
  { studentId, lessonId, formData, now }: SaveLessonNoteFormInput
): SaveNoteResult {
  const parsed = parseFormData(formData, saveNoteFormSchema);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.errors.body ?? "Write something before saving your note.",
    };
  }
  return saveNote(db, studentId, lessonId, parsed.data.body, now);
}
