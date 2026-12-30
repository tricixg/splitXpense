import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The rules for using SplitXpense.",
};

export default function TermsPage() {
  return (
    <>
      <h1>Terms of use</h1>
      <p>
        These terms are between you and the individual in Singapore who runs SplitXpense (“we”). By
        creating an account or using the app, you agree to them. If you don’t agree, please don’t use it.
        The <Link href="/privacy">privacy policy</Link> explains how we handle your information.
      </p>

      <h2>What SplitXpense does</h2>
      <p>
        It keeps a shared record of expenses and works out who owes whom. It does not hold or move
        money. A payment recorded in the app is only a note that someone paid; the payment itself
        happens elsewhere. We are not a bank, payment service or debt collector, and nothing in the app
        is financial, tax or legal advice.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 13. If you are under 18, have a parent or guardian’s permission.</li>
        <li>Use an email address that is yours, and keep access to it and your password safe.</li>
        <li>Tell us if you think someone else is using your account.</li>
      </ul>

      <h2>Groups are shared</h2>
      <ul>
        <li>Anyone in a group can add, change or delete its expenses and payments. Owners can also remove
          people and delete the group.</li>
        <li>Anyone with an invite link or code can join. Owners can replace the code at any time.</li>
        <li>What is owed is between you and the people in your group. We don’t settle disagreements or
          guarantee that anyone will pay.</li>
      </ul>

      <h2>Check the numbers</h2>
      <p>
        Receipts are read by AI, which can get items, prices or dates wrong. Suggested payments
        depend on what people entered, and currencies are converted at the rate someone typed in.
        Check amounts before you pay, and keep your own copy of anything important.
      </p>

      <h2>Fair use</h2>
      <p>Please don’t:</p>
      <ul>
        <li>break the law, or harass, deceive or impersonate anyone</li>
        <li>enter other people’s private information without a good reason</li>
        <li>upload anything that isn’t a receipt or that you have no right to share</li>
        <li>try to reach other people’s groups, get around limits, or disrupt or overload the service</li>
      </ul>

      <h2>What you enter</h2>
      <p>
        It stays yours. You let us store, process and show it to your groups so that the app can work.
      </p>

      <h2>Price and tips</h2>
      <p>
        The app is free. “Buy me a coffee” is a voluntary tip made outside the app. It doesn’t buy any
        feature or service.
      </p>

      <h2>Changes, stopping and ending</h2>
      <p>
        You can stop using SplitXpense at any time and ask us to delete your account. We may change
        or stop parts of the app, and may suspend an account that breaks these terms or puts others at
        risk. If we close the app, we will try to give you notice so you can save your records.
      </p>

      <h2>Our responsibility</h2>
      <p>
        SplitXpense is provided as it is, without a promise that it will always be available, correct or
        free of errors. As far as the law allows, we are not responsible for losses that come from using
        it, including wrong amounts, lost records, or payments between people. Nothing here limits
        responsibility or rights that the law does not allow to be limited.
      </p>

      <h2>Law and updates</h2>
      <p>
        Singapore law applies, and its courts deal with disputes, unless the law where you live gives you
        rights that can’t be changed by agreement. If we update these terms, we will change the date on
        this page and tell you in the app or by email if the change is important. If you keep using the app
        after that, the new terms apply.
      </p>

      <h2>Contact</h2>
      <p>Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
