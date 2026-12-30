"use client";

import { useEffect, useState } from "react";

/** Today where the person is, not where the server is. */
export function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Date field that starts on today's date. */
export function DateInput({ name, form }: { name: string; form?: string }) {
  const [value, setValue] = useState("");
  useEffect(() => setValue((current) => current || localToday()), []);
  return (
    <input type="date" name={name} form={form} value={value} required onChange={(e) => setValue(e.target.value)} />
  );
}
