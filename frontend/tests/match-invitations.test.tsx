import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { NotificationBell } from "../src/components/notification-bell";
import { MatchInvitationsPanel } from "../src/components/match-invitations-panel";
import { MatchInvitationCard } from "../src/components/match-invitation-card";
import { gql } from "../src/lib/api";
import type { MatchInvitation } from "../src/lib/match-invitations";
vi.mock("@/lib/hooks", () => ({
  useUser: () => ({
    data: { me: { id: "user_invitee", username: "Invitee" } },
  }),
}));
const item: MatchInvitation = {
  id: "invitation",
  type: "MATCH_INVITATION",
  matchId: "match",
  inviterId: "user_creator",
  inviteeId: "user_invitee",
  inviterUsername: "Creator",
  status: "PENDING",
  createdAt: "2026-12-01T12:00:00Z",
  respondedAt: null,
  canceledAt: null,
  readAt: null,
  teamNumber: 2,
  match: {
    id: "match",
    playedAt: "2026-12-01T11:00:00Z",
    description: "Beach session",
    sportName: "Beach Volleyball",
    teams: [
      { teamNumber: 1, score: 21 },
      { teamNumber: 2, score: 17 },
    ],
  },
};
function setup(initial = item) {
  let row = { ...initial };
  let accepts = 0;
  const fetch = vi.fn(async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    let data: object;
    if (query.includes("acceptMatchInvitation")) {
      accepts++;
      row = { ...row, status: "ACCEPTED" };
      data = { acceptMatchInvitation: row };
    } else if (query.includes("declineMatchInvitation")) {
      row = { ...row, status: "DECLINED" };
      data = { declineMatchInvitation: row };
    } else if (query.includes("markMatchInvitationRead")) {
      row = { ...row, readAt: "2026-12-05T12:00:00Z" };
      data = { markMatchInvitationRead: row };
    } else if (query.includes("myMatchInvitations"))
      data = {
        myMatchInvitations: {
          items: row.status === variables.status ? [row] : [],
          totalCount: row.status === variables.status ? 1 : 0,
          nextCursor: null,
        },
      };
    else if (query.includes("myPendingMatchInvitationCount"))
      data = {
        myPendingMatchInvitationCount: row.status === "PENDING" ? 1 : 0,
      };
    else if (query.includes("myMatchInvitationNotifications"))
      data = { myMatchInvitationNotifications: [row] };
    else if (query.includes("myPendingApprovalCount"))
      data = { myPendingApprovalCount: 2 };
    else if (query.includes("myRecentPendingApprovals"))
      data = { myRecentPendingApprovals: [] };
    else if (query.includes("userMatches"))
      data = {
        userMatches: row.status === "ACCEPTED" ? [{ id: "match" }] : [],
      };
    else throw Error("Unexpected test query");
    return { ok: true, status: 200, json: async () => ({ data }) };
  });
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return { client, fetch, accepts: () => accepts };
}
function History() {
  const q = useQuery({
    queryKey: ["matches"],
    queryFn: () => gql<{ userMatches: { id: string }[] }>("{userMatches{id}}"),
  });
  return (
    <p data-testid="history">Matches: {q.data?.userMatches.length ?? 0}</p>
  );
}
afterEach(() => vi.unstubAllGlobals());
it("uses the existing bell, keeps read invitations actionable, and refreshes match history after one accept", async () => {
  const s = setup();
  render(
    <QueryClientProvider client={s.client}>
      <NotificationBell />
      <History />
    </QueryClientProvider>,
  );
  const bell = await screen.findByRole("button", {
    name: "Notifications, 3 pending actions",
  });
  fireEvent.click(bell);
  expect(
    await screen.findByText("Creator added you to a volleyball match."),
  ).toBeInTheDocument();
  expect(screen.getByTestId("history")).toHaveTextContent("Matches: 0");
  fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Mark read" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
  expect(bell).toHaveAttribute(
    "aria-label",
    "Notifications, 3 pending actions",
  );
  const accept = screen.getByRole("button", { name: "Accept" });
  fireEvent.click(accept);
  fireEvent.click(accept);
  await screen.findByText("Invitation accepted.");
  await waitFor(() =>
    expect(screen.getByTestId("history")).toHaveTextContent("Matches: 1"),
  );
  expect(s.accepts()).toBe(1);
  expect(
    screen.queryByRole("button", { name: "Accept" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View Match" })).toHaveAttribute(
    "href",
    "/matches/match",
  );
  await waitFor(() =>
    expect(bell).toHaveAttribute(
      "aria-label",
      "Notifications, 2 pending actions",
    ),
  );
});
it("declines without adding to history and removes response buttons", async () => {
  const s = setup();
  render(
    <QueryClientProvider client={s.client}>
      <NotificationBell />
      <History />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Notifications, 3 pending actions",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
  await screen.findByText("Invitation declined.");
  expect(screen.getByTestId("history")).toHaveTextContent("Matches: 0");
  expect(
    screen.queryByRole("button", { name: "Accept" }),
  ).not.toBeInTheDocument();
});
it("shows canceled state with no accept or decline controls", () => {
  const s = setup();
  render(
    <QueryClientProvider client={s.client}>
      <MatchInvitationCard item={{ ...item, status: "CANCELED" }} />
    </QueryClientProvider>,
  );
  expect(screen.getByText("Match Invitation · Canceled")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Accept" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Decline" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View Match" })).toHaveAttribute(
    "href",
    "/matches/match?invitation=invitation",
  );
});

it("keeps match invitation history in the existing approvals page section", async () => {
  const s = setup();
  render(
    <QueryClientProvider client={s.client}>
      <MatchInvitationsPanel />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByText("Creator added you to a volleyball match."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  await screen.findByText("No pending match invitations.");
  fireEvent.change(
    screen.getByRole("combobox", { name: "Invitation status" }),
    { target: { value: "ACCEPTED" } },
  );
  expect(
    await screen.findByText("Match Invitation · Accepted"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Accept" }),
  ).not.toBeInTheDocument();
});
