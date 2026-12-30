import { GROUP_EMOJIS } from "@/lib/categories";

export function EmojiPicker({ value = GROUP_EMOJIS[0] }: { value?: string }) {
  return (
    <fieldset>
      <legend>Icon</legend>
      <div className="chips">
        {GROUP_EMOJIS.map((emoji) => (
          <label key={emoji} className="chip emoji">
            <input type="radio" name="emoji" value={emoji} defaultChecked={emoji === value} />
            <span>{emoji}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
