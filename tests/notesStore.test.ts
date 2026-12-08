import { describe, it, expect } from './harness';
import { canRestoreLastOpened, initialNotesState, notesReducer } from '../types/notesStore';
import type { Note } from '../types/note';

describe('canRestoreLastOpened -- which remembered note launch may reopen', () => {
  it('a note that exists and is not trashed', () => {
    expect(canRestoreLastOpened({ is_trashed: 0 })).toBe(true);
    expect(canRestoreLastOpened({ is_trashed: null })).toBe(true); // rows predating the column
  });
  it('not one in Recently Deleted, and not one that is gone', () => {
    expect(canRestoreLastOpened({ is_trashed: 1 })).toBe(false);
    expect(canRestoreLastOpened(null)).toBe(false);
  });
});

const note = (id: string, isTrashed: boolean): Note => ({
  id,
  userId: null,
  body: `<p>${id}</p>`,
  title: id,
  createdAt: '2026-12-08T00:00:00Z',
  updatedAt: '2026-12-08T00:00:00Z',
  isTrashed,
  trashedAt: isTrashed ? '2026-12-08T00:00:00Z' : null,
  folderId: null,
  isHiddenFromApi: false,
  isPinned: false,
});

describe('launch without a restorable note', () => {
  it('opens the newest note that is not trashed, never a trashed one', () => {
    const state = notesReducer(initialNotesState, {
      type: 'SET_NOTES',
      payload: { notes: [note('trashed', true), note('live', false)] },
    });
    expect(state.selectedNoteId).toBe('live');
  });
});
