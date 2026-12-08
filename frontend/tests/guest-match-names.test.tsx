import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  within,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CreateMatchDialog } from "../src/components/create-match-dialog";
import { EditMatchDialog } from "../src/components/edit-match-dialog";
import {
  GuestNameAccountContext,
  accountGuestScope,
  readGuestNames,
  rememberGuestNames,
} from "../src/lib/guest-names";
import type { Match } from "../src/lib/types";
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../src/lib/hooks", () => ({
  useUser: () => ({ data: { me: { id: "user_owner", username: "Owner" } } }),
  useCatalog: () => ({
    data: { sports: [{ id: "beach", slug: "beach-volleyball" }] },
  }),
}));
const scope = accountGuestScope("user_owner")!;
beforeEach(() => {
  localStorage.clear();
  push.mockReset();
});
afterEach(() => vi.unstubAllGlobals());
function setup(edit = false, fail = false) {
  const fetcher = vi.fn(async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const participants =
      variables.input.teams?.flatMap((team: { guestNames: string[] }) =>
        team.guestNames.map((guestName) => ({ guestName, userId: null })),
      ) ?? [];
    return {
      ok: true,
      status: 200,
      json: async () =>
        fail
          ? { errors: [{ message: "Cannot save match" }] }
          : {
              data: query.includes("CreateMatch")
                ? { createMatch: { id: "saved", participants } }
                : { addGuestMatchParticipant: { id: "guest" } },
            },
    };
  });
  vi.stubGlobal("fetch", fetcher);
  const match = {
    id: "match",
    createdById: "user_owner",
    playedAt: "2026-11-01T12:00:00Z",
    status: "COMPLETED",
    teams: [{ id: "team", matchId: "match", teamNumber: 1, score: 21 }],
    participants: [],
  } as unknown as Match;
  render(
    <GuestNameAccountContext.Provider value="user_owner">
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
        {edit ? <EditMatchDialog match={match} /> : <CreateMatchDialog />}
      </QueryClientProvider>
    </GuestNameAccountContext.Provider>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: edit ? "Edit match" : "Create match" }),
  );
  return fetcher;
}
it("remembers only persisted guests after match creation and retains the existing request and redirect", async () => {
  const fetcher = setup();
  const input = screen.getAllByRole("combobox", { name: "Guest name" })[0];
  fireEvent.change(input, { target: { value: " Michael Chen " } });
  fireEvent.click(screen.getAllByRole("button", { name: "Add guest" })[0]);
  expect(readGuestNames(scope)).toEqual([]);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Create match",
    }),
  );
  await waitFor(() => expect(push).toHaveBeenCalledWith("/matches/saved"));
  expect(readGuestNames(scope)).toEqual(["Michael Chen"]);
  const request = JSON.parse(fetcher.mock.calls[0][1].body).variables.input;
  expect(request.status).toBe("COMPLETED");
  expect(request.teams[0].guestNames).toEqual(["Michael Chen"]);
});
it("does not save guests on failed match creation", async () => {
  setup(false, true);
  fireEvent.change(screen.getAllByRole("combobox", { name: "Guest name" })[0], {
    target: { value: "Unsaved guest" },
  });
  fireEvent.click(screen.getAllByRole("button", { name: "Add guest" })[0]);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Create match",
    }),
  );
  await screen.findByRole("alert");
  expect(readGuestNames(scope)).toEqual([]);
  expect(push).not.toHaveBeenCalled();
});
it("reuses a saved name during match creation without Enter adding an extra guest", () => {
  rememberGuestNames(scope, ["Michael Chen"]);
  setup();
  const input = screen.getAllByRole("combobox", { name: "Guest name" })[0];
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "Mi" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue("Michael Chen");
  expect(
    within(screen.getByRole("list", { name: "Team 1 players" })).queryByText(
      "Michael Chen",
    ),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(
    within(screen.getByRole("list", { name: "Team 1 players" })).getByText(
      "Michael Chen",
    ),
  ).toBeVisible();
});
it.each([false, true])(
  "remembers a guest added while editing only when saving succeeds (failure=%s)",
  async (fail) => {
    const fetcher = setup(true, fail);
    const form = screen.getByRole("form", { name: "Add a guest player" });
    fireEvent.change(
      within(form).getByRole("combobox", { name: "Guest name" }),
      { target: { value: " Sarah " } },
    );
    expect(readGuestNames(scope)).toEqual([]);
    fireEvent.click(within(form).getByRole("button", { name: "Add guest" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    if (fail) await screen.findByText("Cannot save match");
    else await waitFor(() => expect(readGuestNames(scope)).toEqual(["Sarah"]));
    expect(readGuestNames(scope)).toEqual(fail ? [] : ["Sarah"]);
  },
);
