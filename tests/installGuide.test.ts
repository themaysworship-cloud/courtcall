import { describe, expect, it } from "vitest";
import {
  PIC_IDS,
  ALL_PLATFORMS,
  chromeIntentUrl,
  detectPlatform,
  fixesFor,
  gateMode,
  guideFor,
  inAppName,
  type Platform,
} from "@/lib/installGuide";

const UA = {
  ios18Safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  ios26Safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  ios27Safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1",
  ios15Safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1",
  ios17Chrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1",
  ios15Chrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/109.0.5414.112 Mobile/15E148 Safari/604.1",
  ios17Firefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15",
  ipadDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  instagramIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; en_US; en; scale=3.00; 1290x2796; 653041232)",
  facebookIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/471.0.0.35.105;FBBV/622392123;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]",
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S918U Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 Instagram 330.0.0.40.92 Android (34/14; 480dpi; 1080x2340; samsung; SM-S918U; dm3q; qcom; en_US; 596227476)",
  facebookAndroid:
    "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/438.0.0.33.118;]",
  messengerAndroid:
    "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/431.0.0.12.108;]",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0",
  androidWebView:
    "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36",
};

describe("detectPlatform", () => {
  it("picks the right Safari layout from Safari's own version, since iOS 26 freezes the OS number", () => {
    expect(detectPlatform(UA.ios18Safari, 5)).toBe("ios-safari");
    expect(detectPlatform(UA.ios15Safari, 5)).toBe("ios-safari");
    expect(detectPlatform(UA.ios26Safari, 5)).toBe("ios-safari-26");
    expect(detectPlatform(UA.ios27Safari, 5)).toBe("ios-safari-26");
  });
  it("handles Chrome and other browsers on iPhone, old and new", () => {
    expect(detectPlatform(UA.ios17Chrome, 5)).toBe("ios-chrome");
    expect(detectPlatform(UA.ios15Chrome, 5)).toBe("ios-old-other");
    expect(detectPlatform(UA.ios17Firefox, 5)).toBe("ios-other");
  });
  it("treats an iPad that claims to be a Mac as an iPad, and a real Mac as a computer", () => {
    expect(detectPlatform(UA.ipadDesktop, 5)).toBe("ios-safari");
    expect(detectPlatform(UA.mac, 0)).toBe("desktop");
  });
  it("splits in-app browsers by system so Android can get the Open in Chrome button", () => {
    expect(detectPlatform(UA.instagramIos, 5)).toBe("in-app-ios");
    expect(detectPlatform(UA.facebookIos, 5)).toBe("in-app-ios");
    expect(detectPlatform(UA.instagramAndroid, 5)).toBe("in-app-android");
    expect(detectPlatform(UA.facebookAndroid, 5)).toBe("in-app-android");
    expect(detectPlatform(UA.messengerAndroid, 5)).toBe("in-app-android");
  });
  it("handles Android browsers", () => {
    expect(detectPlatform(UA.androidChrome, 5)).toBe("android-chrome");
    expect(detectPlatform(UA.samsung, 5)).toBe("android-samsung");
    expect(detectPlatform(UA.androidFirefox, 5)).toBe("android-firefox");
    // A plain app web view that isn't a known app is not Chrome.
    expect(detectPlatform(UA.androidWebView, 5)).toBe("in-app-android");
  });
});

describe("inAppName", () => {
  it("names the app so the steps can say where the menu is", () => {
    expect(inAppName(UA.instagramIos)).toBe("Instagram");
    expect(inAppName(UA.instagramAndroid)).toBe("Instagram");
    expect(inAppName(UA.facebookAndroid)).toBe("Facebook");
    expect(inAppName(UA.facebookIos)).toBe("Facebook");
    expect(inAppName(UA.messengerAndroid)).toBe("Messenger");
    expect(inAppName(UA.androidChrome)).toBeNull();
  });
});

