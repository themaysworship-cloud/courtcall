"use client";

import { useEffect, useState } from "react";
import { inviteFromPath, savePendingInvite } from "@/lib/invite";
import {
  chromeIntentUrl,
  detectPlatform,
  fixesFor,
  gateMode,
  guideFor,
  inAppName,
  type FixKind,
  type Platform,
} from "@/lib/installGuide";
import { InstallPicture } from "@/components/InstallPictures";

/**
 * On phones, Court Call has to be opened from the home screen (so notifications and sign-in work like a real app).
 * When someone opens the link in a phone browser, this walks them through adding it, one big step at a time,
 * with a picture of their browser and the button to tap circled. At the end, "Did it work?" sends them to the right fix.
 */

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const SKIP_KEY = "cc-install-skip";
/** Set when someone taps "I added it". If the page later opens in a browser tab again, the icon didn't open as an app. */
export const ADDED_KEY = "cc-install-added";
const ADDED_FOR_MS = 3 * 24 * 60 * 60 * 1000;

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function readAdded(): number | null {
  try {
    const v = Number(localStorage.getItem(ADDED_KEY));
    // Only for a few days: on iPhone the home screen app can't clear Safari's note, so an old one would mislead.
    return v > 0 && Date.now() - v < ADDED_FOR_MS ? v : null;
  } catch {
    return null;
  }
}

export function InstallGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ platform: Platform; app: string | null; mode: "app" | "steps" | "check" } | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const ua = navigator.userAgent;
    const platform = detectPlatform(ua, navigator.maxTouchPoints);
    const standalone = isStandalone();
    // Opened as a real app: forget the "added it" note so a later visit in the browser starts fresh.
    if (standalone) {
      try {
        localStorage.removeItem(ADDED_KEY);
      } catch {}
    }
    const mode = gateMode({
      platform,
      pathname: window.location.pathname,
      standalone,
      skipped: sessionStorage.getItem(SKIP_KEY) === "1",
      addedAt: readAdded(),
    });
    setState({ platform, app: inAppName(ua), mode });
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!state) return null;
  if (state.mode === "app") return <>{children}</>;

  return (
    <InstallScreen
      platform={state.platform}
      appName={state.app}
      reopened={state.mode === "check"}
      installEvent={installEvent}
      onSkip={() => {
        sessionStorage.setItem(SKIP_KEY, "1");
        setState({ ...state, mode: "app" });
      }}
    />
  );
}

