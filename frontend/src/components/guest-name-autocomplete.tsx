"use client";
import { useEffect, useId, useState, type ComponentProps } from "react";
import {
  GUEST_NAMES_CHANGED,
  readGuestNames,
  readLastGuestReviewer,
  removeGuestName,
  clearGuestNames,
  normalizeGuestNames,
} from "@/lib/guest-names";

type Props = Omit<ComponentProps<"input">, "value" | "onChange"> & {
  label: React.ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  scope: string | null;
  reviewer?: boolean;
};
export function GuestNameAutocomplete({
  label,
  value,
  onValueChange,
  scope,
  reviewer = false,
  onKeyDown,
  id: suppliedId,
  ...input
}: Props) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const listId = `${id}-suggestions`;
  const [stored, setStored] = useState<{
    scope: string | null;
    names: string[];
    last: string | null;
  }>({ scope: null, names: [], last: null });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  function refresh() {
    setStored({
      scope,
      names: readGuestNames(scope),
      last: reviewer ? readLastGuestReviewer(scope) : null,
    });
  }
  useEffect(() => {
    const refresh = () =>
      setStored({
        scope,
        names: readGuestNames(scope),
        last: reviewer ? readLastGuestReviewer(scope) : null,
      });
    refresh();
    setOpen(false);
    setActive(-1);
    window.addEventListener("storage", refresh);
    window.addEventListener(GUEST_NAMES_CHANGED, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(GUEST_NAMES_CHANGED, refresh);
    };
  }, [scope, reviewer]);
  const names =
    stored.scope === scope
      ? reviewer &&
        stored.last &&
        !stored.names.some(
          (name) => name.toLowerCase() === stored.last!.toLowerCase(),
        )
        ? normalizeGuestNames([stored.last, ...stored.names])
        : stored.names
      : [];
  const matches = names.filter((name) =>
    name.toLowerCase().includes(value.trim().toLowerCase()),
  );
  const expanded = open && !input.disabled && names.length > 0;
  useEffect(() => {
    if (expanded && active >= 0)
      document
        .getElementById(`${listId}-${active}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [active, expanded, listId]);
  function choose(name: string) {
    onValueChange(name);
    setOpen(false);
    setActive(-1);
  }
  return (
    <div
      className="relative min-w-0 flex-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          {...input}
          id={id}
          value={value}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-describedby={
            [input["aria-describedby"], scope ? `${id}-hint` : undefined]
              .filter(Boolean)
              .join(" ") || undefined
          }
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={
            expanded && active >= 0 && active < matches.length
              ? `${listId}-${active}`
              : undefined
          }
          onFocus={() => {
            refresh();
            setOpen(true);
            setActive(-1);
          }}
          onChange={(event) => {
            onValueChange(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={(event) => {
            if (
              (event.key === "ArrowDown" || event.key === "ArrowUp") &&
              matches.length
            ) {
              event.preventDefault();
              setOpen(true);
              setActive((index) =>
                event.key === "ArrowDown"
                  ? (index + 1) % matches.length
                  : (index <= 0 ? matches.length : index) - 1,
              );
            } else if (
              event.key === "Enter" &&
              expanded &&
              active >= 0 &&
              matches[active]
            ) {
              event.preventDefault();
              choose(matches[active]);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setActive(-1);
            } else onKeyDown?.(event);
          }}
        />
      </div>
      {scope && (
        <p id={`${id}-hint`} className="subtle mt-1 text-xs">
          Names are remembered on this browser after a successful submission.
          Suggestions are unverified.
        </p>
      )}
      {value && (
        <button
          type="button"
          disabled={input.disabled}
          className="min-h-11 px-1 text-xs underline"
          onClick={() => {
            onValueChange("");
            setActive(-1);
          }}
        >
          Clear name
        </button>
      )}
      {expanded && (
        <div className="absolute left-0 right-0 top-full z-50 max-h-80 overflow-y-auto rounded-xl border border-border bg-card p-2 text-sm shadow-xl">
          <p className="subtle px-2 py-1 text-xs">
            Suggestions saved only in this browser. Names are unverified.
          </p>
          <ul id={listId} role="listbox" aria-label="Remembered guest names">
            {matches.map((name, index) => (
              <li
                key={name}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={active === index}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(name)}
                className={`min-h-11 cursor-pointer break-words rounded-lg px-3 py-3 hover:bg-muted ${active === index ? "bg-muted" : ""}`}
              >
                {name}
                {reviewer &&
                  stored.last?.toLowerCase() === name.toLowerCase() && (
                    <span className="subtle ml-2 text-xs">
                      Last reviewer · reuse name
                    </span>
                  )}
              </li>
            ))}
          </ul>
          {!matches.length && (
            <p className="subtle p-2">
              No matching saved names. You can enter a new name.
            </p>
          )}
          <details>
            <summary className="min-h-11 cursor-pointer p-2">
              Manage local suggestions
            </summary>
            <p className="subtle px-2 text-xs">
              Removing a suggestion does not change matches or feedback.
            </p>
            {names.map((name) => (
              <button
                type="button"
                key={name}
                className="min-h-11 w-full break-words rounded-lg px-2 text-left hover:bg-muted"
                onClick={() => {
                  removeGuestName(scope, name);
                  setActive(-1);
                }}
              >
                Remove saved name: {name}
              </button>
            ))}
            <button
              type="button"
              className="min-h-11 w-full rounded-lg px-2 text-left font-semibold hover:bg-muted"
              onClick={() => clearGuestNames(scope)}
            >
              Clear all saved names
            </button>
          </details>
        </div>
      )}
    </div>
  );
}