describe("chromeIntentUrl", () => {
  it("opens the same page, invite path and all, in Chrome, falling back to the page itself", () => {
    const href = "https://courtcallpb.vercel.app/join/ABC123?x=1";
    expect(chromeIntentUrl(href)).toBe(
      "intent://courtcallpb.vercel.app/join/ABC123?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" +
        encodeURIComponent(href) +
        ";end",
    );
  });
  it("drops any #fragment and keeps http for local testing", () => {
    expect(chromeIntentUrl("http://localhost:3000/week#top")).toBe(
      "intent://localhost:3000/week#Intent;scheme=http;package=com.android.chrome;S.browser_fallback_url=" +
        encodeURIComponent("http://localhost:3000/week") +
        ";end",
    );
  });
});

const PHONES = ALL_PLATFORMS.filter((p) => p !== "desktop");

describe("guideFor", () => {
  it("every phone path has at least 2 steps, each with words and a known picture", () => {
    for (const p of PHONES) {
      const g = guideFor(p);
      expect(g.title.length, p).toBeGreaterThan(3);
      expect(g.steps.length, p).toBeGreaterThanOrEqual(2);
      for (const s of g.steps) {
        expect(s.text.length, p).toBeGreaterThan(5);
        expect(PIC_IDS, `${p}: ${s.pic}`).toContain(s.pic);
      }
    }
  });
  it("iOS 26 Safari starts at the ••• button and keeps Open as Web App on", () => {
    const g = guideFor("ios-safari-26");
    expect(g.steps[0].pic).toBe("ios26-dots");
    expect(g.steps.map((s) => s.text).join(" ")).toMatch(/Open as Web App/);
  });
  it("older Safari starts at the Share button in the bottom bar", () => {
    expect(guideFor("ios-safari").steps[0].pic).toBe("ios-share-bottom");
  });
  it("Android in-app steps are the manual way into Chrome", () => {
    const g = guideFor("in-app-android");
    expect(g.steps.map((s) => s.text).join(" ")).toMatch(/Chrome/);
  });
  it("names the in-app app when it's known", () => {
    expect(guideFor("in-app-ios", "Instagram").steps[0].text).toMatch(/Instagram/);
  });
});

describe("fixesFor", () => {
  it("every phone path has a fix for each answer to Did it work?", () => {
    for (const p of PHONES) {
      const f = fixesFor(p);
      for (const k of ["browser", "no-button", "no-icon"] as const) {
        expect(f[k].title.length, `${p} ${k}`).toBeGreaterThan(3);
        expect(f[k].steps.length, `${p} ${k}`).toBeGreaterThanOrEqual(1);
      }
    }
  });
  it("iOS 26: opening in Safari means Open as Web App was off", () => {
    expect(fixesFor("ios-safari-26").browser.steps.join(" ")).toMatch(/Open as Web App/);
  });
  it("Android Chrome: opening in Chrome means it was a shortcut, so pick Install", () => {
    expect(fixesFor("android-chrome").browser.steps.join(" ")).toMatch(/Install/);
  });
});

describe("gateMode", () => {
  const base = { platform: "ios-safari" as Platform, pathname: "/week", standalone: false, skipped: false, addedAt: null };
  it("shows the steps in a phone browser", () => {
    expect(gateMode(base)).toBe("steps");
  });
  it("lets the app through on a computer, once installed, or after Continue in the browser", () => {
    expect(gateMode({ ...base, platform: "desktop" })).toBe("app");
    expect(gateMode({ ...base, standalone: true })).toBe("app");
    expect(gateMode({ ...base, skipped: true })).toBe("app");
    expect(gateMode({ ...base, standalone: true, addedAt: 123 })).toBe("app");
  });
  it("always lets the password reset page through, even after adding the app", () => {
    expect(gateMode({ ...base, pathname: "/reset-password" })).toBe("app");
    expect(gateMode({ ...base, pathname: "/reset-password", addedAt: 123 })).toBe("app");
  });
  it("opens on Did it work? when they said they added it but it's open in the browser again", () => {
    expect(gateMode({ ...base, addedAt: 123 })).toBe("check");
  });
});
