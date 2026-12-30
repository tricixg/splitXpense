import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const [ANN, BEN, CAT, EVE] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
let db: PGlite;
let group: string;
let code: string;
let nextId = 0;
const id = () => `10000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`;

/** Runs one statement the way PostgREST does: as a role, with the user's JWT subject. */
async function as<T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [user ?? ""]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

const split = (...parts: [string, number][]) =>
  JSON.stringify(parts.map(([user_id, amount]) => ({ user_id, amount, weight: null })));

const save = (user: string, amount: number, paidBy: string, splits: string, expense = id(), isNew = true) =>
  as(user, "select save_expense($1,$2,$3,'Dinner','food',$4,$5,'equal','2026-12-30',$6)", [
    group, expense, isNew, amount, paidBy, splits,
  ]).then(() => expense);

const settle = (user: string, from: string, to: string, amount: number, sid = id()) =>
  as(user, "select record_settlement($1,$2,$3,$4,$5,'2026-12-30')", [group, sid, from, to, amount]);

const nets = async (user = ANN) =>
  Object.fromEntries(
    (await as<{ user_id: string; net: number }>(user, "select * from group_balances($1)", [group]))
      .map((r) => [r.user_id, Number(r.net)])
  );

beforeAll(async () => {
  db = new PGlite();
  // The parts of Supabase the migrations rely on, including its grant-to-everyone defaults.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  const dir = path.resolve(__dirname, "../migrations");
  for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(path.join(dir, file), "utf8"));
  for (const [user, name] of [[ANN, "Ann"], [BEN, "Ben"], [CAT, "Cat"], [EVE, " "]]) {
    await db.query("insert into auth.users values ($1, $2)", [user, JSON.stringify({ display_name: name })]);
  }
}, 60_000);

beforeEach(async () => {
  [{ create_group: group }] = await as<{ create_group: string }>(ANN, "select create_group('Trip','🏝️','SGD')");
  [{ join_code: code }] = await as<{ join_code: string }>(ANN, "select join_code from groups where id=$1", [group]);
  await as(BEN, "select join_group($1)", [code]);
  await as(CAT, "select join_group($1)", [code.toLowerCase()]);
});

describe("joining", () => {
  it("creates readable codes and joins once", async () => {
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    await as(BEN, "select join_group($1)", [code]);
    expect(await as(BEN, "select * from group_members where group_id=$1", [group])).toHaveLength(3);
  });

  it("shows a preview to someone holding the code, and rejects wrong codes", async () => {
    const [preview] = await as(EVE, "select * from preview_group($1)", [code]);
    expect(preview).toMatchObject({ name: "Trip", member_count: 3, already_member: false });
    await expect(as(EVE, "select join_group('22222222')")).rejects.toThrow(/does not match/);
  });

  it("stops accepting the old code after it is replaced, which only the owner may do", async () => {
    await expect(as(BEN, "select rotate_join_code($1)", [group])).rejects.toThrow(/owner/);
    await as(ANN, "select rotate_join_code($1)", [group]);
    await expect(as(EVE, "select join_group($1)", [code])).rejects.toThrow(/does not match/);
  });
});

