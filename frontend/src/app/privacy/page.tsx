import Link from "next/link";
export const metadata = { title: "Feedback privacy" };
export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  const email =
    contact && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : null;
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5 sm:p-10 text-sm leading-7">
      <h1 className="text-3xl">How BVBTips uses feedback</h1>
      <p>
        Notice version: feedback-privacy-v1. Offered in the USA. This notice
        describes current feedback controls; it is not a claim of legal
        compliance.
      </p>
      <h2 className="text-xl">Accounts and sign-in</h2>
      <p>
        Clerk manages BVBTips accounts, credentials, verification, sessions,
        profile identity and optional Google or Facebook connections. Account
        settings let you manage your identity, security and account deletion.
        BVBTips does not store your password or a copied account directory in
        PostgreSQL. Application activity references your Clerk account ID.
      </p>
      <p>
        Deleting an account queues removal of private application data and
        anonymization of shared match and review history. Reusable drills and
        demonstrations remain available, with creator attribution removed.
        You can also contact us using the address below about your data.
      </p>
      <h2 className="text-xl">Feedback &amp; Privacy account preferences</h2>
      <p>Account Settings has four independent permissions, off by default: sharing approved comments with authorized match viewers; displaying aggregate skill ratings on a public profile; external AI analysis of feedback received; and external AI analysis of feedback written. A public profile is still required for public ratings. These choices do not change internal rating calculations or delete original feedback.</p>
      <p>Comment sharing requires separate author authorization and recipient sharing authorization for a future eligible approval. Previously private comments are not automatically shared. Shared comments omit the author’s account identity; free text may still identify people, so avoid including personal details. Turning sharing off hides comments within this scope. Turning it on again only restores comments with existing valid sharing authorization.</p>
      <p>Optional external AI analysis requires current recipient and registered-author permissions, applicable per-review permissions, moderation and approval or explicit pending-review authorization. Guest feedback requires its own submission permission. Legacy analytics or aggregate permissions are not treated as broader account consent. External feedback processing is blocked for minors and accounts with an unknown age; this restriction is not an age-verification guarantee.</p>
      <h2 className="text-xl">One-time privacy settings notice</h2>
      <p>After profile onboarding, BVBTips offers these choices once per notice version. Saving can leave every optional permission off. Keep Everything Private turns all four off, with confirmation if saved permissions are on. Not Now records dismissal without changing preferences or granting consent. Reviewed/dismissed timestamps are stored separately in Clerk private metadata so the notice does not repeatedly appear across devices. If saving dismissal fails, it may appear again after refresh until the dismissal is successfully saved. Account Settings remains available at any time.</p>
      <h2 className="text-xl">Private analytics and AI coaching</h2>
      <p>
        Feedback includes ratings, optional comments, match associations and
        reviewer identity or guest name. The recipient and registered reviewer
        can access published original feedback; pending assigned reviews remain
        restricted until approval. Submitting a review does not require opting
        in to analytics or AI.
      </p>
      <p>
        Private numerical analytics and private AI coaching are separate
        permissions. Registered reviewers use saved account settings. Guest feedback has a visible disclosure and a separate optional Submit with AI coaching (18+) action. Ordinary guest submission supports eligible private numerical analytics without external AI. Signed-in delegated guest submissions cannot grant a guest’s optional AI or sharing permissions. A nickname and a signed-out browser do not verify identity or age. When AI is permitted and the
        review is published or the assigned reviewer separately permits
        recipient AI before approval, comments may be sent to OpenAI to extract
        volleyball observations. Observations are embedded by OpenAI and stored
        in our PostgreSQL database. AI coaching may send minimized aggregates,
        observation snippets, your questions and limited chat history to OpenAI.
        We omit account emails/usernames, internal user IDs, reviewer rating
        snapshots and match rosters from extraction; free text can still contain
        identifying details. Avoid including them.
      </p>
      <p>
        OpenAI is an external processor. Responses requests use store:false,
        which does not guarantee zero provider retention. OpenAI documents
        default abuse-monitoring retention of up to 30 days, with exceptions and
        account-specific controls. API data is not used for training by default
        unless sharing is opted into; deployment operators must verify their
        actual agreement and settings.{" "}
        <a
          className="underline"
          href="https://developers.openai.com/api/docs/guides/your-data"
          target="_blank"
          rel="noopener noreferrer"
        >
          OpenAI data controls
        </a>
        .
      </p>
      <h2 className="text-xl">Pending reviews and AI insights</h2>
      <p>
        Submitted guest reviews can support private AI coaching with the
        permissions above, but never change internal ratings. Assigned pending
        reviews remain private to the assigned reviewer unless that reviewer
        separately allows recipient AI insights and comment excerpts before
        approval. That choice is optional, recorded with its own notice version,
        and can be withdrawn in the legacy per-review Feedback privacy controls. It does
        not approve the review or verify authorship. Historical pending reviews
        are not automatically opted in.
      </p>
      <h2 className="text-xl">Public sharing and other uses</h2>
      <p>
        Public aggregate sharing is a separate opt-in, off by default. The
        public statistics endpoint requires at least 10 reviews and 5 registered
        reviewers; it does not disclose comments or reviewer identities. These
        thresholds reduce identification risk, not eliminate it. A public
        account exposes match history, not private AI feedback. BVBTips does not
        use this feedback permission to authorize advertising, unrelated
        research, model training or additional secondary uses.
      </p>
      <h2 className="text-xl">Your choices, withdrawal and deletion</h2>
      <p>
        Registered reviewers manage each review through{" "}
        <Link className="underline" href="/privacy/feedback">
          Feedback privacy
        </Link>
        , including reviews assigned for approval. Nobody else may grant these
        permissions on their behalf. Unverified guests receive a
        purpose-limited, one-year withdrawal receipt after submitting; save it
        before leaving the device. A receipt can withdraw processing but cannot
        view feedback or grant permission. Guest names do not establish verified
        identity.
      </p>
      <p>
        Recipients and registered authors can disable the corresponding AI permission in Account → Feedback & Privacy. Withdrawal or
        removal excludes prohibited sources from future optional AI use and
        invalidates affected profiles and saved-answer access. Account changes
        quarantine affected observations, vectors and cached content; approved
        retention cleanup can remove those optional artifacts later. Existing
        per-review withdrawal and deletion procedures may remove affected
        derived content immediately. Original reviews and independent rating
        history are preserved unless normal deletion rules apply. User-written
        questions and operational usage records may remain under retention
        rules. Conversations expire 90 days after creation by default; an
        operator must run retention cleanup. Feedback deletion is soft deletion;
        original ratings, audit events and snapshots can remain until an
        authorized retention process removes them. Invalidation cannot recall
        copies already sent to an external provider or downloaded by a user.
      </p>
      <p>
        Current preferences are stored in Clerk private metadata. BVBTips records minimal preference-change audit events (account ID, purpose, previous/new choice, timestamp, request ID and application status) without feedback content. Pending or failed updates block optional processing until retried. Audit history is removed by the existing account deletion worker; operators must include it in their retention and data-request procedures.
      </p>
      <p>
        Historical feedback is not newly opted in by this change. Previously
        excluded feedback remains excluded until its reviewer makes an informed
        choice. Existing ordinary match statistics and internal rating
        calculations are separate functionality.
      </p>
      <h2 className="text-xl">Operator and requests</h2>
      {email ? (
        <p>
          Privacy requests and help with lost guest receipts:{" "}
          <a className="underline" href={`mailto:${email}`}>
            {email}
          </a>
          .
        </p>
      ) : (
        <p>
          Operator privacy contact details are not configured in this
          deployment. The operator must supply a contact and complete state,
          age, retention and rights review before public rollout.
        </p>
      )}
      <p>
        Guest receipts and account controls do not replace applicable access,
        correction or deletion rights. Legal entity, state-law applicability,
        treatment of minors, international processing arrangements and
        production retention require operator review. The linked feedback submission terms describe this workflow; full service terms still require operator review.
      </p>
      <Link className="underline" href="/privacy/feedback">
        Manage feedback privacy
      </Link>
    </main>
  );
}
