/** Where the "reset your password" email link lands. Add this to Supabase > Authentication > URL Configuration > Redirect URLs. */
export const RESET_PATH = "/reset-password";

export function resetRedirectUrl(origin: string): string {
  return origin.replace(/\/+$/, "") + RESET_PATH;
}

/** Pages that work without signing in (and aren't sent to the install screen). */
export function opensWithoutSignIn(pathname: string): boolean {
  return pathname === "/login" || pathname === RESET_PATH;
}

/** A plain reason the new password won't work, or null if it's fine. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < 6) return "Use at least 6 characters.";
  if (password !== confirm) return "Passwords don't match. Please type them again.";
  return null;
}
