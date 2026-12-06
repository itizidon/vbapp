import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, it, expect, vi } from "vitest";
import { FeedbackPrivacyNotice } from "../src/components/feedback-privacy-notice";
const defaults = {
  showApprovedFeedback: false,
  showPublicSkillRatings: false,
  allowAiAnalysisOfReceivedFeedback: false,
  allowAiAnalysisOfWrittenFeedback: false,
  updatedAt: null,
};
let stored: any,
  failSave = false,
  failDismiss = false;
const calls: any[] = [];
function mount() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <FeedbackPrivacyNotice userId="user_privacy00001" />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.restoreAllMocks();
  stored = {
    version: 1,
    shouldShow: true,
    reviewedAt: null,
    dismissedAt: null,
    preferences: { ...defaults },
  };
  failSave = false;
  failDismiss = false;
  calls.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    calls.push(request);
    if (request.query.includes("ReviewPrivacy")) {
      if (failSave)
        return new Response(
          JSON.stringify({ errors: [{ message: "Save unavailable" }] }),
        );
      const { requestId, reviewNoticeVersion, ...patch } =
        request.variables.input;
      stored = {
        ...stored,
        preferences: { ...stored.preferences, ...patch },
        reviewedAt: new Date().toISOString(),
        shouldShow: false,
      };
      return new Response(
        JSON.stringify({
          data: { updateFeedbackPrivacyPreferences: stored.preferences },
        }),
      );
    }
    if (request.query.includes("DismissPrivacy")) {
      if (failDismiss)
        return new Response(
          JSON.stringify({ errors: [{ message: "Dismiss unavailable" }] }),
        );
      stored = {
        ...stored,
        dismissedAt: new Date().toISOString(),
        shouldShow: false,
      };
      return new Response(
        JSON.stringify({ data: { dismissFeedbackPrivacyNotice: stored } }),
      );
    }
    return new Response(
      JSON.stringify({ data: { myFeedbackPrivacyNotice: stored } }),
    );
  });
});
it("shows actual safe defaults and lets an existing user save all OFF without opting in", async () => {
  mount();
  const toggles = await screen.findAllByRole("switch");
  expect(toggles).toHaveLength(4);
  toggles.forEach((t) => expect(t).not.toBeChecked());
  expect(screen.getByRole("dialog")).toHaveAccessibleName(
    "Choose How BVBTips Uses Your Feedback",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Keep Everything Private" }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  const save = calls.find((c) => c.query.includes("ReviewPrivacy"));
  expect(save.variables.input).toMatchObject({
    showApprovedFeedback: false,
    showPublicSkillRatings: false,
    allowAiAnalysisOfReceivedFeedback: false,
    allowAiAnalysisOfWrittenFeedback: false,
    reviewNoticeVersion: 1,
  });
});
it("saves any subset with the same account mutation and refresh stays dismissed", async () => {
  const view = mount();
  fireEvent.click(
    await screen.findByRole("switch", {
      name: "Show my skill ratings publicly",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Preferences" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(stored.preferences).toMatchObject({
    ...defaults,
    showPublicSkillRatings: true,
  });
  expect(stored.reviewedAt).not.toBeNull();
  view.unmount();
  mount();
  await waitFor(() =>
    expect(
      calls.filter((c) => !c.query.includes("mutation")).length,
    ).toBeGreaterThan(1),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("Not Now records dismissal on the server and never sends a preference mutation", async () => {
  const view = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Not Now" }));
  await waitFor(() => expect(stored.shouldShow).toBe(false));
  expect(stored.reviewedAt).toBeNull();
  expect(calls.some((c) => c.query.includes("ReviewPrivacy"))).toBe(false);
  expect(stored.preferences).toEqual(defaults);
  view.unmount();
  mount();
  await waitFor(() => expect(calls.length).toBeGreaterThan(2));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("preserves existing ON preferences on dismissal and requires confirmation to turn all OFF", async () => {
  stored.preferences.showApprovedFeedback = true;
  mount();
  expect(
    await screen.findByRole("switch", {
      name: "Show approved feedback about me",
    }),
  ).toBeChecked();
  fireEvent.click(
    screen.getByRole("button", { name: "Keep Everything Private" }),
  );
  expect(calls.some((c) => c.query.includes("ReviewPrivacy"))).toBe(false);
  expect(
    screen.getByText(/Some saved permissions are enabled/),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm all four settings off" }),
  );
  await waitFor(() => expect(stored.shouldShow).toBe(false));
  expect(stored.preferences.showApprovedFeedback).toBe(false);
});
it("shows saving errors, keeps choices available and retries the same request ID", async () => {
  failSave = true;
  mount();
  fireEvent.click(
    await screen.findByRole("button", { name: "Save Preferences" }),
  );
  await screen.findByRole("alert");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(stored.reviewedAt).toBeNull();
  failSave = false;
  fireEvent.click(
    screen.getByRole("button", { name: "Retry saving preferences" }),
  );
  await waitFor(() => expect(stored.shouldShow).toBe(false));
  const saved = calls.filter((c) => c.query.includes("ReviewPrivacy"));
  expect(saved[0].variables.input.requestId).toBe(
    saved[1].variables.input.requestId,
  );
});
it("does not block ordinary use when dismissal fails and can retry without consent", async () => {
  failDismiss = true;
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Not Now" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(stored.preferences).toEqual(defaults);
  failDismiss = false;
  fireEvent.click(
    screen.getByRole("button", { name: "Retry saving dismissal" }),
  );
  await waitFor(() => expect(stored.shouldShow).toBe(false));
  expect(calls.some((c) => c.query.includes("ReviewPrivacy"))).toBe(false);
});
it("uses the accessible close action as Not Now", async () => {
  mount();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Not now — dismiss privacy notice",
    }),
  );
  await waitFor(() => expect(stored.shouldShow).toBe(false));
  expect(stored.preferences).toEqual(defaults);
});
it("does not show a duplicate prompt when onboarding or another device already recorded review", async () => {
  stored.shouldShow = false;
  stored.reviewedAt = new Date().toISOString();
  mount();
  await waitFor(() => expect(calls.length).toBe(1));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("does not authorize an unknown future notice using outdated disclosure copy", async () => {
  stored.version = 2;
  mount();
  await screen.findByRole("button", { name: "Refresh BVBTips" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(calls.some((c) => c.query.includes("mutation"))).toBe(false);
  expect(stored.preferences).toEqual(defaults);
});
