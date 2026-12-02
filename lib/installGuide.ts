/**
 * Which phone and browser someone is on, and the exact Add to Home Screen steps for it.
 * Pure functions only, so they can be tested without a browser. Words wrapped in **double stars** show in bold.
 */

import { RESET_PATH } from "@/lib/auth";

export const ALL_PLATFORMS = [
  "ios-safari-26",
  "ios-safari",
  "ios-chrome",
  "ios-other",
  "ios-old-other",
  "in-app-ios",
  "in-app-android",
  "android-chrome",
  "android-samsung",
  "android-firefox",
  "android-other",
  "desktop",
] as const;
export type Platform = (typeof ALL_PLATFORMS)[number];

/** Every picture the steps can show. components/InstallPictures.tsx has to draw each one (the type check enforces it). */
export const PIC_IDS = [
  "ios26-dots",
  "ios26-menu-share",
  "ios26-sheet-more",
  "ios26-add",
  "ios-share-bottom",
  "ios-sheet-add",
  "ios-add",
  "ios-home",
  "ios-chrome-share",
  "ios-other-menu",
  "copy-link",
  "safari-paste",
  "inapp-ios-dots",
  "inapp-ios-open",
  "inapp-android-dots",
  "inapp-android-open",
  "android-chrome-menu",
  "android-chrome-add",
  "android-chrome-install",
  "android-home",
  "samsung-menu",
  "samsung-add",
  "samsung-home",
  "firefox-menu",
  "firefox-add",
  "android-other-menu",
] as const;
export type PicId = (typeof PIC_IDS)[number];

export type Step = { text: string; pic: PicId; tip?: string };
export type Guide = { title: string; steps: Step[]; note?: string };
export type FixKind = "browser" | "no-button" | "no-icon";
export type Fix = { title: string; steps: string[] };

const IN_APP_RE = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Snapchat|musical_ly|TikTok|LinkedInApp|Line\/|GSA\/|Twitter/i;

function iosVersion(ua: string): number {
  const m = ua.match(/OS (\d+)_(\d+)/);
  return m ? Number(m[1]) + Number(m[2]) / 100 : 0;
}

/** Safari's own version. From iOS 26 the "OS 18_6" part is frozen, but "Version/26.x" is real. */
function safariVersion(ua: string): number {
  const m = ua.match(/Version\/(\d+)(?:\.(\d+))?/);
  return m ? Number(m[1]) + Number(m[2] ?? 0) / 100 : 0;
}

export function detectPlatform(ua: string, maxTouchPoints: number): Platform {
  const ipadDesktop = /Macintosh/.test(ua) && maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || ipadDesktop;
  const android = /Android/.test(ua);
  if (!ios && !android) return "desktop";
  if (IN_APP_RE.test(ua)) return ios ? "in-app-ios" : "in-app-android";
  if (ios) {
    const modern = iosVersion(ua) >= 16.4 || ipadDesktop;
    if (/CriOS/.test(ua)) return modern ? "ios-chrome" : "ios-old-other";
    if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo|Brave/.test(ua)) return modern ? "ios-other" : "ios-old-other";
    return safariVersion(ua) >= 26 ? "ios-safari-26" : "ios-safari";
  }
  if (/SamsungBrowser/.test(ua)) return "android-samsung";
  if (/Firefox/.test(ua)) return "android-firefox";
  // "wv" marks an app's built-in web view, which can't install apps.
  if (/; wv\)/.test(ua)) return "in-app-android";
  if (/Chrome/.test(ua) && !/EdgA|OPR|Opera/.test(ua)) return "android-chrome";
  return "android-other";
}

export function inAppName(ua: string): string | null {
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/Orca-Android|Messenger|MessengerForiOS/i.test(ua)) return "Messenger";
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "Facebook";
  if (/Snapchat/i.test(ua)) return "Snapchat";
  if (/musical_ly|TikTok/i.test(ua)) return "TikTok";
  if (/LinkedInApp/i.test(ua)) return "LinkedIn";
  if (/Twitter/i.test(ua)) return "X";
  if (/GSA\//i.test(ua)) return "the Google app";
  return null;
}

