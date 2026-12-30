"use client";

export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card empty">
      <h1>That didn’t load</h1>
      <p className="muted">Nothing was changed. Check your connection and try again.</p>
      <button type="button" className="btn" onClick={reset}>Try again</button>
    </div>
  );
}
