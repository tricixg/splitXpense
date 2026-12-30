import { listNames, type Person } from "@/lib/people";

/** Points out people who joined while a form was open and are not part of the split. */
export function JustJoined({ people, how }: { people: Person[]; how: string }) {
  return (
    // Always there, so screen readers announce the text when it appears.
    <div role="status" className="joined">
      {people.length > 0 && (
        <p className="warn">
          {listNames(people)} just joined and {people.length > 1 ? "aren’t" : "isn’t"} in this split yet. {how}
        </p>
      )}
    </div>
  );
}
