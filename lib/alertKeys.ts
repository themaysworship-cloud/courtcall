import { clubWallClock } from "./lineup";
/**
 * Keys for public.claim_alert: the server claims a key before sending, and a key can only be claimed once,
 * so repeat requests (tapping again, resending, two requests at once) never alert anyone twice.
 */
export const chatAlertKey = (messageId: number) => `chat:${messageId}`;

/** One drop alert per Out. updated_at is stamped by the server each time someone switches In/Out. */
export const dropAlertKey = (groupId: string, date: string, userId: string, outAt: string) =>
  `drop:${groupId}:${date}:${userId}:${outAt}`;

/** One alert per row in public.day_changes (each real combine or split). */
export const dayChangeAlertKey = (changeId: number) => `day-change:${changeId}`;

/**
 * One "waiting for approval" alert per person, per club, per Denver day. Joining, leaving and joining
 * again the same day doesn't alert the admins a second time.
 */
export const waitingAlertKey = (groupId: string, userId: string, now: Date) =>
  `waiting:${groupId}:${userId}:${clubWallClock(now).slice(0, 10)}`;