/** Turns **words** into bold. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <span key={i}>{p}</span>))}</>;
}

const OTHER_GUIDES: Platform[] = ["ios-safari-26", "ios-safari", "ios-chrome", "android-chrome", "android-samsung"];
const GUIDE_LABEL: Partial<Record<Platform, string>> = {
  "ios-safari-26": "iPhone, iOS 26",
  "ios-safari": "iPhone, older iOS",
  "ios-chrome": "iPhone, Chrome",
  "android-chrome": "Android, Chrome",
  "android-samsung": "Samsung Internet",
};

type View = { kind: "step"; i: number } | { kind: "check" } | { kind: "fix"; fix: FixKind };

function InstallScreen({
  platform,
  appName,
  reopened,
  installEvent,
  onSkip,
}: {
  platform: Platform;
  appName: string | null;
  reopened: boolean;
  installEvent: BeforeInstallPromptEvent | null;
  onSkip: () => void;
}) {
  const [guide, setGuide] = useState<Platform>(platform);
  const [view, setView] = useState<View>(reopened ? { kind: "fix", fix: "browser" } : { kind: "step", i: 0 });
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const { title, steps, note } = guideFor(guide, appName);
  const link = typeof window !== "undefined" ? window.location.origin + window.location.pathname : "";
  const isAndroidInApp = platform === "in-app-android" && guide === platform;
  // Inside Instagram or Facebook nothing gets added yet: the last step is getting into the real browser.
  const inApp = guide === "in-app-ios" || guide === "in-app-android";

  useEffect(() => {
    // Opened from the club invite link: keep the code, since the home screen app may not see this browser's data.
    const c = inviteFromPath(window.location.pathname);
    if (c) {
      savePendingInvite(c);
      setCode(c);
    }
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, guide]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt("Copy this link:", link);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function markAdded() {
    try {
      localStorage.setItem(ADDED_KEY, String(Date.now()));
    } catch {}
    setView({ kind: "check" });
  }

  function pickGuide(g: Platform) {
    setGuide(g);
    setView({ kind: "step", i: 0 });
  }

  const copyButton = (
    <button className="btn ghost copy" onClick={copy}>
      {copied ? "✓ Link copied" : "Copy link"}
    </button>
  );

  let body: React.ReactNode;
  if (view.kind === "step") {
    const i = Math.min(view.i, steps.length - 1);
    const step = steps[i];
    const last = i === steps.length - 1;
    body = (
      <>
        {isAndroidInApp && i === 0 && (
          <div className="install-jump">
            <a className="btn primary install-now" href={chromeIntentUrl(window.location.href)}>
              Open in Chrome
            </a>
            <div className="muted small">One tap. If that doesn&apos;t work, follow the steps below.</div>
          </div>
        )}
        {installEvent && guide === platform && guide === "android-chrome" && i < steps.length - 1 && (
          <div className="install-jump">
            <button
              className="btn primary install-now"
              onClick={async () => {
                await installEvent.prompt();
                const choice = await installEvent.userChoice.catch(() => null);
                if (choice?.outcome === "accepted") setView({ kind: "step", i: steps.length - 1 });
              }}
            >
              Install RYVL RIVALS
            </button>
            <div className="muted small">One tap. If nothing happens, follow the steps below.</div>
          </div>
        )}
        <section className="card install-step" aria-live="polite">
          <div className="install-for">{title}</div>
          <div className="step-progress" aria-label={`Step ${i + 1} of ${steps.length}`}>
            {steps.map((_, k) => (
              <span key={k} className={k === i ? "on" : k < i ? "done" : ""} />
            ))}
          </div>
          <div className="step-head">
            <span className="step-num">{i + 1}</span>
            <span className="muted small">of {steps.length}</span>
          </div>
          <p className="step-text">
            <Rich text={step.text} />
          </p>
          <InstallPicture id={step.pic} label={step.text.replace(/\*\*/g, "")} />
          {step.tip && (
            <p className="step-tip">
              <Rich text={step.tip} />
            </p>
          )}
          {last && note && <p className="install-note">{note}</p>}
          <div className="step-nav">
            <button className="btn ghost" disabled={i === 0} onClick={() => setView({ kind: "step", i: i - 1 })}>
              Back
            </button>
            {last && inApp ? (
              <button className="btn primary" onClick={() => setView({ kind: "fix", fix: "no-button" })}>
                It didn&apos;t open
              </button>
            ) : last ? (
              <button className="btn primary" onClick={markAdded}>
                I added it
              </button>
            ) : (
              <button className="btn primary" onClick={() => setView({ kind: "step", i: i + 1 })}>
                Next
              </button>
            )}
          </div>
          {copyButton}
        </section>
        {i === 0 && code && (
          <p className="install-code">
            Your club invite code is <b>{code}</b>. Write it down. After you add the app and sign in, it may ask for it once.
          </p>
        )}
      </>
    );
  } else if (view.kind === "check") {
    body = (
      <section className="card install-step">
        <div className="install-for">Did it work?</div>
        <p className="step-text">
          Tap the <b>RYVL RIVALS</b> icon on your home screen. It should open full screen, with <b>no address bar</b> at the
          top or bottom. If it does, you&apos;re all set.
        </p>
        <div className="check-list">
          <button className="check-opt" onClick={() => setView({ kind: "fix", fix: "browser" })}>
            It opened in {guide.startsWith("ios") || guide === "in-app-ios" ? "Safari or a browser" : "Chrome or a browser"}
          </button>
          <button className="check-opt" onClick={() => setView({ kind: "fix", fix: "no-button" })}>
            I couldn&apos;t find Add to Home Screen
          </button>
          <button className="check-opt" onClick={() => setView({ kind: "fix", fix: "no-icon" })}>
            I can&apos;t find the icon
          </button>
        </div>
        <button className="btn ghost copy" onClick={() => setView({ kind: "step", i: 0 })}>
          Show the steps again
        </button>
      </section>
    );
  } else {
    const fixes = fixesFor(guide);
    const fix = fixes[view.fix];
    body = (
      <section className="card install-step">
        <div className="install-for">{reopened && view.fix === "browser" ? "It opened in the browser" : "Let's fix it"}</div>
        {reopened && view.fix === "browser" && (
          <p className="step-text small-lead">
            You&apos;re seeing this page in a browser again, so the icon on your home screen didn&apos;t open as an app.
          </p>
        )}
        <h2 className="fix-title">{fix.title}</h2>
        <ol className="install-steps">
          {fix.steps.map((s, k) => (
            <li key={k}>
              <span className="num">{k + 1}</span>
              <div>
                <Rich text={s} />
              </div>
            </li>
          ))}
        </ol>
        {isAndroidInApp && view.fix !== "no-icon" && (
          <a className="btn primary install-now fix-cta" href={chromeIntentUrl(window.location.href)}>
            Open in Chrome
          </a>
        )}
        <div className="step-nav">
          <button className="btn ghost" onClick={() => setView({ kind: "check" })}>
            Something else
          </button>
          <button className="btn primary" onClick={() => setView({ kind: "step", i: 0 })}>
            Show the steps
          </button>
        </div>
        {copyButton}
      </section>
    );
  }

  return (
    <main className="install">
      <div className="install-head compact">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" width={52} height={52} />
        <div>
          <h1>Add RYVL RIVALS to your home screen</h1>
          {view.kind === "step" && view.i === 0 && (
            <p className="muted">About 20 seconds. Then it opens like a regular app, stays signed in and sends court alerts.</p>
          )}
        </div>
      </div>

      {body}

      <div className="install-other">
        <div className="muted small">Steps don&apos;t match your screen?</div>
        <div className="chips-row">
          {OTHER_GUIDES.filter((g) => g !== guide).map((g) => (
            <button key={g} className="mini-chip" onClick={() => pickGuide(g)}>
              {GUIDE_LABEL[g]}
            </button>
          ))}
          {guide !== platform && (
            <button className="mini-chip" onClick={() => pickGuide(platform)}>
              Back to my phone
            </button>
          )}
        </div>
      </div>

      <button className="skip" onClick={onSkip}>
        Having trouble? Continue in the browser for now
      </button>
    </main>
  );
}
