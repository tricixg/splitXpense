# SplitXpense

Share expenses with friends and see who owes whom.

- Accounts with an email magic link, a password, or both
- Join a group by opening an invite link or typing its 8-character code
- Split equally, by exact amounts, by percentage or by shares
- Suggested payments to settle up, and a record of payments made
- A base currency per group; expenses and payments can be in any currency, and balances in other
  currencies can be converted to the base one at a rate you enter when settling up

**Stack:** Next.js 16 (App Router), React 19, TypeScript, Supabase (Postgres + Auth), Vercel, Vitest.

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
6. **Vercel:** import this repository and set the two variables in `.env.example`.

## How it works

- Amounts are integers in the currency's minor unit. Shares always add up to the total exactly;
  leftover cents go to the largest fractions first (`lib/split.ts`).
- Balances are kept per currency, and each currency's balances add up to zero. Converting a
  currency moves everyone's balance in it into the base currency at one rate, rounded the same way
  so the result still adds up to zero. A conversion can be undone like a payment.
- Browsers can read only their own groups (row level security) and cannot write to tables. Every
  change goes through a SQL function that checks membership and locks the group
  (`supabase/migrations`), called from `app/actions.ts`.
- Any member can add, edit or delete expenses and payments. Owners can also rename the group, replace
  the invite code, remove people and delete the group.
- People can only leave, or be removed, with a zero balance. Their name stays on old expenses.