/** An Android link that opens this exact page in Chrome, or the page itself if Chrome isn't installed. */
export function chromeIntentUrl(href: string): string {
  const u = new URL(href);
  u.hash = "";
  const clean = u.toString();
  const scheme = u.protocol.replace(":", "");
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(clean)};end`;
}

const OPEN_IT = "Close this browser, then find the **RYVL RIVALS** icon on your home screen and tap it.";

export function guideFor(p: Platform, appName?: string | null): Guide {
  switch (p) {
    case "ios-safari-26":
      return {
        title: "iPhone (Safari)",
        steps: [
          { text: "Tap the **•••** button at the bottom right, next to the address bar.", pic: "ios26-dots" },
          { text: "Tap **Share**.", pic: "ios26-menu-share" },
          {
            text: "Tap **View More** (the arrow), then scroll down and tap **Add to Home Screen**.",
            pic: "ios26-sheet-more",
            tip: "If you already see Add to Home Screen, tap it right away.",
          },
          { text: "Make sure **Open as Web App** is switched on (green). Then tap **Add**.", pic: "ios26-add" },
          { text: OPEN_IT, pic: "ios-home" },
        ],
      };
    case "ios-safari":
      return {
        title: "iPhone (Safari)",
        steps: [
          {
            text: "Tap the **Share** button (a square with an arrow up) in the bar at the bottom.",
            pic: "ios-share-bottom",
            tip: "Don't see the bar? Tap the very bottom of the screen and it comes back. On iPad, Share is at the top.",
          },
          {
            text: "Scroll down the list and tap **Add to Home Screen**.",
            pic: "ios-sheet-add",
            tip: "Not in the list? Tap Edit Actions at the very bottom and add it.",
          },
          { text: "Tap **Add** in the top right corner.", pic: "ios-add" },
          { text: OPEN_IT, pic: "ios-home" },
        ],
      };
    case "ios-chrome":
      return {
        title: "iPhone (Chrome)",
        steps: [
          {
            text: "Tap the **Share** button at the right end of the address bar at the top.",
            pic: "ios-chrome-share",
            tip: "Not there? Tap ••• at the bottom right, then Share.",
          },
          { text: "Scroll down and tap **Add to Home Screen**.", pic: "ios-sheet-add" },
          { text: "Tap **Add** in the top right corner.", pic: "ios-add" },
          { text: OPEN_IT, pic: "ios-home" },
        ],
        note: "Safari also works and is the most reliable. Use Copy link below and open it there if anything looks different.",
      };
    case "ios-other":
      return {
        title: "iPhone",
        steps: [
          {
            text: "Open your browser's menu and tap **Share**. It's usually in the address bar or behind **•••** or **☰**.",
            pic: "ios-other-menu",
          },
          { text: "Scroll down and tap **Add to Home Screen**.", pic: "ios-sheet-add" },
          { text: "Tap **Add** in the top right corner.", pic: "ios-add" },
          { text: OPEN_IT, pic: "ios-home" },
        ],
        note: "Can't find it? Tap Copy link below and open it in Safari. That always works.",
      };
    case "ios-old-other":
      return {
        title: "Open this in Safari",
        steps: [
          { text: "On your iPhone's version, only **Safari** can add apps. Tap **Copy link**.", pic: "copy-link" },
          { text: "Open **Safari**, tap the address bar at the bottom, paste the link and tap **Go**.", pic: "safari-paste" },
          { text: "Tap the **Share** button in the bar at the bottom.", pic: "ios-share-bottom" },
          { text: "Scroll down and tap **Add to Home Screen**, then **Add**.", pic: "ios-sheet-add" },
          { text: OPEN_IT, pic: "ios-home" },
        ],
      };
    case "in-app-ios": {
      const where = appName ? `inside ${appName}` : "inside another app";
      return {
        title: "First, open this in Safari",
        steps: [
          {
            text: `You opened the link ${where}, which can't add apps. Tap **•••** in the top right corner.`,
            pic: "inapp-ios-dots",
            tip: "In some apps the button is at the bottom right instead.",
          },
          {
            text: "Tap **Open in external browser** (it may say **Open in Safari** or **Open in browser**).",
            pic: "inapp-ios-open",
            tip: "No option like that? Go back, tap Copy link, then paste it into Safari.",
          },
          { text: "This screen opens again in Safari with the last few steps.", pic: "ios-share-bottom" },
        ],
      };
    }
    case "in-app-android": {
      const where = appName ? `inside ${appName}` : "inside another app";
      return {
        title: "First, open this in Chrome",
        steps: [
          {
            text: `You opened the link ${where}, which can't add apps. Tap **⋮** in the top right corner.`,
            pic: "inapp-android-dots",
          },
          {
            text: "Tap **Open in Chrome** (it may say **Open in browser** or **Open in external browser**).",
            pic: "inapp-android-open",
            tip: "No option like that? Go back, tap Copy link, then paste it into Chrome.",
          },
          { text: "This screen opens again in Chrome with the last few steps.", pic: "android-chrome-menu" },
        ],
      };
    }
    case "android-chrome":
      return {
        title: "Android (Chrome)",
        steps: [
          { text: "Tap the **⋮** menu in the top right corner.", pic: "android-chrome-menu" },
          {
            text: "Tap **Add to Home screen** (on some phones it says **Install app**).",
            pic: "android-chrome-add",
            tip: "Scroll the menu down a little if you don't see it.",
          },
          {
            text: "Tap **Install**. If it asks Install or Create shortcut, pick **Install**.",
            pic: "android-chrome-install",
          },
          { text: OPEN_IT.replace("home screen", "home screen or in your app list"), pic: "android-home" },
        ],
      };
    case "android-samsung":
      return {
        title: "Samsung Internet",
        steps: [
          { text: "Tap the **☰** menu at the bottom right.", pic: "samsung-menu" },
          {
            text: "Tap **Add page to**.",
            pic: "samsung-add",
            tip: "Some versions show an Install icon in the address bar instead. Tap that and skip to the last step.",
          },
          { text: "Tap **Home screen**, then **Add**.", pic: "samsung-home" },
          { text: OPEN_IT, pic: "android-home" },
        ],
      };
    case "android-firefox":
      return {
        title: "Android (Firefox)",
        steps: [
          { text: "Tap the **⋮** menu. It's at the top or bottom right.", pic: "firefox-menu" },
          {
            text: "Tap **Add app to Home screen** (or **Add to Home screen**), then **Add**.",
            pic: "firefox-add",
            tip: "On some versions it's under More first.",
          },
          { text: OPEN_IT, pic: "android-home" },
        ],
        note: "Chrome works best for alerts. Use Copy link below and open it in Chrome if you can.",
      };
    case "android-other":
    case "desktop":
    default:
      return {
        title: "Android",
        steps: [
          { text: "Open your browser's menu, usually **⋮** or **☰** in a corner.", pic: "android-other-menu" },
          { text: "Tap **Add to Home screen** or **Install app**, then **Add**.", pic: "android-chrome-add" },
          { text: OPEN_IT, pic: "android-home" },
        ],
        note: "Can't find it? Tap Copy link below and open it in Chrome.",
      };
  }
}

