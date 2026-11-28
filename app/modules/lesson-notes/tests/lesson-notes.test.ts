import { describe, it, expect, beforeEach } from "vitest";
import { createTestDb, seedBaseData, type TestDb } from "~/test/setup";
import * as schema from "~/db/schema";
import {
  MAX_NOTE_LENGTH,
  countDiscussionComments,
  getNoteDraftState,
  lessonNoteUrl,
  resolveLessonPanelTab,
} from "../index";
import { createLessonNotes } from "../index.server";

const NOW = new Date("2026-10-06T12:00:00.000Z");

describe("resolveLessonPanelTab", () => {
  it("defaults to discussion when no tab param is present", () => {
    expect(resolveLessonPanelTab(new URLSearchParams(), true)).toBe(
      "discussion"
    );
  });

  it("opens notes when tab=notes and the viewer can use notes", () => {
    expect(resolveLessonPanelTab(new URLSearchParams("tab=notes"), true)).toBe(
      "notes"
    );
  });

  it("falls back to discussion when the viewer cannot use notes", () => {
    expect(resolveLessonPanelTab(new URLSearchParams("tab=notes"), false)).toBe(
      "discussion"
    );
  });

  it("falls back to discussion for unknown tab values", () => {
    expect(resolveLessonPanelTab(new URLSearchParams("tab=quiz"), true)).toBe(
      "discussion"
    );
  });
});

describe("getNoteDraftState", () => {
  it("starts empty and unsavable when there is no saved note", () => {
    expect(getNoteDraftState("", null)).toEqual({
      length: 0,
      maxLength: MAX_NOTE_LENGTH,
      isEmpty: true,
      isTooLong: false,
      isDirty: false,
      canSave: false,
      status: "empty",
    });
  });

  it("treats whitespace-only input on an empty note as empty and unsavable", () => {
    expect(getNoteDraftState("   \n\t ", null)).toMatchObject({
      isEmpty: true,
      isDirty: false,
      canSave: false,
      status: "empty",
    });
  });

  it("marks new text as unsaved and savable", () => {
    expect(getNoteDraftState("Key insight", null)).toMatchObject({
      length: 11,
      isEmpty: false,
      isTooLong: false,
      isDirty: true,
      canSave: true,
      status: "unsaved",
    });
  });

  it("marks matching text as saved and disables saving", () => {
    expect(getNoteDraftState("Key insight", "Key insight")).toMatchObject({
      isEmpty: false,
      isDirty: false,
      canSave: false,
      status: "saved",
    });
  });

  it("treats surrounding whitespace that trims to the saved note as unchanged", () => {
    expect(getNoteDraftState("  Key insight  ", "Key insight")).toMatchObject({
      isDirty: false,
      canSave: false,
      status: "saved",
    });
  });

  it("marks edited text on a saved note as unsaved and savable", () => {
    expect(getNoteDraftState("Key insight v2", "Key insight")).toMatchObject({
      isDirty: true,
      canSave: true,
      status: "unsaved",
    });
  });

  it("disables saving when a saved note is cleared to whitespace", () => {
    expect(getNoteDraftState("   ", "Key insight")).toMatchObject({
      isEmpty: true,
      isDirty: true,
      canSave: false,
      status: "unsaved",
    });
  });

  it("allows exactly MAX_NOTE_LENGTH characters", () => {
    const exact = "a".repeat(MAX_NOTE_LENGTH);
    expect(getNoteDraftState(exact, null)).toMatchObject({
      length: MAX_NOTE_LENGTH,
      isTooLong: false,
      canSave: true,
      status: "unsaved",
    });
  });

  it("flags notes over MAX_NOTE_LENGTH as too-long and unsavable", () => {
    const over = "a".repeat(MAX_NOTE_LENGTH + 1);
    expect(getNoteDraftState(over, null)).toMatchObject({
      length: MAX_NOTE_LENGTH + 1,
      isTooLong: true,
      canSave: false,
      status: "too-long",
    });
  });
});

describe("countDiscussionComments", () => {
  it("returns 0 for an empty thread", () => {
    expect(countDiscussionComments([])).toBe(0);
  });

  it("counts non-deleted top-level comments and replies", () => {
    expect(
      countDiscussionComments([
        {
          deleted: false,
          replies: [{ deleted: false }, { deleted: true }],
        },
        {
          deleted: true,
          replies: [{ deleted: false }],
        },
      ])
    ).toBe(3);
  });
});

describe("lessonNoteUrl", () => {
  it("points directly at the lesson notes tab anchor", () => {
    expect(lessonNoteUrl("intro-ts", 42)).toBe(
      "/courses/intro-ts/lessons/42?tab=notes#lesson-panel"
    );
  });
});

describe("createLessonNotes", () => {
  let db: TestDb;
  let base: ReturnType<typeof seedBaseData>;
  let lessonId: number;
  let notesModule: ReturnType<typeof createLessonNotes>;

  beforeEach(() => {
    db = createTestDb();
    base = seedBaseData(db);
    notesModule = createLessonNotes(db);

    const mod = db
      .insert(schema.modules)
      .values({ courseId: base.course.id, title: "Basics", position: 1 })
      .returning()
      .get();

    lessonId = db
      .insert(schema.lessons)
      .values({ moduleId: mod.id, title: "Intro", position: 1 })
      .returning()
      .get().id;
  });

  it("saves and retrieves a note via saveFromForm", () => {
    const formData = new FormData();
    formData.set("body", "  Remember generics syntax  ");

    const result = notesModule.saveFromForm({
      studentId: base.user.id,
      lessonId,
      formData,
      now: NOW,
    });

    expect(result).toMatchObject({
      ok: true,
      note: {
        body: "Remember generics syntax",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    });
    expect(notesModule.get(base.user.id, lessonId)?.body).toBe(
      "Remember generics syntax"
    );
    expect(notesModule.listForStudent(base.user.id)).toHaveLength(1);
  });

  it("rejects blank form submissions with a helpful error", () => {
    const formData = new FormData();
    formData.set("body", "   ");

    const result = notesModule.saveFromForm({
      studentId: base.user.id,
      lessonId,
      formData,
      now: NOW,
    });

    expect(result).toEqual({
      ok: false,
      error: "Write something before saving your note.",
    });
    expect(notesModule.get(base.user.id, lessonId)).toBeUndefined();
  });

  it("rejects missing body fields", () => {
    const result = notesModule.saveFromForm({
      studentId: base.user.id,
      lessonId,
      formData: new FormData(),
      now: NOW,
    });

    expect(result.ok).toBe(false);
  });

  it("rejects notes over MAX_NOTE_LENGTH via saveFromForm", () => {
    const formData = new FormData();
    formData.set("body", "x".repeat(MAX_NOTE_LENGTH + 1));

    const result = notesModule.saveFromForm({
      studentId: base.user.id,
      lessonId,
      formData,
      now: NOW,
    });

    expect(result).toEqual({
      ok: false,
      error: `Your note is over ${MAX_NOTE_LENGTH.toLocaleString("en")} characters, so it was not saved.`,
    });
  });

  it("updates an existing note through save while keeping createdAt", () => {
    notesModule.save({
      studentId: base.user.id,
      lessonId,
      body: "Draft 1",
      now: NOW,
    });
    const later = new Date(NOW.getTime() + 60_000);
    const updated = notesModule.save({
      studentId: base.user.id,
      lessonId,
      body: "Draft 2",
      now: later,
    });

    expect(updated).toMatchObject({
      ok: true,
      note: {
        body: "Draft 2",
        createdAt: NOW.toISOString(),
        updatedAt: later.toISOString(),
      },
    });
  });
});
