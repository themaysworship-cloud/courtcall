import { describe, expect, it } from "vitest";
import { RESET_PATH, newPasswordProblem, opensWithoutSignIn, resetRedirectUrl } from "@/lib/auth";

describe("password reset", () => {
  it("the email link comes back to the reset page on this site", () => {
    expect(resetRedirectUrl("https://courtcallpb.vercel.app")).toBe("https://courtcallpb.vercel.app/reset-password");
    expect(resetRedirectUrl("https://courtcallpb.vercel.app/")).toBe("https://courtcallpb.vercel.app/reset-password");
    expect(RESET_PATH).toBe("/reset-password");
  });
  it("the login and reset pages open without being signed in, and skip the install screen", () => {
    expect(opensWithoutSignIn("/login")).toBe(true);
    expect(opensWithoutSignIn("/reset-password")).toBe(true);
    expect(opensWithoutSignIn("/week")).toBe(false);
    expect(opensWithoutSignIn("/reset-password-x")).toBe(false);
  });
  it("checks the new password", () => {
    expect(newPasswordProblem("abc", "abc")).toMatch(/at least 6/);
    expect(newPasswordProblem("abcdef", "abcdeg")).toMatch(/don't match/);
    expect(newPasswordProblem("abcdef", "abcdef")).toBeNull();
  });
});
