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

const save = (
  user: string, amount: number, paidBy: string, splits: string, expense = id(), isNew = true,
  currency = "SGD"
) =>
  as(user, "select save_expense($1,$2,$3,'Dinner','food',$4,$5,$6,'equal','2026-12-30',$7)", [
    group, expense, isNew, amount, currency, paidBy, splits,
  ]).then(() => expense);

const settle = (user: string, from: string, to: string, amount: number, sid = id(), currency = "SGD") =>
  as(user, "select record_settlement($1,$2,$3,$4,$5,$6,'2026-12-30')", [group, sid, from, to, amount, currency]);

const convert = (user: string, from: string, rate: string, scale = 0, cid = id()) =>
  as(user, "select convert_balances($1,$2,$3,$4,$5,'2026-12-30')", [group, cid, from, rate, scale])
    .then(() => cid);

const nets = async (user = ANN) =>
  Object.fromEntries(
    (await as<{ user_id: string; net: number }>(user, "select * from group_balances($1)", [group]))
      .map((r) => [r.user_id, Number(r.net)])
  );

/** Every person's balance in every currency, e.g. { [ANN]: { SGD: 100, USD: -5 } }. */
const allNets = async (user = ANN) =>
  Object.fromEntries(
    (await as<{ user_id: string; nets: Record<string, number> }>(user, "select * from group_balances($1)", [group]))
      .map((r) => [r.user_id, r.nets])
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
    await save(ANN, 900, ANN, split([BEN, 900]), id(), true, "USD");
    await convert(ANN, "USD", "1.35");
    for (const table of [
      "groups", "group_members", "expenses", "expense_splits", "settlements", "conversions", "conversion_lines",
    ]) {
      expect(await as(EVE, `select * from ${table}`), table).toEqual([]);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    expect(await as(EVE, "select * from profiles")).toHaveLength(1);
    expect(await as(EVE, "select * from group_balances($1)", [group])).toEqual([]);
  });

  it("blocks outsiders and signed-out visitors from every write", async () => {
    await expect(save(EVE, 100, ANN, split([ANN, 100]))).rejects.toThrow(/not a member/);
    await expect(settle(EVE, ANN, BEN, 5)).rejects.toThrow(/not a member/);
    await expect(convert(EVE, "USD", "1.35")).rejects.toThrow(/not a member/);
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
      as(EVE, "select save_expense($1,$2,false,'x','food',1,'SGD',$3,'equal','2026-12-30',$4)", [other, e, EVE, split([EVE, 1])])
    ).rejects.toThrow(/deleted/);
    expect((await nets())[BEN]).toBe(-900);
  });
});

