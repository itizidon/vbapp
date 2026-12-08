import { useState } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GuestNameAutocomplete } from "../src/components/guest-name-autocomplete";
import {
  accountGuestScope,
  reviewerGuestScope,
  rememberGuestNames,
  readGuestNames,
  readLastGuestReviewer,
  removeGuestName,
  clearGuestNames,
  RECENT_GUEST_NAMES,
  LAST_GUEST_REVIEWER,
} from "../src/lib/guest-names";
const scope = accountGuestScope("user_one")!;
beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function Field({
  selectedScope = scope,
  reviewer = false,
}: {
  selectedScope?: string | null;
  reviewer?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <GuestNameAutocomplete
      label="Guest name"
      value={value}
      onValueChange={setValue}
      scope={selectedScope}
      reviewer={reviewer}
      maxLength={100}
    />
  );
}
it("trims, rejects empty/invalid names, deduplicates case insensitively and moves recent spelling first", () => {
  rememberGuestNames(scope, [" Michael Chen ", "Sarah", "", "  "]);
  rememberGuestNames(scope, ["mICHAEL CHEN"]);
  expect(readGuestNames(scope)).toEqual(["mICHAEL CHEN", "Sarah"]);
  rememberGuestNames(
    scope,
    Array.from({ length: 25 }, (_, i) => `Player ${i}`),
  );
  expect(readGuestNames(scope)).toHaveLength(20);
  expect(readGuestNames(scope)[0]).toBe("Player 0");
});
it("isolates accounts and anonymous reviewer preferences and disables unresolved identities", () => {
  const other = accountGuestScope("user_two")!;
  const guest = reviewerGuestScope(null)!;
  rememberGuestNames(scope, ["Michael"]);
  rememberGuestNames(other, ["Sarah"]);
  rememberGuestNames(guest, ["Guest reviewer"], true);
  rememberGuestNames(accountGuestScope(undefined), ["Must not save"]);
  expect(readGuestNames(scope)).toEqual(["Michael"]);
  expect(readGuestNames(other)).toEqual(["Sarah"]);
  expect(readGuestNames(guest)).toEqual(["Guest reviewer"]);
  expect(readLastGuestReviewer(guest)).toBe("Guest reviewer");
  expect(localStorage.getItem(LAST_GUEST_REVIEWER)).toBe("Guest reviewer");
  expect(reviewerGuestScope(undefined)).toBeNull();
});
it("removes individual names and clears both recent and last reviewer keys", () => {
  const guest = reviewerGuestScope(null)!;
  rememberGuestNames(guest, ["Michael", "Sarah"], true);
  removeGuestName(guest, "mICHAEL");
  expect(readGuestNames(guest)).toEqual(["Sarah"]);
  expect(readLastGuestReviewer(guest)).toBeNull();
  rememberGuestNames(guest, ["David"], true);
  clearGuestNames(guest);
  expect(readGuestNames(guest)).toEqual([]);
  expect(readLastGuestReviewer(guest)).toBeNull();
});
it("survives malformed storage and blocked reads/writes", () => {
  localStorage.setItem(RECENT_GUEST_NAMES, "invalid json");
  expect(readGuestNames("guest-reviewer")).toEqual([]);
  localStorage.setItem(
    RECENT_GUEST_NAMES,
    JSON.stringify([null, 2, "Name", " name "]),
  );
  expect(readGuestNames("guest-reviewer")).toEqual(["Name"]);
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(() => rememberGuestNames(scope, ["Michael"], true)).not.toThrow();
  expect(readGuestNames(scope)).toEqual([]);
  expect(readLastGuestReviewer(scope)).toBeNull();
  render(<Field />);
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "New name" },
  });
  expect(screen.getByRole("combobox")).toHaveValue("New name");
});
it("supports SSR with no browser access and no disclosure of remembered names", () => {
  rememberGuestNames(scope, ["Michael"]);
  vi.stubGlobal("window", undefined);
  expect(readGuestNames(scope)).toEqual([]);
  expect(() => rememberGuestNames(scope, ["Sarah"])).not.toThrow();
  expect(renderToString(<Field />)).not.toContain("Michael");
});
it("shows recency on focus, substring matches, manual entry and mouse/touch selection without saving keystrokes", () => {
  rememberGuestNames(scope, ["Michael Chen", "Sarah"]);
  render(<Field />);
  const input = screen.getByRole("combobox", { name: "Guest name" });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  fireEvent.focus(input);
  expect(screen.getAllByRole("option").map((el) => el.textContent)).toEqual([
    "Michael Chen",
    "Sarah",
  ]);
  fireEvent.change(input, { target: { value: "CHEN" } });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  const suggestion = screen.getByRole("option", { name: "Michael Chen" });
  expect(suggestion).toHaveClass("min-h-11");
  fireEvent.pointerDown(suggestion, { pointerType: "touch" });
  fireEvent.click(suggestion);
  expect(input).toHaveValue("Michael Chen");
  fireEvent.change(input, { target: { value: "Brand new name" } });
  expect(readGuestNames(scope)).toEqual(["Michael Chen", "Sarah"]);
  expect(input).toHaveValue("Brand new name");
});
it("supports arrow navigation, Enter selection, Escape and clearing the typed name", () => {
  rememberGuestNames(scope, ["Michael", "Sarah"]);
  render(<Field />);
  const input = screen.getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  const option = screen.getByRole("option", { name: "Michael" });
  expect(input).toHaveAttribute("aria-activedescendant", option.id);
  expect(option).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(input, { key: "ArrowUp" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue("Sarah");
  expect(input).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(screen.getByRole("button", { name: "Clear name" }));
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(input).toHaveValue("");
  expect(readGuestNames(scope)).toHaveLength(2);
});
it("manages suggestions in the dropdown without changing the selected name", () => {
  rememberGuestNames(scope, ["Michael", "Sarah"]);
  render(<Field />);
  const input = screen.getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.click(screen.getByText("Manage local suggestions"));
  fireEvent.click(
    screen.getByRole("button", { name: "Remove saved name: Michael" }),
  );
  expect(
    screen.queryByRole("option", { name: "Michael" }),
  ).not.toBeInTheDocument();
  expect(readGuestNames(scope)).toEqual(["Sarah"]);
  fireEvent.click(
    screen.getByRole("button", { name: "Clear all saved names" }),
  );
  expect(readGuestNames(scope)).toEqual([]);
  expect(input).toHaveValue("");
});
it("offers the last reviewer only after focus and never silently fills it", () => {
  const guest = reviewerGuestScope(null)!;
  rememberGuestNames(guest, ["Michael"], true);
  render(<Field selectedScope={guest} reviewer />);
  const input = screen.getByRole("combobox");
  expect(input).toHaveValue("");
  expect(screen.queryByText(/Last reviewer/)).not.toBeInTheDocument();
  fireEvent.focus(input);
  fireEvent.click(screen.getByRole("option", { name: /Michael/ }));
  expect(input).toHaveValue("Michael");
});
it("drops the previous scope's suggestions immediately on an account change", () => {
  rememberGuestNames(scope, ["Private name"]);
  const view = render(<Field />);
  fireEvent.focus(screen.getByRole("combobox"));
  expect(screen.getByRole("option", { name: "Private name" })).toBeVisible();
  view.rerender(<Field selectedScope={accountGuestScope("user_two")} />);
  fireEvent.focus(screen.getByRole("combobox"));
  expect(
    screen.queryByRole("option", { name: "Private name" }),
  ).not.toBeInTheDocument();
});

it("retains the latest spelling and recency when a reviewer name is reused for a participant", () => {
  rememberGuestNames(scope, ["Michael"], true);
  rememberGuestNames(scope, ["Sarah", "MICHAEL"]);
  render(<Field reviewer />);
  fireEvent.focus(screen.getByRole("combobox"));
  expect(
    screen
      .getAllByRole("option")
      .map((option) => option.textContent?.split("Last reviewer")[0]),
  ).toEqual(["Sarah", "MICHAEL"]);
});
