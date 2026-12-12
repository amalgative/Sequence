/**
 * A panel message that belongs to the schedule it was written about.
 *
 * ⚠ The look-ahead panel's export message ("Written to …", "Export cancelled.") is the panel's own
 * React state, so replacing the schedule did not touch it: open the worked example after an export
 * and the panel still said where the OLD programme's file went (2026-10-03). The message is
 * kept with the store's `documentEpoch` at the moment it was written, and shown only while that
 * number has not moved — derived on every render, so there is no effect to forget.
 */
export interface DocumentNote {
  text: string;
  /** `documentEpoch` when the message was written. */
  epoch: number;
}

/** The message to show now, or null if the schedule it was about has been replaced. */
export function noteFor(note: DocumentNote | null, epoch: number): string | null {
  return note !== null && note.epoch === epoch ? note.text : null;
}
