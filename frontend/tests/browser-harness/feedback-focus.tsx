// Browser-only harness for the real shared form; never exposed as a Next route.
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { FeedbackSubmissionForm } from "../../src/components/feedback-form";
import { GuestNameAccountContext } from "../../src/lib/guest-names";
import "../../src/app/globals.css";

const guest = new URLSearchParams(location.search).get("session") === "guest";
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <GuestNameAccountContext value={guest ? null : "user_browser_fixture"}>
        <FeedbackSubmissionForm
          recipientId="recipient"
          sportId="beach"
          token="focus-fixture"
          guestOnly={guest}
        />
      </GuestNameAccountContext>
    </ThemeProvider>
  </QueryClientProvider>,
);