describe("privacy", () => {
  it("hides everything about a group from outsiders", async () => {
    await save(ANN, 900, ANN, split([ANN, 300], [BEN, 300], [CAT, 300]));
    await settle(BEN, BEN, ANN, 100);
    for (const table of ["groups", "group_members", "expenses", "expense_splits", "settlements"]) {
      expect(await as(EVE, `select * from ${table}`), table).toEqual([]);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    expect(await as(EVE, "select * from profiles")).toHaveLength(1);
    expect(await as(EVE, "select * from group_balances($1)", [group])).toEqual([]);
  });

  it("blocks outsiders and signed-out visitors from every write", async () => {
    await expect(save(EVE, 100, ANN, split([ANN, 100]))).rejects.toThrow(/not a member/);
    await expect(settle(EVE, ANN, BEN, 5)).rejects.toThrow(/not a member/);
    for (const call of ["delete_group($1)", "rotate_join_code($1)", "update_group($1,'x','x')"]) {
      await expect(as(EVE, `select ${call}`, [group]), call).rejects.toThrow(/not a member/);
    }
    await expect(as(null, "select create_group('x','x','SGD')")).rejects.toThrow(/permission denied/);
    await expect(as(null, "select * from preview_group($1)", [code])).rejects.toThrow(/permission denied/);
  });

  it("does not let members bypass the functions", async () => {
    await expect(as(BEN, "update group_members set role='owner'")).rejects.toThrow(/permission denied/);
    await expect(as(BEN, "delete from expenses")).rejects.toThrow(/permission denied/);
    await expect(as(BEN, "select private.net_balance($1,$2)", [group, ANN])).rejects.toThrow(/permission denied/);
  });

  it("cuts off access after leaving", async () => {
    await as(CAT, "select remove_member($1,$2)", [group, CAT]);
    expect(await as(CAT, "select * from groups where id=$1", [group])).toEqual([]);
    await expect(save(CAT, 100, ANN, split([ANN, 100]))).rejects.toThrow(/not a member/);
  });
});

describe("balances", () => {
  it("adds up expenses and settlements, and always sums to zero", async () => {
    await save(ANN, 1000, ANN, split([ANN, 334], [BEN, 333], [CAT, 333]));
    await save(BEN, 300, BEN, split([CAT, 300]));
    expect(await nets()).toEqual({ [ANN]: 666, [BEN]: -33, [CAT]: -633 });
    await settle(CAT, CAT, ANN, 633);
    expect(await nets()).toEqual({ [ANN]: 33, [BEN]: -33, [CAT]: 0 });
    const [mine] = await as<{ net: number }>(ANN, "select net from my_groups() where id=$1", [group]);
    expect(Number(mine.net)).toBe(33);
  });

  it("replaces shares when an expense is edited, and removes them when deleted", async () => {
    const e = await save(ANN, 900, ANN, split([ANN, 300], [BEN, 300], [CAT, 300]));
    await save(BEN, 500, ANN, split([BEN, 500]), e, false);
    expect(await nets()).toEqual({ [ANN]: 500, [BEN]: -500, [CAT]: 0 });
    await as(CAT, "select delete_expense($1,$2)", [group, e]);
    expect(await nets()).toEqual({ [ANN]: 0, [BEN]: 0, [CAT]: 0 });
    await expect(save(BEN, 500, ANN, split([BEN, 500]), e, false)).rejects.toThrow(/deleted/);
  });

  it("saves a double-submitted expense or payment once", async () => {
    const [e, s] = [id(), id()];
    for (let i = 0; i < 2; i++) {
      await save(ANN, 900, ANN, split([BEN, 900]), e);
      await settle(BEN, BEN, ANN, 100, s);
    }
    expect(await nets()).toEqual({ [ANN]: 800, [BEN]: -800, [CAT]: 0 });
  });

  it("rejects shares that do not match the total, and people outside the group", async () => {
    await expect(save(ANN, 900, ANN, split([BEN, 899]))).rejects.toThrow(/add up/);
    await expect(save(ANN, 900, ANN, split())).rejects.toThrow(/at least one/);
    await expect(save(ANN, 900, ANN, split([EVE, 900]))).rejects.toThrow(/no longer in the group/);
    await expect(save(ANN, 900, EVE, split([ANN, 900]))).rejects.toThrow(/no longer in the group/);
    await expect(save(ANN, 900, ANN, split([ANN, 1000], [BEN, -100]))).rejects.toThrow(/check constraint/);
    await expect(settle(ANN, ANN, EVE, 5)).rejects.toThrow(/foreign key/);
  });

  it("cannot edit an expense through another group", async () => {
    const e = await save(ANN, 900, ANN, split([BEN, 900]));
    const [{ create_group: other }] = await as<{ create_group: string }>(EVE, "select create_group('Mine','x','SGD')");
    await as(EVE, "select delete_expense($1,$2)", [other, e]);
    await expect(
      as(EVE, "select save_expense($1,$2,false,'x','food',1,$3,'equal','2026-12-30',$4)", [other, e, EVE, split([EVE, 1])])
    ).rejects.toThrow(/deleted/);
    expect((await nets())[BEN]).toBe(-900);
  });
});

describe("leaving", () => {
  it("requires a settled balance", async () => {
    await save(ANN, 900, ANN, split([BEN, 900]));
    await expect(as(BEN, "select remove_member($1,$2)", [group, BEN])).rejects.toThrow(/Settle up/);
    await settle(BEN, BEN, ANN, 900);
    await as(BEN, "select remove_member($1,$2)", [group, BEN]);
    const rows = await as(ANN, "select display_name, active from group_balances($1) where user_id=$2", [group, BEN]);
    expect(rows).toEqual([{ display_name: "Ben", active: false }]);
  });

  it("keeps old expenses editable after someone in them left, but not new ones", async () => {
    const e = await save(ANN, 900, ANN, split([BEN, 900]));
    await settle(BEN, BEN, ANN, 900);
    await as(BEN, "select remove_member($1,$2)", [group, BEN]);
    await save(ANN, 800, ANN, split([BEN, 800]), e, false);
    expect((await nets())[BEN]).toBe(100);
    await expect(save(ANN, 900, ANN, split([BEN, 900]))).rejects.toThrow(/no longer in the group/);
  });

  it("only lets owners remove others, and hands ownership over", async () => {
    await expect(as(BEN, "select remove_member($1,$2)", [group, CAT])).rejects.toThrow(/owner/);
    await as(ANN, "select remove_member($1,$2)", [group, CAT]);
    await as(ANN, "select remove_member($1,$2)", [group, ANN]);
    expect(await as(BEN, "select user_id from group_members where group_id=$1 and role='owner'", [group]))
      .toEqual([{ user_id: BEN }]);
    await expect(as(BEN, "select remove_member($1,$2)", [group, BEN])).rejects.toThrow(/last member/);
    await as(ANN, "select join_group($1)", [code]);
    expect(await as(ANN, "select role from group_members where group_id=$1 and user_id=$2", [group, ANN]))
      .toEqual([{ role: "member" }]);
  });

  it("deletes a group with its history, for owners only", async () => {
    await save(ANN, 900, ANN, split([BEN, 900]));
    await settle(BEN, BEN, ANN, 5);
    await expect(as(BEN, "select delete_group($1)", [group])).rejects.toThrow(/owner/);
    await as(ANN, "select delete_group($1)", [group]);
    expect((await db.query("select 1 from expenses where group_id=$1", [group])).rows).toEqual([]);
    expect((await db.query("select 1 from groups where id=$1", [group])).rows).toEqual([]);
  });
});

describe("names", () => {
  it("copies the sign-up name, leaves blanks for the welcome page, and can be changed", async () => {
    expect(await as(EVE, "select display_name from profiles where id=$1", [EVE])).toEqual([{ display_name: null }]);
    await expect(as(EVE, "select set_display_name('  ')")).rejects.toThrow(/name/);
    await as(EVE, "select set_display_name(' Eve ')");
    expect(await as(EVE, "select display_name from profiles where id=$1", [EVE])).toEqual([{ display_name: "Eve" }]);
  });
});
