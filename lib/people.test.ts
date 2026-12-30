import { describe, expect, it } from "vitest";
import { addJoined, listNames } from "@/lib/people";

const people = [{ user_id: "a", name: "You" }, { user_id: "b", name: "Ben" }];
const member = (user_id: string, display_name: string, active = true) => ({ user_id, display_name, active });

describe("addJoined", () => {
  it("adds new active members at the end and keeps the names already shown", () => {
    expect(addJoined(people, [member("a", "Amy"), member("c", "Chloe"), member("b", "Ben")]))
      .toEqual([...people, { user_id: "c", name: "Chloe" }]);
  });
  it("ignores people who left before the form was opened", () => {
    expect(addJoined(people, [member("d", "Dan", false)])).toBe(people);
  });
  it("keeps people who left since, and returns the same array when nobody is new", () => {
    expect(addJoined(people, [member("a", "Amy")])).toBe(people);
  });
});

it("lists names", () => {
  const named = (...names: string[]) => names.map((name) => ({ user_id: name, name }));
  expect(listNames(named("Ben"))).toBe("Ben");
  expect(listNames(named("Ben", "Chloe"))).toBe("Ben and Chloe");
  expect(listNames(named("Ben", "Chloe", "Dan"))).toBe("Ben, Chloe and Dan");
});
