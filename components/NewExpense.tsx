"use client";

import { useState } from "react";
import { ExpenseForm } from "@/components/ExpenseForm";
import { StayForm } from "@/components/StayForm";
import { ACCOMMODATION } from "@/lib/categories";

/** What both forms ask for, kept when the category switches between them. */
export type Basics = {
  description: string; amount: string; currency: string; paidBy: string; date: string;
};
export type SwitchCategory = (category: string, basics: Basics) => void;

/** Adds an expense; the accommodation category asks who stays which nights instead. */
export function NewExpense(props: {
  groupId: string;
  baseCurrency: string;
  people: { user_id: string; name: string }[];
  viewerId: string;
}) {
  const [start, setStart] = useState<{ category: string; basics: Basics }>();
  const onSwitch: SwitchCategory = (category, basics) => setStart({ category, basics });
  const stay = start?.category === ACCOMMODATION.id;
  return (
    // The key replays the entrance on every switch; the first form is just there.
    <div key={String(stay)} className={start && "enter"}>
      {stay
        ? <StayForm {...props} basics={start.basics} onSwitch={onSwitch} />
        : <ExpenseForm {...props} basics={start?.basics} startCategory={start?.category} onSwitch={onSwitch} />}
    </div>
  );
}