describe("other currencies", () => {
  it("keeps each currency's balances apart, with net in the base currency", async () => {
    await save(ANN, 900, ANN, split([ANN, 300], [BEN, 300], [CAT, 300]));
    await save(BEN, 3000, BEN, split([ANN, 1000], [BEN, 1000], [CAT, 1000]), id(), true, "USD");
    expect(await nets()).toEqual({ [ANN]: 600, [BEN]: -300, [CAT]: -300 });
    expect(await allNets()).toEqual({
      [ANN]: { SGD: 600, USD: -1000 },
      [BEN]: { SGD: -300, USD: 2000 },
      [CAT]: { SGD: -300, USD: -1000 },
    });
    await settle(CAT, CAT, BEN, 1000, id(), "USD");
    expect((await allNets())[CAT]).toEqual({ SGD: -300 });
    const [mine] = await as<{ nets: object }>(ANN, "select nets from my_groups() where id=$1", [group]);
    expect(mine.nets).toEqual({ SGD: 600, USD: -1000 });
  });

  it("can change the currency of an expense", async () => {
    const e = await save(ANN, 900, ANN, split([BEN, 900]), id(), true, "USD");
    await save(ANN, 900, ANN, split([BEN, 900]), e, false, "SGD");
    expect(await allNets()).toEqual({ [ANN]: { SGD: 900 }, [BEN]: { SGD: -900 }, [CAT]: {} });
  });

  it("converts a currency to the base one, adding up to exactly zero, and can be undone", async () => {
    // Ann is owed 666 yen, Ben and Cat owe 333 each; at 0.0091 SGD a yen (SGD has 2 more
    // decimals) that is 606.06, -303.03 and -303.03 cents. Rounded down they fall 2 cents short,
    // which go to the largest fractions: Ben's and Cat's.
    await save(ANN, 1000, ANN, split([ANN, 334], [BEN, 333], [CAT, 333]), id(), true, "JPY");
    await save(BEN, 100, BEN, split([ANN, 50], [BEN, 50]));
    const c = await convert(BEN, "JPY", "0.0091", 2);
    const after = await allNets();
    expect(after).toEqual({
      [ANN]: { SGD: 606 - 50 },
      [BEN]: { SGD: 50 - 303 },
      [CAT]: { SGD: -303 },
    });
    expect(Object.values(after).reduce((sum, n) => sum + (n.SGD ?? 0), 0)).toBe(0);
    const [row] = await as(ANN, "select from_currency, to_currency, rate from conversions where id=$1", [c]);
    expect(row).toEqual({ from_currency: "JPY", to_currency: "SGD", rate: "0.0091" });

    await as(CAT, "select delete_conversion($1,$2)", [group, c]);
    expect((await allNets())[CAT]).toEqual({ JPY: -333 });
  });

  it("rejects converting the base currency, bad rates, or nothing", async () => {
    await save(ANN, 900, ANN, split([BEN, 900]), id(), true, "USD");
    await expect(convert(ANN, "SGD", "1")).rejects.toThrow(/other than SGD/);
    await expect(convert(ANN, "USD", "0")).rejects.toThrow(/above zero/);
    await expect(convert(ANN, "EUR", "1.5")).rejects.toThrow(/Nobody has a EUR balance/);
    const c = id();
    await convert(ANN, "USD", "1.35", 0, c);
    await convert(ANN, "USD", "1.35", 0, c); // a double submit is saved once
    expect(await allNets()).toEqual({ [ANN]: { SGD: 1215 }, [BEN]: { SGD: -1215 }, [CAT]: {} });
  });

  it("settles several debts at once, some paid in another currency, all or nothing", async () => {
    await save(ANN, 900, ANN, split([BEN, 900]));
    await save(ANN, 12000, ANN, split([BEN, 7000], [CAT, 5000]), id(), true, "JPY");
    const record = (user: string, payments: object[]) =>
      as(user, "select record_settlements($1,$2,'2026-12-30')", [group, JSON.stringify(payments)]);
    const sgd = { id: id(), from: BEN, to: ANN, amount: 900, currency: "SGD" };
    const jpy = {
      id: id(), from: BEN, to: ANN, amount: 7000, currency: "JPY",
      paid_amount: 6370, paid_currency: "SGD", paid_rate: "0.0091",
    };
    await expect(record(EVE, [sgd])).rejects.toThrow(/not a member/);
    await expect(as(null, "select record_settlements($1,'[]','2026-12-30')", [group])).rejects.toThrow(/permission denied/);
    await expect(record(BEN, [])).rejects.toThrow(/Tick at least one/);
    await expect(record(BEN, [{ ...sgd, to: BEN }])).rejects.toThrow(/two different/);
    await expect(record(BEN, [sgd, { ...jpy, paid_rate: null }])).rejects.toThrow(/settlements_paid_check/);
    expect((await allNets())[BEN]).toEqual({ SGD: -900, JPY: -7000 });

    await record(BEN, [sgd, jpy]);
    await record(BEN, [sgd, jpy]); // a double submit is saved once
    // Cat's debt, and what Ann is still owed for it, stay in yen.
    expect(await allNets()).toEqual({ [ANN]: { JPY: 5000 }, [BEN]: {}, [CAT]: { JPY: -5000 } });
  });

  it("needs every currency settled before leaving", async () => {
    await save(ANN, 900, ANN, split([BEN, 900]), id(), true, "USD");
    await expect(as(BEN, "select remove_member($1,$2)", [group, BEN])).rejects.toThrow(/Settle up/);
    await settle(BEN, BEN, ANN, 900, id(), "USD");
    await as(BEN, "select remove_member($1,$2)", [group, BEN]);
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

describe("receipts", () => {
  const [RICE, BEER] = ["1", "2"].map((n) => `20000000-0000-4000-8000-00000000000${n}`);
  let receipt: string;

  const items = (...rows: [string, string, number, number][]) =>
    JSON.stringify(rows.map(([itemId, name, quantity, amount]) => ({ id: itemId, name, quantity, amount })));
  /** Rice 10.00 and 3 beers 30.00, 10% service, 9% GST: 47.96. */
  const saveReceipt = (user: string, groupId: string | null, rid: string, isNew = true, rows = items([RICE, "Rice", 1, 1000], [BEER, "Beer", 3, 3000]), paidBy = user, discount = 0) =>
    as(user, "select save_receipt($1,$2,$3,'Lau Pa Sat','food','SGD',$4,'2026-12-30',400,396,$5,0,$6)",
      [groupId, rid, isNew, paidBy, discount, rows]);
  const claim = (user: string, item: string, users: string[], shares: number) =>
    as(user, "select claim_item($1,$2,$3,$4)", [receipt, item, users, shares]);
  const read = async (user = ANN) =>
    (await as<{ version: number; expense_id: string | null; group_id: string }>(user, "select * from receipts where id=$1", [receipt]))[0];
  const finish = async (user: string, splits: string, version?: number) =>
    as(user, "select finish_receipt($1,$2,$3)", [receipt, version ?? (await read(user)).version, splits]);

  beforeEach(async () => {
    receipt = id();
    await db.query("delete from receipts");
    await saveReceipt(ANN, group, receipt);
  });

  it("is claimed, finished into the balances once, and can be reopened", async () => {
    await claim(BEN, RICE, [BEN], 1);
    await claim(ANN, BEER, [ANN, CAT], 1.5);
    expect(await nets()).toEqual({ [ANN]: 0, [BEN]: 0, [CAT]: 0 });
    const shares = split([ANN, 1799], [BEN, 1199], [CAT, 1798]);
    const { version } = await read();
    await finish(BEN, shares);
    await finish(CAT, shares, version); // a second tap changes nothing
    expect(await nets()).toEqual({ [ANN]: 2997, [BEN]: -1199, [CAT]: -1798 });
    await expect(claim(BEN, RICE, [BEN], 0)).rejects.toThrow(/finished/);
    await expect(saveReceipt(ANN, group, receipt, false)).rejects.toThrow(/finished/);

    await as(CAT, "select reopen_receipt($1)", [receipt]);
    expect(await nets()).toEqual({ [ANN]: 0, [BEN]: 0, [CAT]: 0 });
    await claim(BEN, RICE, [BEN], 0);
    await finish(ANN, split([ANN, 4796]));
    await as(ANN, "select delete_expense($1,$2)", [group, (await read()).expense_id]);
    expect((await read()).expense_id).toBeNull();
  });

  it("is not finished with outdated or wrong shares", async () => {
    const { version } = await read();
    await claim(BEN, RICE, [BEN], 1);
    await expect(finish(ANN, split([ANN, 4796]), version)).rejects.toThrow(/just changed/);
    await expect(finish(ANN, split([ANN, 4000]))).rejects.toThrow(/add up/);
    await expect(finish(ANN, split([EVE, 4796]))).rejects.toThrow(/no longer in the group/);
  });

  it("keeps claims on items that stay when it is edited", async () => {
    await claim(BEN, RICE, [BEN], 1);
    await claim(BEN, BEER, [BEN], 2);
    await saveReceipt(CAT, group, receipt, false, items([RICE, "Chicken rice", 1, 1200]), ANN);
    expect(await as(ANN, "select i.name, i.amount, c.user_id from receipt_items i join receipt_claims c on c.item_id=i.id"))
      .toEqual([{ name: "Chicken rice", amount: 1200, user_id: BEN }]);
  });

  it("checks amounts and who paid", async () => {
    await expect(saveReceipt(ANN, group, id(), true, "[]")).rejects.toThrow(/at least one item/);
    await expect(saveReceipt(ANN, group, id(), true, items([id(), "Rice", 1, 0]))).rejects.toThrow(/at least one item/);
    await expect(saveReceipt(ANN, group, id(), true, undefined, ANN, 4001)).rejects.toThrow(/discount/);
    await expect(saveReceipt(ANN, group, id(), true, undefined, EVE)).rejects.toThrow(/no longer in the group/);
  });

  it("is private to its group, and cannot be written to around the functions", async () => {
    await claim(BEN, RICE, [BEN], 1);
    for (const table of ["receipts", "receipt_items", "receipt_claims"]) {
      expect((await as(CAT, `select * from ${table}`)).length, table).toBeGreaterThan(0);
      expect(await as(EVE, `select * from ${table}`), table).toEqual([]);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as(BEN, `delete from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    await expect(saveReceipt(EVE, group, id())).rejects.toThrow(/not a member/);
    await expect(saveReceipt(EVE, null, receipt, false)).rejects.toThrow(/not part of it/);
    await expect(claim(EVE, RICE, [EVE], 1)).rejects.toThrow(/not part of it/);
    await expect(claim(ANN, RICE, [EVE], 1)).rejects.toThrow(/not on this receipt/);
    for (const call of ["reopen_receipt($1)", "delete_receipt($1)", "finish_receipt($1,1,'[]')"]) {
      await expect(as(EVE, `select ${call}`, [receipt]), call).rejects.toThrow(/not part of it/);
    }
    await expect(as(BEN, "select private.lock_receipt($1)", [receipt])).rejects.toThrow(/permission denied/);
    await expect(as(null, "select start_receipt_scan()")).rejects.toThrow(/permission denied/);
  });

  it("cannot take over an item of another receipt", async () => {
    const other = id();
    await saveReceipt(EVE, null, other, true, items([RICE, "Mine", 1, 5], [id(), "Tea", 1, 100]));
    expect(await as(ANN, "select name, amount from receipt_items where id=$1", [RICE])).toEqual([{ name: "Rice", amount: 1000 }]);
  });

  it("works on its own, joined by code", async () => {
    receipt = id();
    const rows = items([id(), "Rice", 1, 1000]);
    for (let i = 0; i < 2; i++) await saveReceipt(EVE, null, receipt, true, rows); // double submit
    const own = (await as<{ id: string; kind: string; open_receipts: number }>(EVE, "select * from my_groups()"))
      .filter((g) => g.kind === "receipt" && g.open_receipts === 1);
    const { group_id } = await read(EVE);
    expect(own.filter((g) => g.id === group_id)).toHaveLength(1);
    const [{ join_code }] = await as<{ join_code: string }>(EVE, "select join_code from groups where id=$1", [group_id]);
    expect(await as(BEN, "select name, kind from preview_group($1)", [join_code])).toEqual([{ name: "Lau Pa Sat", kind: "receipt" }]);
    await as(BEN, "select join_group($1)", [join_code]);
    const [{ id: rice }] = await as<{ id: string }>(BEN, "select id from receipt_items where receipt_id=$1", [receipt]);
    await claim(BEN, rice, [BEN], 1);
    await expect(saveReceipt(BEN, group_id, id(), true, items([id(), "Tea", 1, 100]))).rejects.toThrow(/new receipt/);
    await finish(BEN, split([BEN, 1796]));
    const [mine] = await as<{ net: number }>(BEN, "select net from my_groups() where id=$1", [group_id]);
    expect(Number(mine.net)).toBe(-1796);

    await expect(as(BEN, "select delete_receipt($1)", [receipt])).rejects.toThrow(/owner/);
    await as(EVE, "select delete_receipt($1)", [receipt]);
    expect((await db.query("select 1 from groups where id=$1", [group_id])).rows).toEqual([]);
  });

  it("is deleted with its expense, and with its group", async () => {
    await claim(BEN, RICE, [BEN], 1);
    await finish(ANN, split([BEN, 4796]));
    await as(CAT, "select delete_receipt($1)", [receipt]);
    expect(await nets()).toEqual({ [ANN]: 0, [BEN]: 0, [CAT]: 0 });
    await saveReceipt(ANN, group, id());
    await as(ANN, "select delete_group($1)", [group]);
    expect((await db.query("select 1 from receipts")).rows).toEqual([]);
  });

  it("drops the claims of someone who leaves, but not whoever paid", async () => {
    await claim(BEN, RICE, [BEN, CAT], 1);
    const { version } = await read();
    await as(BEN, "select remove_member($1,$2)", [group, BEN]);
    expect(await as(CAT, "select user_id from receipt_claims")).toEqual([{ user_id: CAT }]);
    expect((await read()).version).toBeGreaterThan(version);
    await expect(as(ANN, "select remove_member($1,$2)", [group, ANN])).rejects.toThrow(/open receipts/);
  });

  it("can be for some of the group, who alone can claim", async () => {
    const people = (user: string, ids: string[] | null) => as(user, "select set_receipt_people($1,$2)", [receipt, ids]);
    const who = async () => (await as<{ people: string[] | null }>(CAT, "select people from receipts where id=$1", [receipt]))[0].people;
    expect(await who()).toBeNull();
    await claim(CAT, RICE, [CAT, BEN], 1);
    const { version } = await read();
    await people(ANN, [ANN, BEN, BEN]);
    expect(await who()).toEqual([ANN, BEN]);
    expect((await read()).version).toBeGreaterThan(version);
    expect(await as(ANN, "select user_id from receipt_claims")).toEqual([{ user_id: BEN }]);
    await expect(claim(CAT, RICE, [CAT], 1)).rejects.toThrow(/not on this receipt/);
    await expect(claim(ANN, RICE, [ANN, CAT], 1)).rejects.toThrow(/not on this receipt/);
    await expect(people(ANN, [])).rejects.toThrow(/at least one/);
    await expect(people(ANN, [EVE])).rejects.toThrow(/no longer in the group/);
    await expect(people(EVE, null)).rejects.toThrow(/not part of it/);
    await saveReceipt(ANN, group, receipt, false); // editing leaves them alone
    expect(await who()).toEqual([ANN, BEN]);
    await as(BEN, "select remove_member($1,$2)", [group, BEN]);
    expect(await who()).toEqual([ANN]);
    await people(CAT, null);
    await claim(CAT, RICE, [CAT], 1);
    await claim(CAT, BEER, [CAT], 3);
    await finish(ANN, split([CAT, 4796]));
    await expect(people(ANN, [ANN])).rejects.toThrow(/finished/);
  });

  it("starts with the people chosen for it", async () => {
    const rid = id();
    await as(ANN, "select save_receipt($1,$2,true,'Tea','food','SGD',$3,'2026-12-30',0,0,0,0,$4,$5)",
      [group, rid, ANN, items([id(), "Tea", 1, 100]), [BEN]]);
    expect(await as(CAT, "select people from receipts where id=$1", [rid])).toEqual([{ people: [BEN] }]);
  });

  it("limits how many photos are read a day", async () => {
    for (let i = 0; i < 20; i++) await as(CAT, "select start_receipt_scan()");
    await expect(as(CAT, "select start_receipt_scan()")).rejects.toThrow(/20 receipts/);
    await as(BEN, "select start_receipt_scan()");
  });

  it("limits how many photos are read a day by everyone together", async () => {
    const fill = (age: string) => db.query(
      `insert into receipt_scans select $1, now() - $2::interval from generate_series(1, 500)`, [CAT, age]);
    await db.query("delete from receipt_scans");
    await fill("2 days"); // too old to count
    await as(BEN, "select start_receipt_scan()");
    await fill("1 hour");
    await expect(as(BEN, "select start_receipt_scan()")).rejects.toThrow(/Too many receipts/);
    await db.query("delete from receipt_scans");
  });
});

describe("amounts split without a group", () => {
  let expense: string;
  let own: string;
  let ownCode: string;

  const saveOpen = (user: string, places: number[], isNew = true, paidBy = user, currency = "SGD") =>
    as<{ save_open_expense: string }>(user, "select save_open_expense($1,$2,'Dinner','food',$3,$4,$5,'2026-12-30',$6)",
      [expense, isNew, places.reduce((a, b) => a + b, 0), currency, paidBy, places]).then((r) => r[0].save_open_expense);
  const balances = async (user = ANN) =>
    Object.fromEntries((await as<{ user_id: string; net: number }>(user, "select * from group_balances($1)", [own]))
      .map((r) => [r.user_id, Number(r.net)]));
  const join = (user: string) => as(user, "select join_group($1)", [ownCode]);

  beforeEach(async () => {
    expense = id();
    own = await saveOpen(ANN, [334, 333, 333]);
    [{ join_code: ownCode }] = await as<{ join_code: string }>(ANN, "select join_code from groups where id=$1", [own]);
  });

  it("gives everyone who joins a place at the same price", async () => {
    expect(await saveOpen(ANN, [334, 333, 333])).toBe(own); // double submit
    expect(await balances()).toEqual({ [ANN]: 0 });
    expect(await as(BEN, "select name, kind, payer, total, share from preview_group($1)", [ownCode]))
      .toEqual([{ name: "Dinner", kind: "expense", payer: "Ann", total: 1000, share: 333 }]);
    await join(BEN);
    await join(BEN);
    expect(await balances()).toEqual({ [ANN]: 333, [BEN]: -333 });
    await join(CAT);
    expect(await balances()).toEqual({ [ANN]: 666, [BEN]: -333, [CAT]: -333 });
    expect((await as(EVE, "select share from preview_group($1)", [ownCode]))[0]).toEqual({ share: null });
    await expect(join(EVE)).rejects.toThrow(/Every place/);
    expect(await as(EVE, "select * from expense_places")).toEqual([]);
    await expect(as(BEN, "delete from expense_places")).rejects.toThrow(/permission denied/);
  });

  it("keeps places when it is edited, and never drops someone who joined", async () => {
    await join(BEN);
    await saveOpen(BEN, [500, 500, 500, 500], false, ANN, "USD");
    expect((await as<{ currency: string }>(BEN, "select currency from groups where id=$1", [own]))[0].currency).toBe("USD");
    expect(await balances()).toEqual({ [ANN]: 500, [BEN]: -500 });
    await join(CAT);
    await saveOpen(ANN, [400, 400, 400], false, BEN);
    expect(await balances()).toEqual({ [ANN]: -400, [BEN]: 800, [CAT]: -400 });
    await expect(saveOpen(ANN, [400, 400], false)).rejects.toThrow(/3 people have already joined/);
    await expect(saveOpen(EVE, [400, 400, 400], false)).rejects.toThrow(/not a member/);
  });

  it("becomes an ordinary expense once its shares are set by hand", async () => {
    await join(BEN);
    await as(ANN, "select save_expense($1,$2,false,'Dinner','food',1000,'SGD',$3,'exact','2026-12-30',$4)",
      [own, expense, ANN, split([ANN, 100], [BEN, 900])]);
    expect(await as(ANN, "select * from expense_places where expense_id=$1", [expense])).toEqual([]);
    await join(CAT);
    expect(await balances()).toEqual({ [ANN]: 900, [BEN]: -900, [CAT]: 0 });
    await expect(saveOpen(ANN, [500, 500], false)).rejects.toThrow(/just changed/);
  });

  it("lets the owner free a place, but not one that was paid for", async () => {
    await join(BEN);
    await expect(as(BEN, "select remove_member($1,$2)", [own, BEN])).rejects.toThrow(/Settle up/);
    await as(ANN, "select remove_member($1,$2)", [own, BEN]);
    expect(await balances()).toEqual({ [ANN]: 0, [BEN]: 0 });
    await join(CAT);
    await join(BEN); // takes a place again
    await as(CAT, "select record_settlement($1,$2,$3,$4,100,'SGD','2026-12-30')", [own, id(), CAT, ANN]);
    await expect(as(ANN, "select remove_member($1,$2)", [own, CAT])).rejects.toThrow(/Settle up/);
  });

  it("closes open places when whoever paid leaves", async () => {
    await join(BEN);
    await as(BEN, "select record_settlement($1,$2,$3,$4,333,'SGD','2026-12-30')", [own, id(), BEN, ANN]);
    await as(ANN, "select remove_member($1,$2)", [own, ANN]);
    await expect(join(CAT)).rejects.toThrow(/Every place/);
    expect(await balances(BEN)).toEqual({ [ANN]: 0, [BEN]: 0 });
  });

  it("checks the places, and is deleted with its group", async () => {
    expense = id();
    await expect(saveOpen(ANN, [1000])).rejects.toThrow(/between 2 and 100/);
    await expect(saveOpen(ANN, [1000, 0])).rejects.toThrow(/add up/);
    await expect(saveOpen(ANN, [500, 500], true, BEN)).rejects.toThrow(/no longer in the group/);
    await join(BEN);
    await as(ANN, "select delete_group($1)", [own]);
    expect((await db.query("select 1 from expense_places p join expenses e on e.id = p.expense_id where e.group_id=$1", [own])).rows).toEqual([]);
  });
});

describe("stays", () => {
  type Nights = Record<string, number[]>;
  const saveStay = (user: string, over: {
    stay?: string; isNew?: boolean; version?: number | null; guests?: Nights; splits?: string;
    fee?: number; prices?: number[] | null; in?: string;
  } = {}) => {
    const { stay = id(), isNew = true, version = null, guests = { [ANN]: [0, 1], [BEN]: [1] },
      splits = split([ANN, 750], [BEN, 250]), fee = 0, prices = null } = over;
    return as(user, "select save_stay($1,$2,$3,$4,'Villa',1000,'SGD',$5,'2027-01-14',2,'night',$6,$7,$8,$9)", [
      over.in ?? group, stay, isNew, version, ANN, fee, prices,
      JSON.stringify(Object.entries(guests).map(([user_id, nights]) => ({ user_id, nights }))), splits,
    ]).then(() => stay);
  };

  it("is an expense in the balances, saved once, and goes when it is deleted", async () => {
    const stay = await saveStay(BEN);
    await saveStay(BEN, { stay });
    expect(await nets()).toEqual({ [ANN]: 250, [BEN]: -250, [CAT]: 0 });
    expect(await as(CAT, "select nights, split, version from stays where expense_id=$1", [stay]))
      .toEqual([{ nights: 2, split: "night", version: 1 }]);
    await as(ANN, "select delete_expense($1,$2)", [group, stay]);
    expect(await as(ANN, "select * from stay_guests where expense_id=$1", [stay])).toEqual([]);
  });

  it("replaces the nights when changed, but not from an outdated version", async () => {
    const stay = await saveStay(ANN, { prices: [600, 300], fee: 100 });
    const change = { stay, isNew: false, version: 1, guests: { [BEN]: [0, 1] }, splits: split([BEN, 1000]) };
    await saveStay(BEN, change);
    expect(await nets()).toEqual({ [ANN]: 1000, [BEN]: -1000, [CAT]: 0 });
    expect(await as(ANN, "select user_id, nights from stay_guests where expense_id=$1", [stay]))
      .toEqual([{ user_id: BEN, nights: [0, 1] }]);
    await expect(saveStay(CAT, change)).rejects.toThrow(/just changed/);
    await as(ANN, "select delete_expense($1,$2)", [group, stay]);
    await expect(saveStay(CAT, { ...change, version: 2 })).rejects.toThrow(/deleted/);
  });

  it("checks nights, prices, fees and who is staying", async () => {
    await expect(saveStay(ANN, { guests: { [ANN]: [0, 2], [BEN]: [1] } })).rejects.toThrow(/Check the nights/);
    await expect(saveStay(ANN, { guests: { [ANN]: [0, 0], [BEN]: [1] } })).rejects.toThrow(/Check the nights/);
    await expect(saveStay(ANN, { guests: { [ANN]: [-1], [BEN]: [1] } })).rejects.toThrow(/check constraint/);
    await expect(saveStay(ANN, { guests: { [ANN]: [], [BEN]: [1] } })).rejects.toThrow(/check constraint/);
    await expect(saveStay(ANN, { guests: { [ANN]: [0, 1] } })).rejects.toThrow(/who is staying/);
    await expect(saveStay(ANN, { prices: [500, 499] })).rejects.toThrow(/add up/);
    await expect(saveStay(ANN, { prices: [1000] })).rejects.toThrow(/check constraint/);
    await expect(saveStay(ANN, { fee: 1001 })).rejects.toThrow(/add up/);
    await expect(saveStay(ANN, { splits: split([ANN, 750], [BEN, 249]) })).rejects.toThrow(/add up/);
    expect(await as(ANN, "select * from expenses where group_id=$1", [group])).toEqual([]);
  });

  it("is private to its group, and cannot be written to around the function", async () => {
    const stay = await saveStay(ANN);
    for (const table of ["stays", "stay_guests"]) {
      expect(await as(EVE, `select * from ${table}`), table).toEqual([]);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as(BEN, `delete from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    await expect(saveStay(EVE)).rejects.toThrow(/not a member/);
    await expect(as(null, "select save_stay(null,null,true,null,'',1,'',null,null,1,'',0,null,'[]','[]')"))
      .rejects.toThrow(/permission denied/);
    // Not through another group either.
    const [{ create_group: other }] = await as<{ create_group: string }>(EVE, "select create_group('X','🏝️','SGD')");
    await expect(saveStay(EVE, { stay, in: other, isNew: false, version: 1 })).rejects.toThrow(/deleted/);
    await saveStay(EVE, { stay, in: other });
    expect(await as(ANN, "select version from stays where expense_id=$1", [stay])).toEqual([{ version: 1 }]);
  });

  it("does not turn an ordinary expense into a stay", async () => {
    const expense = await save(ANN, 900, ANN, split([BEN, 900]));
    await saveStay(ANN, { stay: expense });
    await expect(saveStay(ANN, { stay: expense, isNew: false, version: 1 })).rejects.toThrow(/deleted/);
    expect(await as(ANN, "select * from stays where expense_id=$1", [expense])).toEqual([]);
  });
});

describe("friends", () => {
  const friendCode = async (user: string) =>
    (await as<{ code: string }>(user, "select my_friend_code() as code"))[0].code;
  const ask = async (user: string, owner: string) => as(user, "select request_friend($1)", [await friendCode(owner)]);
  const accept = (user: string, from: string) => as(user, "select accept_friend($1)", [from]);
  const befriend = async (user: string, owner: string) => { await ask(user, owner); await accept(owner, user); };
  const friendsOf = async (user: string) =>
    Object.fromEntries((await as<{ user_id: string; status: string }>(user, "select * from my_friends()"))
      .map((f) => [f.user_id, f.status]));
  const add = (user: string, ...users: string[]) =>
    as(user, "select add_friends_to_group($1,$2)", [group, users]);
  const memberIds = async () =>
    (await as<{ user_id: string }>(ANN, "select user_id from group_members where group_id=$1 and left_at is null", [group]))
      .map((m) => m.user_id).sort();

  beforeEach(async () => { await db.exec("delete from friendships; delete from friend_codes"); });

  it("sends a request with a code that stays the same, and makes friends once accepted", async () => {
    const annCode = await friendCode(ANN);
    expect(annCode).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    expect(await friendCode(ANN)).toBe(annCode);
    expect(await as(EVE, "select * from preview_friend($1)", [annCode]))
      .toEqual([{ display_name: "Ann", status: "none" }]);
    await as(EVE, "select request_friend($1)", [annCode.toLowerCase()]);
    await ask(EVE, ANN); // asking twice is not accepting
    expect(await friendsOf(ANN)).toEqual({ [EVE]: "received" });
    expect(await friendsOf(EVE)).toEqual({ [ANN]: "sent" });
    expect(await as(EVE, "select * from preview_friend($1)", [annCode])).toMatchObject([{ status: "sent" }]);
    await accept(ANN, EVE);
    await accept(ANN, EVE); // twice does no harm
    expect(await friendsOf(ANN)).toEqual({ [EVE]: "friend" });
    expect(await friendsOf(EVE)).toEqual({ [ANN]: "friend" });
    await ask(EVE, ANN);
    expect(await friendsOf(EVE)).toEqual({ [ANN]: "friend" });
  });

  it("lets only the person who was asked accept, and nobody be added before that", async () => {
    await ask(BEN, EVE);
    await expect(accept(BEN, EVE)).rejects.toThrow(/withdrawn/);
    await expect(accept(ANN, BEN)).rejects.toThrow(/withdrawn/);
    await expect(accept(BEN, BEN)).rejects.toThrow(/withdrawn/);
    await expect(add(BEN, EVE)).rejects.toThrow(/friends list/);
    await expect(as(BEN, "select create_group('New','🏝️','SGD',$1)", [[EVE]])).rejects.toThrow(/friends list/);
    // Declined, or withdrawn: nothing is left to accept.
    await as(EVE, "select remove_friend($1)", [BEN]);
    await expect(accept(EVE, BEN)).rejects.toThrow(/withdrawn/);
    expect(await friendsOf(BEN)).toEqual({});
  });

  it("makes friends of two people who ask each other", async () => {
    await ask(BEN, EVE);
    await ask(EVE, BEN);
    expect(await friendsOf(BEN)).toEqual({ [EVE]: "friend" });
  });

  it("refuses your own code, wrong codes and replaced codes", async () => {
    const old = await friendCode(ANN);
    await expect(as(ANN, "select request_friend($1)", [old])).rejects.toThrow(/your own/);
    await as(ANN, "select rotate_friend_code()");
    expect(await friendCode(ANN)).not.toBe(old);
    await expect(as(EVE, "select request_friend($1)", [old])).rejects.toThrow(/does not match/);
    expect(await as(EVE, "select * from preview_friend($1)", [old])).toEqual([]);
  });

  it("adds friends to a group, by any member, once", async () => {
    await befriend(BEN, EVE);
    await add(BEN, EVE, EVE, EVE);
    await add(BEN, EVE);
    expect(await memberIds()).toEqual([ANN, BEN, CAT, EVE]);
    // Adding someone who is already in keeps their role.
    await befriend(BEN, ANN);
    await add(BEN, ANN);
    expect(await as(ANN, "select role from group_members where group_id=$1 and user_id=$2", [group, ANN]))
      .toEqual([{ role: "owner" }]);
    // Someone who left can come back.
    await as(EVE, "select remove_member($1,$2)", [group, EVE]);
    expect(await memberIds()).toEqual([ANN, BEN, CAT]);
    await add(BEN, EVE);
    expect(await memberIds()).toEqual([ANN, BEN, CAT, EVE]);
  });

  it("adds nobody who is not a friend, and nobody to a group you are not in", async () => {
    await befriend(BEN, EVE);
    await expect(add(ANN, EVE)).rejects.toThrow(/friends list/);
    await expect(add(BEN, EVE, "00000000-0000-4000-8000-000000000009")).rejects.toThrow(/friends list/);
    await expect(as(BEN, "select add_friends_to_group($1, array[null]::uuid[])", [group])).rejects.toThrow(/friends list/);
    await expect(add(EVE, BEN)).rejects.toThrow(/not a member/);
    expect(await memberIds()).toEqual([ANN, BEN, CAT]);
    await as(EVE, "select remove_friend($1)", [BEN]);
    expect(await friendsOf(BEN)).toEqual({});
    await expect(add(BEN, EVE)).rejects.toThrow(/friends list/);
  });

  it("creates a group with friends in it, or not at all", async () => {
    await befriend(ANN, BEN);
    const create = (friends: string[]) =>
      as<{ id: string }>(ANN, "select create_group('New','🏝️','SGD',$1) as id", [friends]);
    const [{ id: created }] = await create([BEN]);
    expect(await as(BEN, "select user_id, role from group_members where group_id=$1 order by role", [created]))
      .toEqual([{ user_id: BEN, role: "member" }, { user_id: ANN, role: "owner" }]);
    const before = await as(ANN, "select * from my_groups()");
    await expect(create([BEN, EVE])).rejects.toThrow(/friends list/);
    expect(await as(ANN, "select * from my_groups()")).toHaveLength(before.length);
  });

  it("keeps codes and friendships private", async () => {
    await befriend(BEN, EVE);
    expect(await friendsOf(ANN)).toEqual({});
    for (const table of ["friend_codes", "friendships"]) {
      await expect(as(EVE, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as(EVE, `delete from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    for (const call of [
      "my_friend_code()", "rotate_friend_code()", "my_friends()", "preview_friend('x')", "request_friend('x')",
      "accept_friend(null)", "remove_friend(null)", "add_friends_to_group(null,'{}')", "create_group('x','x','SGD','{}')",
    ]) {
      await expect(as(null, `select ${call}`), call).rejects.toThrow(/permission denied/);
    }
    await expect(as(EVE, "select private.add_friends($1,$2)", [group, [BEN]])).rejects.toThrow(/permission denied/);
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
