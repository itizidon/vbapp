"use client";
import Link from "next/link";
import type { ReactNode } from "react";
export const PRIVACY_NOTICE_VERSION = "feedback-privacy-v1";
export function FeedbackPrivacyNotice({
  children,
  assigned = false,
}: {
  children?: ReactNode;
  assigned?: boolean;
}) {
  return (
    <section
      aria-label="How your feedback is used"
      className="rounded-xl border border-border p-4 space-y-3 text-sm"
    >
      <h3 className="font-semibold">How your feedback is used</h3>
      <p>
        If you opt in, your feedback helps this player through private analytics
        and AI coaching. Comments and observations may be sent to OpenAI.
        Reviewer account details are not intentionally included in AI prompts.
        Avoid adding names or contact details to comments.
      </p>
      <p>
        Submitting feedback alone does not make comments public or opt you into public
        aggregates, advertising, unrelated research, or model training by
        BVBTips. Separate comment sharing needs author and recipient authorization. Published feedback remains visible to the recipient and its
        registered reviewer. Pending assigned reviews remain restricted until
        approval; sharing AI insights before approval requires a separate
        assigned-reviewer choice.
      </p>
      {assigned && (
        <p>
          The assigned reviewer chooses processing permissions in their account.
          Approval and private AI permission are separate choices.
        </p>
      )}
      {children}
      <p>
        <Link
          className="underline"
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Privacy notice and withdrawal options
        </Link>
      </p>
    </section>
  );
}
export function GuestPrivacyReceipts({ result }: { result: unknown }) {
  const data = result as Record<string, unknown> | undefined;
  const rows = Array.isArray(data?.submitFeedbackRequest)
    ? data.submitFeedbackRequest
    : [data?.submitGuestFeedback];
  const tokens = rows.filter(
    (r): r is { privacyWithdrawalToken: string } =>
      !!r &&
      typeof r === "object" &&
      "privacyWithdrawalToken" in r &&
      typeof r.privacyWithdrawalToken === "string",
  );
  if (!tokens.length) return null;
  return (
    <section
      className="mt-4 space-y-2 text-sm"
      aria-label="Guest privacy receipts"
    >
      <p>
        Save your private withdrawal link before handing this device to another
        reviewer. Anyone with the link can withdraw processing permissions; it
        cannot read your feedback. It expires after one year.
      </p>
      {tokens.map((r, i) => (
        <p key={r.privacyWithdrawalToken}>
          <Link
            className="underline"
            href={`/privacy/feedback#${r.privacyWithdrawalToken}`}
          >
            Manage privacy for review {i + 1}
          </Link>
        </p>
      ))}
    </section>
  );
}

export function GuestSubmissionDisclosure({text,delegated=false}:{text?:string;delegated?:boolean}) {
 return <section aria-label="Guest feedback disclosure" className="rounded-xl border border-border p-4 space-y-3 text-sm">
 <h3 className="font-semibold">How guest feedback is used</h3>
 <p>{text??"BVBTips stores your feedback for the receiving player. Guest names are unverified display names. Please avoid sensitive personal information."}</p>
 {delegated?<p>This device is signed in. Submitting a guest name does not establish that guest’s permission for AI coaching or comment sharing. This review stays excluded from those optional uses.</p>:<p>Submit Feedback saves your review without external AI. Submit with AI coaching additionally authorizes eligible comments to be processed by OpenAI and confirms you are 18 or older. This is optional and also requires the receiving player’s permission.</p>}
 <p>By submitting, you acknowledge the disclosed submission terms. <Link href="/terms" target="_blank" rel="noopener noreferrer" className="underline">Terms</Link> · <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy Policy</Link></p>
 </section>;
}
