"use client";
import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import {Activity,LogOut} from "lucide-react";
import { useUser } from "@/lib/hooks";
import { notifyAuthChanged } from "@/lib/auth-session";
import { ApiError } from "@/lib/api";
import { FeedbackPrivacyNotice } from "./feedback-privacy-notice";
import { NotificationBell } from "./notification-bell";
import {ThemeToggle} from "./theme-toggle";
export {ThemeToggle} from "./theme-toggle";
import {DesktopNavigation,BottomNavigation,ProfileMenu,HeaderSearch} from "./workspace-navigation";
export {DesktopNavigation,BottomNavigation} from "./workspace-navigation";
import { Button } from "./ui/button";
import { ErrorState, LoadingSkeleton } from "./common";
export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      aria-label="BVBTips home"
      className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg text-lg font-bold tracking-tight transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-white">
        <Activity size={23} />
      </span>
      bvbtips<span className="-ml-2 text-primary">.</span>
    </Link>
  );
}
export function AccountMenu() {
  const {signOut}=useClerk();
  const router = useRouter();
  const client = useQueryClient();
  const { setTheme } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true);
    try {
      await signOut();
      client.clear();
      notifyAuthChanged();
      router.replace("/login");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="panel space-y-5">
      <h2>Settings</h2>
      <Link
        href="/training"
        className="block rounded-xl border border-border p-4 text-primary"
      >
        Skills, drills and video practice →
      </Link>
      <div>
        <p className="mb-3 text-sm">Appearance</p>
        <div className="flex flex-wrap gap-2">
          {["light", "dark", "system"].map((theme) => (
            <Button
              key={theme}
              variant="outline"
              onClick={() => setTheme(theme)}
            >
              {theme[0].toUpperCase() + theme.slice(1)}
            </Button>
          ))}
        </div>
      </div>
      <Button variant="outline" onClick={logout} disabled={busy}>
        <LogOut size={17} />
        {busy ? "Signing out…" : "Sign out"}
      </Button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
export function AppShell({ children }: { children: React.ReactNode }) {
  const user = useUser();
  const router = useRouter();
  const path = usePathname();
  const unauthenticated =
    user.error instanceof ApiError && user.error.status === 401;
  const needsOnboarding = !!user.data?.me && user.data.me.onboardingComplete===false;
  useEffect(() => {
    if (needsOnboarding) router.replace("/onboarding");
    else if (unauthenticated)
      router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [unauthenticated, needsOnboarding, path, router]);
  return (
    <>
      <a href="#main-content" className="skip">
        Skip to content
      </a>
      <header className="workspace-header">
        <div className="workspace-header-inner">
          <Brand />
          <DesktopNavigation />
          <div className="workspace-header-actions">
            <HeaderSearch enabled={!!user.data} />
            <NotificationBell />
            <div className="workspace-desktop-theme"><ThemeToggle /></div>
            <ProfileMenu />
          </div>
        </div>
      </header>
      <main
        id="main-content"
        className="workspace-main mx-auto max-w-6xl px-4 pt-7 sm:px-6 sm:pt-10"
      >
        {user.isPending || unauthenticated || needsOnboarding ? (
          <LoadingSkeleton />
        ) : user.error ? (
          <ErrorState error={user.error} retry={() => user.refetch()} />
        ) : (
          children
        )}
      </main>
      {user.data?.me.onboardingComplete===true && !user.error && <FeedbackPrivacyNotice key={user.data.me.id} userId={user.data.me.id}/>}
      <BottomNavigation />
    </>
  );
}
