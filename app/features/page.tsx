import type { Metadata } from "next";
import Link from "next/link";
import { LegalLinks } from "@/components/LegalLinks";
import { Logo } from "@/components/Logo";
import { convertAmount, CURRENCIES, formatMoney } from "@/lib/money";
import { claimCosts, splitReceipt, type Claim } from "@/lib/receipt";
import { getSession } from "@/lib/session";
import { suggestTransfers, type Transfer } from "@/lib/settle";
import { stayDay, stayShares, type Stay } from "@/lib/stay";

const description =
  "Split trips and meals across currencies, settle up in the fewest payments, share accommodation by night, and scan receipts so everyone picks what they had.";

export const metadata: Metadata = {
  title: "Features",
  description,
  openGraph: { title: "SplitXpense features", description },
};

/** Everyone can read this, signed in or out. The examples are worked out by the app's own code. */
export default async function FeaturesPage() {
  const signedIn = Boolean(await getSession());
  const action = signedIn
    ? <Link href="/" className="btn">Open SplitXpense</Link>
    : <Link href="/login?signup=1" className="btn">Create a free account</Link>;

  return (
    <div className="features">
      <header className="features-bar">
        <Link href="/" className="brand"><Logo /></Link>
        {!signedIn && <Link href="/login" className="btn ghost sm">Sign in</Link>}
      </header>
      <main>
        <section className="features-hero">
          <div>
            <h1>Everyone pays their share, down to the last cent</h1>
            <p>
              Add what you spent on the trip, the dinner or the flat. SplitXpense works out who owes whom,
              even across currencies.
            </p>
            {action}
          </div>
          <svg viewBox="0 0 720 720" aria-hidden>
            <path fill="var(--moss)" d="M0 720 551 0h169L169 720Z" />
            <circle cx="121" cy="121" r="121" fill="var(--rust)" />
            <circle cx="599" cy="599" r="121" fill="var(--rust)" />
          </svg>
        </section>

        <Feature title="Mix currencies on one trip" example={<Currencies />}
          text={`Record each expense in the currency you paid, with ${CURRENCIES.length} to choose from. Balances stay separate, so nobody loses out to a guessed rate.`}>
          <li>Pay a friend back in another currency, at a rate you both agree on</li>
          <li>Or convert the whole group’s balances to one currency at the end</li>
        </Feature>

        <Feature title="Settle up in the fewest payments" example={<FewestPayments />}
          text="After a week of paying for each other, everyone owes everyone. SplitXpense cancels out what it can and suggests the few payments that are left.">
          <li>Same result for every person, with fewer bank transfers</li>
          <li>Tick off each payment once it’s made</li>
        </Feature>

        <Feature title="Split accommodation by night" example={<Nights />}
          text="Someone arrives late, someone leaves early. Mark who stayed when, and each night is shared by the people who were there.">
          <li>Set different prices for weekends, and share cleaning fees equally</li>
          <li>Plans change: everyone can update their own nights</li>
        </Feature>

        <Feature title="Scan the receipt, pick what you had" example={<Receipt />}
          text="Take a photo and the items fill themselves in. Check them, share the link, and everyone taps what they ate.">
          <li>Shared a dish? Pick it together and it’s split between you</li>
          <li>Service charge, GST and discounts follow what each person had</li>
        </Feature>

        <section className="features-end">
          <h2>{signedIn ? "Ready for the next one?" : "Start with your next bill"}</h2>
          <p>
            {signedIn
              ? "Add an expense and share the link with your friends."
              : "It’s free. All you need is an email address, and friends can join your group with a link."}
          </p>
          {action}
        </section>
      </main>
      <LegalLinks />
    </div>
  );
}

function Feature({ title, text, example, children }: {
  title: string;
  text: string;
  example: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="feature">
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
        <ul>{children}</ul>
      </div>
      <figure className="card" aria-label={`Example: ${title}`}>{example}</figure>
    </section>
  );
}

// --- Examples: one trip to Osaka with four friends ---------------------------

function Currencies() {
  const spent = [
    { icon: "✈️", name: "Flights", payer: "You", amount: 124000, currency: "SGD" },
    { icon: "🍜", name: "Ramen in Osaka", payer: "Mei", amount: 16800, currency: "JPY" },
    { icon: "🍢", name: "Satay on the stopover", payer: "Arun", amount: 12000, currency: "MYR" },
  ];
  const [rate, owed] = ["0.0088", 16800 / 4];
  return (
    <>
      <ul className="list">
        {spent.map((e) => (
          <li key={e.name} className="item">
            <span className="avatar" aria-hidden>{e.icon}</span>
            <span className="grow"><strong>{e.name}</strong><small>{e.payer} paid, split 4 ways</small></span>
            <span className="num">{formatMoney(e.amount, e.currency)}</span>
          </li>
        ))}
      </ul>
      <p className="callout mine">
        <span>You owe Mei {formatMoney(owed, "JPY")}<small>Pay in SGD at {rate}</small></span>
        <strong>{formatMoney(convertAmount(owed, "JPY", "SGD", rate)!, "SGD")}</strong>
      </p>
    </>
  );
}

const PLACES: Record<string, [number, number]> = {
  Mei: [28, 28], Dan: [172, 28], Arun: [28, 142], Siti: [172, 142],
};
const DEBTS: Transfer[] = [
  { from: "Arun", to: "Mei", amount: 5000 },
  { from: "Arun", to: "Dan", amount: 3000 },
  { from: "Siti", to: "Arun", amount: 2000 },
  { from: "Siti", to: "Dan", amount: 4000 },
  { from: "Dan", to: "Mei", amount: 3500 },
  { from: "Mei", to: "Siti", amount: 2500 },
];

