import type { Metadata } from "next";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What SplitXpense stores about you, who can see it, and how to have it removed.",
};

export default function PrivacyPage() {
  const contact = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <>
      <h1>Privacy policy</h1>
      <p>
        SplitXpense is a small, free app for sharing expenses with friends, run by an individual in
        Singapore. It has no ads and no analytics, and your information is never sold. This page
        explains what the app keeps, why, and what you can ask for.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your account:</strong> your email address, the name you choose, and a password if you
          set one. Passwords are stored only in scrambled (hashed) form.</li>
        <li><strong>What you and your groups enter:</strong> groups and who is in them, expenses, who paid,
          how costs are split, nights stayed, receipt items and who claimed them, payments and currency
          conversions. Other people may enter information about you, such as your share of a bill.</li>
        <li><strong>Your friends:</strong> your friend code, who your friends are, and friend requests that
          haven’t been answered.</li>
        <li><strong>Receipt photos:</strong> used once to read the receipt, as described below. We don’t
          store them.</li>
        <li><strong>Technical records:</strong> when you scan a receipt, to apply daily limits, and the logs
          our hosting providers keep to run and protect the service, such as IP addresses, browser type
          and sign-in times.</li>
      </ul>
      <p>SplitXpense does not connect to your bank and never asks for card or bank details.</p>

      <h2>What we use it for</h2>
      <p>
        To sign you in, show your groups and balances, read receipts you choose to scan, send
        account emails such as sign-in links, answer you when you write to us, and keep the service
        working and safe from abuse. We don’t send marketing emails.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li><strong>People in your groups</strong> see your name and everything entered in that group. They
          don’t see your email address in the app.</li>
        <li><strong>Anyone signed in with a group’s invite link or code</strong> can see its name, icon,
          currency and number of members, and can join it. Only share invites with people you trust.</li>
        <li><strong>Anyone signed in with your friend link or code</strong> can see your name and send you a
          friend request. Friends can add each other to groups. You can replace your code at any time.</li>
        <li><strong>The person who runs SplitXpense</strong> can access stored information when needed to fix a
          problem, answer a request or deal with abuse.</li>
        <li><strong>Authorities</strong>, if the law requires it.</li>
      </ul>

      <h2>Companies that help run the app</h2>
      <ul>
        <li><strong>Supabase</strong> stores the database, in Singapore, and handles sign-in.</li>
        <li><strong>Vercel</strong> hosts the website.</li>
        <li><strong>Resend</strong> delivers account emails.</li>
        <li><strong>Anthropic</strong> reads receipt photos with its Claude AI models.</li>
      </ul>
      <p>
        They handle information to provide these services to us, and some of them do so outside
        Singapore, including in the United States. By using the app you agree to your information
        being handled there for the purposes on this page.
      </p>

      <h2>Receipt photos</h2>
      <p>
        When you scan a receipt, the photo is made smaller on your device and sent through our server
        to Anthropic, which returns the text. We keep only the details you then save. Anthropic may keep
        the photo and the result for a limited time, normally up to 30 days, or longer if needed for
        safety or legal reasons. It does not use them to train its models by default. If you’d rather not
        send a photo, type the items in instead. Cover anything on the receipt you don’t want to share.
      </p>

      <h2>Cookies</h2>
      <p>
        We use only cookies the app needs: to keep you signed in and to remember whether you chose
        light or dark mode. There are no advertising or tracking cookies.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Your account and groups are kept until you ask us to delete them or a group is deleted.</li>
        <li>Deleting an expense, payment or group removes it from the app for everyone in it.</li>
        <li>If you leave a group, your name stays on its past records so that everyone else’s balances
          still make sense.</li>
        <li>Copies in providers’ backups and logs can last a little longer before they expire.</li>
      </ul>

      <h2>Your choices</h2>
      <p>
        You can change your name and password on the Account page. Write to {contact} from the email
        address on your account to get a copy of your information, correct it, withdraw your consent,
        or delete your account. When we delete an account, we remove your email address and sign-in
        details and replace your name in shared groups. The amounts stay, because they are also your
        friends’ records. We aim to reply within 30 days. Without the information the app needs, we
        can’t keep your account open.
      </p>

      <h2>Security</h2>
      <p>
        Connections are encrypted, and the database lets people read only the groups they are in. No
        service can promise perfect security. If a breach is likely to cause you serious harm, we will
        tell you and the authorities as the law requires.
      </p>

      <h2>Children</h2>
      <p>SplitXpense is not meant for children under 13. If a child has signed up, tell us and we will remove the account.</p>

      <h2>Changes and questions</h2>
      <p>
        If this policy changes, we will update this page and its date, and tell you in the app or by
        email if the change is important. For questions or complaints about your information, write to
        the person responsible for data protection at {contact}. You can also contact
        Singapore’s Personal Data Protection Commission.
      </p>
    </>
  );
}
