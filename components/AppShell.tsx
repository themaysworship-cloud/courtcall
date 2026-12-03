"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "./AuthProvider";
import { isConfigured } from "@/lib/supabase";
import { ChatIcon, CourtIcon, InfoIcon, MeIcon, PeopleIcon } from "./Icons";
import { JoinScreen } from "./Groups";
import { WaitingScreen } from "./Waiting";
import { opensWithoutSignIn } from "@/lib/auth";
import { ViewportWatcher } from "@/lib/viewport";

const TABS = [
  { href: "/week", label: "Courts", Icon: CourtIcon },
  { href: "/chat", label: "Chat", Icon: ChatIcon },
  { href: "/members", label: "Members", Icon: PeopleIcon },
  { href: "/about", label: "About", Icon: InfoIcon },
  { href: "/profile", label: "Me", Icon: MeIcon },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { ready, auth, groups, groupsLoaded, waitingGroups, dmUnread } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isLogin = pathname === "/login";
  // The reset page works signed in or out: the email link signs you in just long enough to pick a new password.
  const isOpenPage = opensWithoutSignIn(pathname);

  useEffect(() => {
    if (!ready || !isConfigured) return;
    if (!auth && !isOpenPage) router.replace("/login");
    if (auth && (isLogin || pathname === "/" || pathname.startsWith("/join"))) router.replace("/week");
    // The old RYVL tab is now part of Courts.
    if (auth && pathname.startsWith("/ryvl")) router.replace("/week");
  }, [ready, auth, isLogin, isOpenPage, pathname, router]);

  if (!isConfigured) {
    return (
      <main className="page center">
        <div className="card">
          <h1>Almost there</h1>
          <p>
            Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to
            your environment (see the README), then reload.
          </p>
        </div>
      </main>
    );
  }

  if (!ready || (!auth && !isOpenPage))
    return (
      <div className="page center splash">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" width={72} height={72} />
      </div>
    );
  if (isOpenPage) return <>{children}</>;
  if (groupsLoaded && groups.length === 0) return waitingGroups.length > 0 ? <WaitingScreen /> : <JoinScreen />;
  // A 1 on 1 conversation opens full screen, without the tab bar.
  const fullScreen = pathname.startsWith("/chat/dm");

  return (
    <div className={fullScreen ? "shell full-screen" : "shell"}>
      <ViewportWatcher />
      <div className="content">{children}</div>
      <nav className="tabbar" hidden={fullScreen}>
        {TABS.map((t) => {
          const active = pathname.startsWith(t.href.split("/").slice(0, 2).join("/"));
          return (
            <Link key={t.href} href={t.href} className={active ? "tab active" : "tab"}>
              <span className="tab-icon">
                <t.Icon size={24} />
                {t.href === "/chat" && dmUnread > 0 && (
                  <span className="tab-badge" aria-label={`${dmUnread} unread conversations`}>
                    {dmUnread > 9 ? "9+" : dmUnread}
                  </span>
                )}
              </span>
              <span>{t.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