function FewestPayments() {
  const payments = suggestTransfers(Object.keys(PLACES).map((user_id) => ({
    user_id,
    net: DEBTS.reduce((net, d) => net + (d.to === user_id ? d.amount : 0) - (d.from === user_id ? d.amount : 0), 0),
  })));
  return (
    <>
      <div className="compare">
        <Arrows id="before" color="var(--rust)" transfers={DEBTS} label="Paying back every debt" />
        <Arrows id="after" color="var(--moss)" transfers={payments} label="With SplitXpense" />
      </div>
      <ul className="list">
        {payments.map((t) => (
          <li key={t.from} className="item">
            <span className="grow"><strong>{t.from}</strong> pays <strong>{t.to}</strong></span>
            <span className="num">{formatMoney(t.amount, "SGD")}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Who pays whom, as arrows between the four friends. */
function Arrows({ id, color, transfers, label }: { id: string; color: string; transfers: Transfer[]; label: string }) {
  return (
    <div className="arrows">
      <svg viewBox="0 0 200 170" aria-hidden>
        <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0 0 8 4 0 8Z" fill={color} />
        </marker>
        {transfers.map(({ from, to }) => {
          const [[x1, y1], [x2, y2]] = [PLACES[from], PLACES[to]];
          const length = Math.hypot(x2 - x1, y2 - y1);
          const [dx, dy] = [((x2 - x1) / length) * 28, ((y2 - y1) / length) * 28];
          return (
            <line key={from + to} x1={x1 + dx} y1={y1 + dy} x2={x2 - dx} y2={y2 - dy}
              stroke={color} strokeWidth="2.5" markerEnd={`url(#${id})`} />
          );
        })}
        {Object.entries(PLACES).map(([name, [x, y]]) => (
          <g key={name}>
            <circle cx={x} cy={y} r="24" fill="var(--fill-strong)" />
            <text x={x} y={y + 5} textAnchor="middle" fontSize="14" fontWeight="600" fill="var(--ink)">{name}</text>
          </g>
        ))}
      </svg>
      <p><strong>{transfers.length} payments</strong><small>{label}</small></p>
    </div>
  );
}

const STAY: Stay = {
  total: 72000, nights: 3, split: "night", fee: 0, prices: null,
  guests: [
    { user_id: "Mei", nights: [0, 1, 2] },
    { user_id: "Arun", nights: [0, 1, 2] },
    { user_id: "Dan", nights: [0, 1] },
    { user_id: "Siti", nights: [2] },
  ],
};

function Nights() {
  const shares = new Map(stayShares(STAY).map((s) => [s.user_id, s.amount]));
  const nights = Array.from({ length: STAY.nights }, (_, i) => i);
  return (
    <>
      <p className="head"><strong>Apartment in Namba</strong><span className="num">{formatMoney(STAY.total, "SGD")}</span></p>
      <table className="stayed">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Guest</span></th>
            {nights.map((n) => <th key={n} scope="col">{stayDay("2027-01-14", n, { weekday: "short" })}</th>)}
            <th scope="col" className="num">Share</th>
          </tr>
        </thead>
        <tbody>
          {STAY.guests.map((g) => (
            <tr key={g.user_id}>
              <th scope="row">{g.user_id}</th>
              {nights.map((n) => (
                <td key={n}>
                  <span data-on={g.nights.includes(n)}>
                    {g.nights.includes(n) ? "✓" : ""}
                    <span className="sr-only">{g.nights.includes(n) ? "stayed" : "not there"}</span>
                  </span>
                </td>
              ))}
              <td className="num"><strong>{formatMoney(shares.get(g.user_id)!, "SGD")}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const ITEMS = [
  { id: "crab", name: "Chilli crab", quantity: 1, amount: 8800, by: ["Mei", "Arun", "Dan", "Siti"] },
  { id: "rice", name: "Fried rice", quantity: 1, amount: 1200, by: ["Arun", "Dan"] },
  { id: "beer", name: "Beer", quantity: 2, amount: 2400, by: ["Mei", "Dan"] },
  { id: "tea", name: "Iced tea", quantity: 1, amount: 400, by: ["Siti"] },
];

function Receipt() {
  const claims: Claim[] = ITEMS.flatMap((i) => i.by.map((user_id) => ({ item_id: i.id, user_id, shares: 1 })));
  // 10% service charge, then 9% GST on both.
  const split = splitReceipt(ITEMS, claims, { service: 1280, tax: 1267, discount: 0, rounding: 0 });
  return (
    <>
      <ul className="list">
        {ITEMS.map((item) => (
          <li key={item.id} className="had-by">
            <p className="head">
              <span>{item.quantity > 1 && <span className="muted">{item.quantity} × </span>}<strong>{item.name}</strong></span>
              <span className="num">{formatMoney(item.amount, "SGD")}</span>
            </p>
            <small>
              {[...claimCosts(item, claims.filter((c) => c.item_id === item.id))].map(([name, cost]) => (
                <span key={name} className="tag">{name} · {formatMoney(cost, "SGD")}</span>
              ))}
            </small>
          </li>
        ))}
      </ul>
      <dl className="callout shares">
        {split.people.map((p) => (
          <div key={p.user_id}><dt>{p.user_id}</dt><dd>{formatMoney(p.total, "SGD")}</dd></div>
        ))}
      </dl>
      <p className="muted center"><small>With 10% service charge and 9% GST</small></p>
    </>
  );
}
