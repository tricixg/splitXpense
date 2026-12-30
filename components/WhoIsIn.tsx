/** Names to tap in or out of an expense. At least one stays in. */
export function WhoIsIn({ people, out, onChange, disabled }: {
  people: { user_id: string; name: string }[];
  /** The ids of those left out. */
  out: string[];
  onChange: (out: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="chips">
      {people.map(({ user_id: id, name }) => {
        const on = !out.includes(id);
        return (
          <button key={id} type="button" className="name" aria-pressed={on} disabled={disabled}
            onClick={() => {
              if (!on) onChange(out.filter((o) => o !== id));
              else if (people.length - out.length > 1) onChange([...out, id]);
            }}>
            {name}
          </button>
        );
      })}
    </div>
  );
}
