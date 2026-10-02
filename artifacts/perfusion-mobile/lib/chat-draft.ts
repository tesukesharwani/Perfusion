/** Preserve the next draft when a prior send finishes. */
export function draftAfterSend(current: string, submitted: string) {
  return current === submitted ? "" : current;
}