const IOS_NO_ICON: Fix = {
  title: "Find the icon",
  steps: [
    "Swipe left past your last home screen page to the App Library.",
    "Type **RYVL** in the search box at the top and tap the icon.",
    "To put it on the home screen, press and hold the icon and tap **Add to Home Screen**.",
  ],
};
const ANDROID_NO_ICON: Fix = {
  title: "Find the icon",
  steps: [
    "Swipe up from the bottom of your home screen to open your app list.",
    "Search for **RYVL** and tap the icon.",
    "To put it on the home screen, press and hold the icon and drag it there.",
  ],
};
const IOS_NO_BUTTON: Fix = {
  title: "Use Safari",
  steps: [
    "Tap **Copy link** below.",
    "Open **Safari**, tap the address bar, paste and tap **Go**.",
    "Follow the Safari steps that show up there.",
  ],
};
const ANDROID_NO_BUTTON: Fix = {
  title: "Use Chrome",
  steps: [
    "Tap **Copy link** below.",
    "Open **Chrome**, tap the address bar, paste and tap **Go**.",
    "Follow the Chrome steps that show up there.",
  ],
};

export function fixesFor(p: Platform): Record<FixKind, Fix> {
  const ios = p.startsWith("ios") || p === "in-app-ios";
  const noIcon = ios ? IOS_NO_ICON : ANDROID_NO_ICON;
  const noButton = ios ? IOS_NO_BUTTON : ANDROID_NO_BUTTON;
  switch (p) {
    case "ios-safari-26":
      return {
        browser: {
          title: "It was added as a bookmark",
          steps: [
            "On your home screen, press and hold the RYVL RIVALS icon, tap **Remove App**, then **Delete Bookmark**.",
            "Come back to this page in Safari and add it again.",
            "On the last screen, make sure **Open as Web App** is switched on (green) before you tap **Add**.",
          ],
        },
        "no-button": {
          title: "Find Add to Home Screen",
          steps: [
            "Tap **•••** at the bottom right, then **Share**.",
            "Tap **View More** (the arrow at the top of the list) to see every option.",
            "Scroll down to **Add to Home Screen**.",
          ],
        },
        "no-icon": noIcon,
      };
    case "ios-safari":
    case "ios-chrome":
    case "ios-other":
    case "ios-old-other":
      return {
        browser: {
          title: "Add it again from Safari",
          steps: [
            "On your home screen, press and hold the RYVL RIVALS icon, tap **Remove App**, then **Delete**.",
            "Open this page in **Safari** (tap **Copy link** below, then paste it into Safari).",
            "Tap **Share**, then **Add to Home Screen**. If you see **Open as Web App**, switch it on. Then tap **Add**.",
          ],
        },
        "no-button":
          p === "ios-safari"
            ? {
                title: "Find Add to Home Screen",
                steps: [
                  "Tap the bottom of the screen so the bar comes back, then tap **Share**.",
                  "Scroll all the way down the list.",
                  "Still missing? Tap **Edit Actions** at the bottom, find **Add to Home Screen** and tap the green **+**.",
                ],
              }
            : noButton,
        "no-icon": noIcon,
      };
    case "in-app-ios":
    case "in-app-android":
      return {
        browser: {
          title: "Open it from the home screen icon",
          steps: [
            "Opening the link from a message always uses that app's browser. Open RYVL RIVALS from its home screen icon instead.",
            ios ? "No icon yet? Follow the steps again, starting with opening this page in Safari." : "No icon yet? Tap **Open in Chrome** and follow the steps there.",
          ],
        },
        "no-button": noButton,
        "no-icon": noIcon,
      };
    case "android-chrome":
      return {
        browser: {
          title: "It was added as a shortcut",
          steps: [
            "Press and hold the RYVL RIVALS icon on your home screen and tap **Remove**.",
            "Come back to this page in Chrome, tap **⋮**, then **Add to Home screen** or **Install app**.",
            "Pick **Install**, not **Create shortcut**.",
          ],
        },
        "no-button": {
          title: "Find Install",
          steps: [
            "Tap **⋮** in the top right and scroll the menu all the way down.",
            "Look for **Install app** or **Add to Home screen**.",
            "Still missing? Close Chrome fully, open this link again, and wait a few seconds before opening the menu.",
          ],
        },
        "no-icon": noIcon,
      };
    case "android-samsung":
    case "android-firefox":
    case "android-other":
    case "desktop":
    default:
      return {
        browser: {
          title: "Add it from Chrome instead",
          steps: [
            "Press and hold the RYVL RIVALS icon on your home screen and tap **Remove**.",
            "Tap **Copy link** below, open **Chrome**, paste it in the address bar and tap **Go**.",
            "Tap **⋮**, then **Install app** or **Add to Home screen**, and pick **Install**.",
          ],
        },
        "no-button": ANDROID_NO_BUTTON,
        "no-icon": noIcon,
      };
  }
}

/** What the gate shows: the app itself, the install steps, or the "Did it work?" fixes. */
export function gateMode(s: {
  platform: Platform;
  pathname: string;
  standalone: boolean;
  skipped: boolean;
  addedAt: number | null;
}): "app" | "steps" | "check" {
  if (s.platform === "desktop" || s.standalone || s.skipped) return "app";
  // The password reset email link opens in the phone's browser, so the reset has to finish there.
  if (s.pathname === RESET_PATH) return "app";
  // They said they added it, yet here it is in a browser tab again: the icon opened the browser.
  if (s.addedAt) return "check";
  return "steps";
}
