/** A short, readable message for an error, for alerts and error states. */
export function describeError(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong.';
}
