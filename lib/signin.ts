// Decisions of the sign-in screen, kept apart from it so they can be tested.

// `fetch` throws a TypeError, in the browser's own words, when no answer came back.
export const unreached = (error: unknown) => error instanceof TypeError;

export function signInProblem(error: unknown) {
  if (unreached(error)) return "Can't reach kalNahi. Check your connection and try again.";
  return error instanceof Error ? error.message : 'Please retry.';
}

// A request refused for coming too soon after a code to the same address: that code can still be entered.
export function codeStillGood(error: unknown, email: string, sentTo: string) {
  const tooSoon = error instanceof Error && 'status' in error && error.status === 429;
  return tooSoon && !!sentTo && email.trim().toLowerCase() === sentTo.trim().toLowerCase();
}
