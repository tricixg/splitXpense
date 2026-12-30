# SplitXpense

Share expenses with friends and see who owes whom.

- Accounts with an email magic link, a password, or both
- Join a group by opening an invite link or typing its 8-character code
- Send friend requests with a friend code or link, then put them in any group without sending an invite
- One “New expense” page: enter an amount or upload a receipt, for a group (or only some of its people),
  or without a group, where friends join with a code
- Split equally, by exact amounts, by percentage or by shares
- Accommodation split by night: pick it as the category, tap who stayed when, then share each night between whoever was there,
  pay one price per person per night, or split equally. Nights can have their own prices, fees are
  shared equally, and everyone can change their own nights afterwards
- Scan a receipt and let everyone claim what they had, or a share of an item. Service charge, GST,
  discounts and rounding follow in proportion. Works in a group, or on its own with a code or link
- Suggested payments to settle up, as few as possible in each currency, and a record of payments made
- “Record payment” starts with everything you owe, or are owed, filled in per person and currency.
  Tick what was paid, or see what it all comes to in one currency at a rate you enter, and pay that
- A base currency per group; expenses and payments can be in any currency, and a whole group's balances
  in other currencies can be converted to the base one

**Stack:** Next.js 16 (App Router), React 19, TypeScript, Supabase (Postgres + Auth), Vercel, Vitest.

`/features` shows the main features to people who have not signed up yet.

## Run it locally

Needs Node 20+ and Docker.

```bash
npm install
npx supabase start            # applies supabase/migrations and prints the keys
cp .env.example .env.local    # http://127.0.0.1:54321 and the publishable key
npm run dev
```

Open http://localhost:3000. Emails are not sent; read them at http://127.0.0.1:54324.

`npm test` runs the logic tests and the database tests (in-process Postgres, no Docker needed).

## Put it online

1. **Supabase:** create a project of its own, then run `npx supabase link` and `npx supabase db push`
   (or paste `supabase/migrations/*.sql` into the SQL editor).
2. **Authentication → URL configuration:** set the site URL to your domain and add
   `https://your-domain/auth/callback**` to the redirect URLs.
3. **Authentication → SMTP:** connect an email provider. Supabase's built-in sender only delivers to
   members of your Supabase organisation and only a few emails an hour, so friends could not sign up.
4. **Authentication → Email templates:** paste `supabase/templates/magic_link.html`,
   `confirmation.html` and `recovery.html`. With the default templates, links only work in the
   browser that asked for them, which fails when a mail app opens its own browser.
5. **Authentication → Email provider:** set the minimum password length to 8.
6. **Vercel:** import this repository and set the variables in `.env.example`. `ANTHROPIC_API_KEY`
   (from https://platform.claude.com) is what reads receipt photos. Without it, people type the items in.

7. **Privacy and terms:** `/privacy` and `/terms` describe this app's own setup. Before running your
   own copy, check them and set the contact address in `lib/legal.ts` to an inbox you read.

When updating, run new migrations before deploying the code that uses them.

## How it works

- Amounts are integers in the currency's minor unit. Shares always add up to the total exactly;
  leftover cents go to the largest fractions first (`lib/split.ts`).
- Balances are kept per currency, and each currency's balances add up to zero. Converting a
  currency moves everyone's balance in it into the base currency at one rate, rounded the same way
  so the result still adds up to zero. A conversion can be undone like a payment.
- A payment made in another currency clears the original debt (`amount`, `currency`) and notes what was
  handed over (`paid_amount`, `paid_currency`, `paid_rate`), so nobody else's balance changes.
- An open group page looks for changes every 10 seconds. Expense forms look for new members just as
  often and point them out, but leave them out of the split until they are added (`lib/use-people.ts`).
- Browsers can read only their own groups (row level security) and cannot write to tables. Every
  change goes through a SQL function that checks membership and locks the group
  (`supabase/migrations`), called from `app/actions.ts`.
- Using someone's friend code sends them a request. Once they accept, both can add each other to groups. Codes can be replaced, and removing a friend leaves shared groups as they are.
- Accommodation is an ordinary expense plus a row in `stays` and the nights of each guest. Shares are
  worked out again on every change (`lib/stay.ts`), and a change based on outdated nights is refused.
- A receipt belongs to a group; one split on its own gets a small group of kind `receipt`, so codes,
  balances and payments work the same. Claims are kept apart from the balances until someone finishes
  the receipt, which saves an ordinary expense. Reopening it removes that expense (`lib/receipt.ts`).
- `receipts.people` is who can claim items; null is everyone in the group. Taking someone out clears
  their claims.
- An amount split without a group gets a small group of kind `expense`, with a row in `expense_places`
  for each share. Joining takes the next open place at its fixed price; until then whoever paid carries
  it. When every place is taken nobody else can join. Saving other shares by hand ends the places.
- Receipt photos are made smaller in the browser, sent to Claude to be read and not stored. Each
  person can have 20 read a day, and everyone together 500 (`start_receipt_scan` in the newest
  migration that defines it). Files that aren't JPEG, PNG or WebP inside are refused (`lib/photo-type.ts`).
- Any member can add, edit or delete expenses and payments. Owners can also rename the group, replace
  the invite code, remove people and delete the group.
- People can only leave, or be removed, with a zero balance. Their name stays on old expenses.
