/**
 * A name as the API stores it: whitespace collapsed, and a typographic
 * apostrophe (the one a phone keyboard types in "D’Souza") made plain.
 * Letters in any script are a name (BP-19): the old check allowed A-Z only,
 * so "शालिनी दास" or "Ésha D’Souza" could not sign up at all.
 */
export function cleanName(value: string): string {
  return value.replace(/[\u2018\u2019\u02BC]/g, "'").trim().replace(/\s+/g, ' ');
}

/** What the server would say is wrong with a name (`candidate/domain.py`), or null. */
export function nameProblem(value: string): string | null {
  const name = cleanName(value);
  if (!name) return 'Please enter your full name.';
  if (name.length > 200) return 'Full name cannot be longer than 200 characters.';
  // Letters in any script and their combining marks, spaces and . ' -.
  if (!/\p{L}/u.test(name) || !/^[\p{L}\p{M} .'-]+$/u.test(name)) {
    return 'Full name can only contain letters, spaces, dots, hyphens, and apostrophes (no digits or @).';
  }
  return null;
}
