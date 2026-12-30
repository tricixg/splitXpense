import type { Metadata } from "next";
import Link from "next/link";
import { deleteReceipt, reopenReceipt } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AddFriends } from "@/components/AddFriends";
import { InviteCard } from "@/components/InviteCard";
import { ReceiptClaims } from "@/components/ReceiptClaims";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { nameOf } from "@/lib/groups";
import { loadReceipt } from "@/lib/receipts";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { receipt, items, claims, group, members, me, userId } = await loadReceipt(id);
  const name = nameOf(members, userId);
  const single = group.kind === "receipt";
  const finished = receipt.expense_id !== null;
  const involved = new Set([receipt.paid_by, ...claims.map((c) => c.user_id)]);
  const { service, tax, discount, rounding } = receipt;
  const date = new Intl.DateTimeFormat("en-SG", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(receipt.spent_on));

  return (
    <>
      <RefreshOnFocus seconds={finished ? undefined : 5} />
      <Link href={single ? "/" : `/groups/${group.id}`} className="back">← {single ? "Home" : group.name}</Link>
      <div className="head">
        <h1>{receipt.title}</h1>
        {!finished && <Link href={`/receipts/${id}/edit`} className="btn ghost">Edit</Link>}
      </div>
      <p className="muted">{date} · {name(receipt.paid_by)} paid</p>

      {finished && (
        <section className="card summary">
          <p>
            <strong>Finished.</strong>{" "}
            {single ? "Everyone’s share is worked out." : `It’s in the balances of ${group.name}.`}
          </p>
          <Link href={`/groups/${group.id}`} className="btn">{single ? "Settle up" : "See balances"}</Link>
        </section>
      )}

      {!finished && (
        <InviteCard code={group.join_code} groupName={single ? receipt.title : group.name}
          note={single
            ? "Friends who open the link or enter the code can claim their items."
            : `Everyone in ${group.name} can claim items. Others can join the group with this code.`} />
      )}

      {!finished && <AddFriends groupId={group.id} members={members} />}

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
          .filter((m) => m.active || involved.has(m.user_id))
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
