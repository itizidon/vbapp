// Browser-only component harness; not a Next.js route or authentication bypass.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { GuestNameAutocomplete } from "../../src/components/guest-name-autocomplete";
import {
  reviewerGuestScope,
  rememberGuestNames,
} from "../../src/lib/guest-names";
import "../../src/app/globals.css";
function Field({ account }: { account: string | null }) {
  const [name, setName] = useState("");
  const scope = reviewerGuestScope(account);
  return (
    <>
      <GuestNameAutocomplete
        label="Guest name"
        scope={scope}
        reviewer
        value={name}
        onValueChange={setName}
      />
      <button
        type="button"
        onClick={() => rememberGuestNames(scope, [name], true)}
      >
        Simulate successful action
      </button>
    </>
  );
}
function Harness() {
  const [account, setAccount] = useState<string | null>(null);
  return (
    <main style={{ maxWidth: 600, margin: "0 auto", padding: 16 }}>
      <h1>Remembered guest names</h1>
      <nav>
        <button onClick={() => setAccount("user_one")}>Account one</button>
        <button onClick={() => setAccount("user_two")}>Account two</button>
        <button onClick={() => setAccount(null)}>Anonymous guest</button>
      </nav>
      <Field key={account ?? "anonymous"} account={account} />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Harness />);
