# Install screen upgrade (Add to Home Screen)

Goal: when someone opens a RYVL RIVALS link in a phone browser, walk them through adding it to the home screen for their exact system and browser, one big step at a time, with a picture of the screen and the button to tap circled. Colten approved four upgrades on Dec 2, 2026:

1. A picture for each step, with the exact button circled, for every phone/browser path.
2. On Android inside Instagram, Facebook or another in-app browser, a one-tap "Open in Chrome" button.
3. Big numbered steps shown one at a time, with Back and Next.
4. A "Did it work?" check at the end that routes people to the right fix, including when the icon opens in the browser again.

## Approach

- Pure logic and step text live in `lib/installGuide.ts` (tested in `tests/installGuide.test.ts`).
- Pictures are drawn SVG mockups of each browser's layout in `components/InstallPictures.tsx`, keyed by `PicId`. A `Record<PicId, ...>` makes the type check fail if any picture is missing.
- `components/InstallGate.tsx` keeps the gate rules and renders the step-by-step screen.
- "Did it work?" is automatic as well as manual. When someone taps "I added it", the browser saves `cc-install-added`. If the app later loads in a normal browser tab (not standalone) with that flag set, the screen opens on the fix page: the icon opened the browser, so it was added as a bookmark or shortcut instead of an app. On iPhone a real home screen app has its own storage, so the flag only shows up in Safari itself.

## Global constraints

- Branch `install-screen` off main 5ee2e30. Never push to or merge into main. No database changes.
- `/reset-password` always skips the install screen.
- iOS 26+ Safari reports `OS 18_6` but `Version/26.x`, so the new Safari layout is chosen by `Version/` major >= 26.
- Android in-app "Open in Chrome" link: `intent://<host><path><query>#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=<encoded url>;end`.
- Manifest `start_url` stays `/week` (changing it would change the Android app id).

## Tasks

1. `detectPlatform(ua, maxTouchPoints)`: adds `ios-safari-26` and splits in-app into `in-app-ios` and `in-app-android`; `inAppName(ua)`.
2. `chromeIntentUrl(href)`.
3. `guideFor(platform)`: `{ title, steps: { text, pic, tip? }[] }` with every pic in `PIC_IDS`.
4. `fixesFor(platform)`: answers for "It opened in the browser", "I couldn't find the button", "I can't find the icon".
5. `gateMode({ platform, pathname, standalone, skipped, addedAt })`: `"app" | "steps" | "check"`.
6. Pictures and the new screen; screenshots at 390px (iPhone) and 412px (Android).

## Review focus

- iOS 26 Safari with a frozen OS token gets the new layout (tested).
- iPad with a desktop user agent is still treated as iPhone/iPad (tested).
- The reset page is never gated, even with the added flag set (tested).
- The intent link keeps the invite path and query (tested).
- An Android WebView (`wv`) that isn't a known app still gets the generic Android path, not Chrome (tested).
