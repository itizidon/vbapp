import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfileMeasurementSettings } from "../src/components/profile-measurement-settings";
import {
  calculateAge,
  feetAndInchesToTotalInches,
} from "../src/lib/player-profile";
import type { User } from "../src/lib/types";
vi.mock("../src/lib/api", () => ({
  gql: vi.fn(),
  USER_FIELDS: "id birthDate heightInches age",
}));
import { gql } from "../src/lib/api";
const me: User = {
  id: "user_fixture",
  username: "Player",
  email: "fixture@example.test",
  isPublic: false,
  createdAt: "2026-01-01",
  birthDate: null,
  age: null,
  heightInches: 71,
};
function mount(user: User = me) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ProfileMeasurementSettings me={user} />
    </QueryClientProvider>,
  );
  return client;
}
beforeEach(() => vi.mocked(gql).mockReset());
afterEach(() => vi.useRealTimers());
it("prepopulates whole inches as feet/inches and prompts legacy users for their actual birthday", () => {
  mount();
  expect(screen.getByLabelText("Feet")).toHaveValue(5);
  expect(screen.getByLabelText("Inches")).toHaveValue(11);
  expect(screen.getByText("Update your birthday")).toBeInTheDocument();
  expect(screen.getByText(/Age unknown/)).toBeInTheDocument();
});
it("saves canonical values in a mutation without passing an owner ID", async () => {
  vi.mocked(gql).mockResolvedValue({
    updateMyVolleyballProfile: {
      ...me,
      birthDate: "1998-06-15",
      heightInches: 68,
    },
  });
  const client = mount();
  fireEvent.change(screen.getByLabelText("Date of birth"), {
    target: { value: "1998-06-15" },
  });
  fireEvent.change(screen.getByLabelText("Inches"), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: "Save player details" }));
  expect(await screen.findByText("Player details saved.")).toBeInTheDocument();
  expect(gql).toHaveBeenCalledWith(
    expect.stringContaining("updateMyVolleyballProfile"),
    { input: { birthDate: "1998-06-15", heightInches: 68 } },
  );
  expect(client.getQueryData(["me"])).toMatchObject({
    me: { birthDate: "1998-06-15", heightInches: 68 },
  });
});
it("rejects 12 inches with a clear message before calling the backend", async () => {
  mount({ ...me, birthDate: "1998-06-15" });
  fireEvent.change(screen.getByLabelText("Inches"), {
    target: { value: "12" },
  });
  fireEvent.submit(
    screen
      .getByRole("button", { name: "Save player details" })
      .closest("form")!,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("0 to 11");
  expect(gql).not.toHaveBeenCalled();
});
it("recalculates the displayed age at UTC midnight without a profile write", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-06-14T23:59:59.900Z"));
  mount({ ...me, birthDate: "1998-06-15" });
  expect(screen.getByText(/Age 28 ·/)).toBeInTheDocument();
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  expect(screen.getByText(/Age 29 ·/)).toBeInTheDocument();
  expect(gql).not.toHaveBeenCalled();
});
it("uses the same calendar and unit rules as the backend", () => {
  expect(calculateAge("2000-02-29", "2027-02-28")).toBe(26);
  expect(calculateAge("2000-02-29", "2027-03-01")).toBe(27);
  expect(feetAndInchesToTotalInches(5, 8)).toBe(68);
});
