export type Person = { user_id: string; name: string };

/**
 * The people in a form plus active members who joined since it was opened. Nobody is taken off,
 * so nothing typed is lost. Returns the same array when nobody is new.
 */
export function addJoined(
  people: Person[],
  members: { user_id: string; display_name: string; active: boolean }[],
): Person[] {
  const known = new Set(people.map((p) => p.user_id));
  const joined = members.filter((m) => m.active && !known.has(m.user_id));
  if (joined.length === 0) return people;
  return [...people, ...joined.map((m) => ({ user_id: m.user_id, name: m.display_name }))];
}

/** "Ben", "Ben and Chloe", "Ben, Chloe and Dan". */
export function listNames(people: Person[]): string {
  const names = people.map((p) => p.name);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
