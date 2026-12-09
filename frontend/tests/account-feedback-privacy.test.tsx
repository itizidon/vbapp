import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, it, expect, vi } from "vitest";
import {
  feedbackPrivacyGroups,
  FeedbackPrivacySettingsSection,
} from "../src/components/feedback-privacy-settings";
vi.mock("@/lib/hooks", () => ({
  useUser: () => ({ data: { me: { id: "user_testaccount0001" } } }),
}));
const defaults = {
  showApprovedFeedback: false,
  showPublicSkillRatings: false,
  allowAiAnalysisOfReceivedFeedback: false,
  allowAiAnalysisOfWrittenFeedback: false,
  updatedAt: null,
};
const privacyItems = feedbackPrivacyGroups.flatMap<
  (typeof feedbackPrivacyGroups)[number]["items"][number]
>((group) => group.items);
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
      <FeedbackPrivacySettingsSection />
    </QueryClientProvider>,
  );
}
beforeEach(() => vi.restoreAllMocks());
describe("account feedback privacy", () => {
  it("loads four actual saved switches, saves only one preference and persists saved values on remount", async () => {
    let value = { ...defaults };
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) => {
        const request = JSON.parse(String(init?.body));
        if (request.query.includes("mutation")) {
          value = { ...value, ...request.variables.input };
          return new Response(
            JSON.stringify({
              data: { updateFeedbackPrivacyPreferences: value },
            }),
          );
        }
        return new Response(
          JSON.stringify({ data: { myFeedbackPrivacyPreferences: value } }),
        );
      });
    const view = mount();
    expect(screen.getByText("Loading privacy settings…")).toBeInTheDocument();
    const switches = await screen.findAllByRole("switch");
    expect(switches).toHaveLength(4);
    switches.forEach((input) => expect(input).not.toBeChecked());
    fireEvent.click(
      screen.getByRole("switch", { name: "Show approved feedback about me" }),
    );
    await screen.findByText("Privacy settings saved.");
    expect(
      screen.getByRole("switch", { name: "Show approved feedback about me" }),
    ).toBeChecked();
    const body = fetch.mock.calls
      .map(([, init]) => JSON.parse(String(init?.body)))
      .find((r) => r.query.includes("mutation"));
    expect(body.variables.input).toMatchObject({ showApprovedFeedback: true });
    expect(Object.keys(body.variables.input).sort()).toEqual([
      "requestId",
      "showApprovedFeedback",
    ]);
    view.unmount();
    mount();
    expect(
      await screen.findByRole("switch", {
        name: "Show approved feedback about me",
      }),
    ).toBeChecked();
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
  });
  it("shows errors without presenting an unsaved toggle as enabled", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (_url, init) =>
        new Response(
          JSON.stringify(
            JSON.parse(String(init?.body)).query.includes("mutation")
              ? { errors: [{ message: "Unable to save" }] }
              : { data: { myFeedbackPrivacyPreferences: defaults } },
          ),
        ),
    );
    mount();
    const control = await screen.findByRole("switch", {
      name: "Allow AI to analyze feedback I write",
    });
    fireEvent.click(control);
    await screen.findByRole("alert");
    expect(
      screen.getByRole("button", { name: "Retry saving this preference" }),
    ).toBeEnabled();
    await waitFor(() => expect(control).not.toBeChecked());
  });
  it("disables all switches during a save to prevent conflicting changes", async () => {
    let done: (response: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) =>
      JSON.parse(String(init?.body)).query.includes("mutation")
        ? new Promise<Response>((resolve) => {
            done = resolve;
          })
        : new Response(
            JSON.stringify({
              data: { myFeedbackPrivacyPreferences: defaults },
            }),
          ),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("switch", {
        name: "Show my skill ratings publicly",
      }),
    );
    await waitFor(() =>
      screen
        .getAllByRole("switch")
        .forEach((control) => expect(control).toBeDisabled()),
    );
    done(
      new Response(
        JSON.stringify({
          data: {
            updateFeedbackPrivacyPreferences: {
              ...defaults,
              showPublicSkillRatings: true,
            },
          },
        }),
      ),
    );
    await screen.findByText("Privacy settings saved.");
  });
});

it.each(privacyItems)(
  "saves $key independently without changing the other switches",
  async (item) => {
    let saved = { ...defaults };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) => {
        const request = JSON.parse(String(init?.body));
        if (request.query.includes("myCoachingPrivacyStatus"))
          return new Response(
            JSON.stringify({
              data: {
                myCoachingPrivacyStatus: {
                  code: "DISABLED",
                  message: "AI privacy status",
                  canReapplySavedChoices: false,
                },
              },
            }),
          );
        if (request.query.includes("mutation")) {
          saved = { ...saved, [item.key]: request.variables.input[item.key] };
          return new Response(
            JSON.stringify({
              data: { updateFeedbackPrivacyPreferences: saved },
            }),
          );
        }
        return new Response(
          JSON.stringify({ data: { myFeedbackPrivacyPreferences: saved } }),
        );
      });
    mount();
    fireEvent.click(await screen.findByRole("switch", { name: item.label }));
    await screen.findByText("Privacy settings saved.");
    const mutation = fetcher.mock.calls
      .map(([, init]) => JSON.parse(String(init?.body)))
      .find((call) => call.query.includes("mutation"));
    expect(Object.keys(mutation.variables.input).sort()).toEqual(
      [item.key, "requestId"].sort(),
    );
    for (const option of privacyItems)
      expect(screen.getByRole("switch", { name: option.label })).toHaveProperty(
        "checked",
        option.key === item.key,
      );
  },
);
it("shows saved-on but unapplied AI consent and repairs only after an explicit Apply saved choices click", async () => {
  const saved = {
    ...defaults,
    showApprovedFeedback: true,
    allowAiAnalysisOfReceivedFeedback: true,
    allowAiAnalysisOfWrittenFeedback: true,
  };
  let applied = false;
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      if (request.query.includes("myCoachingPrivacyStatus"))
        return new Response(
          JSON.stringify({
            data: {
              myCoachingPrivacyStatus: {
                code: applied ? "READY" : "SYNC_REQUIRED",
                message: applied
                  ? "Privacy checks complete"
                  : "Saved choice has not been applied",
                canReapplySavedChoices: !applied,
              },
            },
          }),
        );
      if (request.query.includes("mutation")) {
        applied = true;
        return new Response(
          JSON.stringify({ data: { updateFeedbackPrivacyPreferences: saved } }),
        );
      }
      return new Response(
        JSON.stringify({ data: { myFeedbackPrivacyPreferences: saved } }),
      );
    });
  mount();
  const button = await screen.findByRole("button", {
    name: "Apply saved choices",
  });
  expect(
    screen.getByRole("switch", {
      name: "Allow AI to analyze feedback about me",
    }),
  ).toBeChecked();
  expect(
    fetcher.mock.calls
      .map(([, init]) => JSON.parse(String(init?.body)))
      .filter((call) => call.query.includes("mutation")),
  ).toHaveLength(0);
  fireEvent.click(button);
  await screen.findByText("Privacy checks complete");
  const mutation = fetcher.mock.calls
    .map(([, init]) => JSON.parse(String(init?.body)))
    .find((call) => call.query.includes("mutation"));
  expect(mutation.variables.input).toEqual({
    showApprovedFeedback: true,
    showPublicSkillRatings: false,
    allowAiAnalysisOfReceivedFeedback: true,
    allowAiAnalysisOfWrittenFeedback: true,
    requestId: expect.any(String),
  });
  expect(
    screen.queryByRole("button", { name: "Apply saved choices" }),
  ).not.toBeInTheDocument();
});
