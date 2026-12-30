import { ACCOMMODATION, CATEGORIES } from "@/lib/categories";

export function CategorySelect({
  value, onChange, accommodation, autoFocus, disabled,
}: {
  value: string;
  onChange: (category: string) => void;
  /** Whether accommodation can be picked. */
  accommodation: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const options = accommodation ? [...CATEGORIES, ACCOMMODATION] : CATEGORIES;
  return (
    <label>
      Category
      <select value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} disabled={disabled}>
        {options.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
      </select>
    </label>
  );
}
