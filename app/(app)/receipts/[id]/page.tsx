import type { Metadata } from "next";
import Link from "next/link";
import { deleteReceipt, reopenReceipt } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { CodeCard, InvitePeople } from "@/components/InvitePeople";
import { ReceiptClaims } from "@/components/ReceiptClaims";
import { ReceiptPeople } from "@/components/ReceiptPeople";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { Transfers } from "@/components/Transfers";
import { nameOf } from "@/lib/groups";
import { formatMoney } from "@/lib/money";
import { receiptTotal } from "@/lib/receipt";
import { loadReceipt } from "@/lib/receipts";
import { transfersByCurrency } from "@/lib/settle";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { receipt, items, claims, group, members, me, userId } = await loadReceipt(id);
  const name = nameOf(members, userId);
  const single = group.kind !== "group";
  const finished = receipt.expense_id !== null;
  const claimed = new Set(claims.map((c) => c.user_id));
  const joined = members.filter((m) => m.active);
  const onIt = (id: string) => receipt.people === null || receipt.people.includes(id);
  const total = receiptTotal(items.reduce((sum, i) => sum + i.amount, 0), receipt);
  const transfers = single ? transfersByCurrency(members, group.currency) : [];
  const { service, tax, discount, rounding } = receipt;
  const date = new Intl.DateTimeFormat("en-SG", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(receipt.spent_on));

  return (
    <>
      <RefreshOnFocus seconds={finished ? undefined : 5} />
      <Link href={single ? "/groups" : `/groups/${group.id}`} className="back">← {single ? "Groups" : group.name}</Link>
      <div className="head">
        <h1>{receipt.title}</h1>
        {!finished && <Link href={`/receipts/${id}/edit`} className="btn ghost">Edit</Link>}
      </div>
      <p className="muted">{name(receipt.paid_by)} paid {formatMoney(total, receipt.currency)} · {date}</p>

      {finished && (
        <section className="card summary">
          <p>
            <strong>Finished.</strong>{" "}
            {single ? "Everyone’s share is worked out." : `It’s in the balances of ${group.name}.`}
          </p>
          <Link href={`/groups/${group.id}`} className="btn ghost">{single ? "See payments" : "See balances"}</Link>
        </section>
      )}
      {finished && transfers.length > 0 && (
        <section className="card">
          <h2>To settle up</h2>
          <Transfers groupId={group.id} transfers={transfers} viewerId={userId} name={name} />
        </section>
      )}

      {!finished && single && (joined.length === 1 ? (
        <CodeCard group={group} members={members} name={receipt.title} note="Friends who join can pick what they had." />
      ) : (
        <section className="card head">
          <span className="grow">
            <strong>{joined.length} people joined</strong>
            <small>{joined.map((m) => name(m.user_id)).join(", ")}</small>
          </span>
          <InvitePeople group={group} members={members} name={receipt.title} label="Invite" buttonClass="btn ghost"
            note="Friends who join can pick what they had." />
        </section>
      ))}
      {!finished && !single && (
        <ReceiptPeople receiptId={id} groupName={group.name}
          people={joined.map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))}
          included={joined.filter((m) => onIt(m.user_id)).map((m) => m.user_id)} />
      )}

      <ReceiptClaims
        receiptId={id}
        version={receipt.version}
        finished={finished}
        currency={receipt.currency}
        items={items}
        claims={claims}
        charges={{ service, tax, discount, rounding }}
        viewerId={userId}
        payerId={receipt.paid_by}
        people={members
          .filter((m) => (m.active && onIt(m.user_id)) || claimed.has(m.user_id))
          .map((m) => ({ user_id: m.user_id, name: name(m.user_id), active: m.active }))}
      />

      <div className="danger">
        {finished && (
          <ActionForm action={reopenReceipt} submit="Reopen receipt" busy="Reopening…" buttonClass="btn ghost"
            confirm="Reopen this receipt? Its shares come out of the balances until it’s finished again. Payments already recorded stay."
            values={{ receipt: id }} />
        )}
        {single && <Link href={`/groups/${group.id}/settings`} className="btn ghost">People and settings</Link>}
        {(!single || me.role === "owner") && (
          <ActionForm action={deleteReceipt} submit="Delete receipt" busy="Deleting…" buttonClass="btn del"
            confirm={`Delete “${receipt.title}” for everyone? This can’t be undone.`}
            values={{ receipt: id, ...(single ? {} : { group: group.id }) }} />
        )}
      </div>
    </>
  );
}
