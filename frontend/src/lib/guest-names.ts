"use client";
import { createContext, useContext } from "react";

// Undefined means session identity has not been established: disable persistence.
export const GuestNameAccountContext = createContext<string | null | undefined>(
  undefined,
);
export const useGuestNameAccount = () => useContext(GuestNameAccountContext);
export const RECENT_GUEST_NAMES = "bvbtips:recentGuestNames:v1";
export const LAST_GUEST_REVIEWER = "bvbtips:lastGuestReviewerName:v1";
export const GUEST_NAMES_CHANGED = "bvbtips:guestNamesChanged";
export function accountGuestScope(accountId: string | null | undefined) {
  return accountId ? `account:${encodeURIComponent(accountId)}` : null;
}
export function reviewerGuestScope(accountId: string | null | undefined) {
  return accountId === null ? "guest-reviewer" : accountGuestScope(accountId);
}
function key(base: string, scope: string) {
  return scope === "guest-reviewer" ? base : `${base}:${scope}`;
}
export function normalizeGuestNames(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  return values
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => {
      const folded = value.toLowerCase();
      if (!value || value.length > 100 || seen.has(folded)) return false;
      seen.add(folded);
      return true;
    })
    .slice(0, 20);
}
export function readGuestNames(scope: string | null): string[] {
  if (!scope || typeof window === "undefined") return [];
  try {
    return normalizeGuestNames(
      JSON.parse(
        window.localStorage.getItem(key(RECENT_GUEST_NAMES, scope)) ?? "[]",
      ),
    );
  } catch {
    return [];
  }
}
export function readLastGuestReviewer(scope: string | null): string | null {
  if (!scope || typeof window === "undefined") return null;
  try {
    return (
      normalizeGuestNames([
        window.localStorage.getItem(key(LAST_GUEST_REVIEWER, scope)),
      ])[0] ?? null
    );
  } catch {
    return null;
  }
}
function change(scope: string | null, names: string[], last?: string | null) {
  if (!scope || typeof window === "undefined") return;
  try {
    const normalized = normalizeGuestNames(names);
    if (normalized.length)
      window.localStorage.setItem(
        key(RECENT_GUEST_NAMES, scope),
        JSON.stringify(normalized),
      );
    else window.localStorage.removeItem(key(RECENT_GUEST_NAMES, scope));
    if (last === null)
      window.localStorage.removeItem(key(LAST_GUEST_REVIEWER, scope));
    else if (last)
      window.localStorage.setItem(key(LAST_GUEST_REVIEWER, scope), last);
    window.dispatchEvent(new Event(GUEST_NAMES_CHANGED));
  } catch {
    /* Storage is optional; never interrupt a successful action. */
  }
}
export function rememberGuestNames(
  scope: string | null,
  names: string[],
  reviewer = false,
) {
  const recent = normalizeGuestNames(names);
  if (!recent.length) return;
  change(
    scope,
    [...recent, ...readGuestNames(scope)],
    reviewer ? recent[0] : undefined,
  );
}
export function removeGuestName(scope: string | null, name: string) {
  const folded = name.toLowerCase();
  const last = readLastGuestReviewer(scope);
  change(
    scope,
    readGuestNames(scope).filter((n) => n.toLowerCase() !== folded),
    last?.toLowerCase() === folded ? null : undefined,
  );
}
export function clearGuestNames(scope: string | null) {
  change(scope, [], null);
}
