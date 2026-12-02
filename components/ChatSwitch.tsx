"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";

/** The two sections at the top of the Chat tab. */
export function ChatSwitch({ active }: { active: "groups" | "messages" }) {
  const { dmUnread } = useAuth();
  return (
    <nav className="chat-switch" aria-label="Chat sections">
      <Link href="/chat" replace className={active === "groups" ? "on" : ""} aria-current={active === "groups" ? "page" : undefined}>
        Group chats
      </Link>
      <Link
        href="/chat/messages"
        replace
        className={active === "messages" ? "on" : ""}
        aria-current={active === "messages" ? "page" : undefined}
      >
        Messages
        {dmUnread > 0 && <span className="switch-badge">{dmUnread}</span>}
      </Link>
    </nav>
  );
}
