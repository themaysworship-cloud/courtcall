import { supabase } from "./supabase";

let publicKeyPromise: Promise<string | null> | null = null;
function getPublicKey() {
  publicKeyPromise ??= fetch("/api/push-key")
    .then((r) => r.json())
    .then((d) => (d.publicKey as string) || null)
    .catch(() => null);
  return publicKeyPromise;
}

export type PushState = "unsupported" | "needs-install" | "off" | "on" | "blocked" | "not-configured";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

let lastState: PushState | null = null;
/** Last known state, so screens can render without waiting (avoids layout jumps). */
export function knownPushState() {
  return lastState;
}

export async function getPushState(): Promise<PushState> {
  lastState = await computePushState();
  return lastState;
}

async function computePushState(): Promise<PushState> {
  if (!(await getPublicKey())) return "not-configured";
  if (isIos() && !isInstalled()) return "needs-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

export async function enablePush(userId: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const key = await getPublicKey();
  if (!key) return "not-configured";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));
  const json = sub.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert({
    endpoint: sub.endpoint,
    user_id: userId,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
  });
  if (error) throw new Error(error.message);
  lastState = "on";
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
  lastState = "off";
  return "off";
}

/** Let the server check whether anyone moved onto (or off) a full court, and notify them. */
export async function reportCourtChange(
  groupId: string,
  date: string,
  dropped = false,
  event?: "combined" | "split",
) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  fetch("/api/court-update", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ groupId, date, dropped, event }),
  }).catch(() => {});
}

/** Ask the server to send alerts for a chat message I just sent. */
export async function reportChatMessage(id: number) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  fetch("/api/chat-notify", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id }),
  }).catch(() => {});
}

/** Signed-in POST to one of the app's alert routes. Alerts are best effort: failures are ignored. */
async function postAlert(path: string, body: unknown): Promise<Response | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }).catch(() => null);
}

/** I just used an invite code (or picked my squad): tell the club's admins someone is waiting. */
export function announceWaiting(groupId: string) {
  postAlert("/api/member-waiting", { groupId });
}

/** I just let someone in: tell them. */
export function announceApproved(groupId: string, userId: string) {
  postAlert("/api/member-approved", { groupId, userId });
}

/** Send the alert for a nudge the database just recorded. */
export function sendNudge(nudgeId: number) {
  postAlert("/api/nudge", { id: nudgeId });
}

/** Alert the other person about my new 1 on 1 message (at most one alert per conversation until they read it). */
export function reportDm(id: number) {
  postAlert("/api/dm-notify", { id });
}
