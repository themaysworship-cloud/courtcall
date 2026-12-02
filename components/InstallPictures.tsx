/**
 * Drawings of each phone screen in the install steps, with the button to tap circled in red.
 * They're drawn (not photos) so they stay sharp, load instantly and show the RYVL RIVALS page itself.
 * Every PicId in lib/installGuide.ts must have a drawing here: the Record type makes the type check fail otherwise.
 */
import { useId } from "react";
import type { PicId } from "@/lib/installGuide";

const W = 200;
const H = 300;
const RED = "#e53935";
const BLUE = "#0a64d8";
const INK = "#1d2a22";
const GREY = "#8a948d";
const LINE = "#dfe4df";

function Ring({ x, y, rx, ry, n }: { x: number; y: number; rx: number; ry?: number; n?: number }) {
  const r2 = ry ?? rx;
  return (
    <g className="pic-ring">
      <ellipse cx={x} cy={y} rx={rx} ry={r2} fill="none" stroke={RED} strokeWidth={3.5} />
      {n !== undefined && (
        <g>
          <circle cx={x - rx * 0.78} cy={y - r2 * 0.95} r={8} fill={RED} />
          <text x={x - rx * 0.78} y={y - r2 * 0.95 + 3.6} fontSize={10.5} fontWeight={800} fill="#fff" textAnchor="middle">
            {n}
          </text>
        </g>
      )}
    </g>
  );
}

function T({ x, y, s = 9, c = INK, w = 500, a = "start", children }: { x: number; y: number; s?: number; c?: string; w?: number; a?: "start" | "middle" | "end"; children: React.ReactNode }) {
  return (
    <text x={x} y={y} fontSize={s} fill={c} fontWeight={w} textAnchor={a}>
      {children}
    </text>
  );
}

/** The RYVL RIVALS page, faded behind the browser's buttons. */
function Page({ top = 20, bottom = H }: { top?: number; bottom?: number }) {
  return (
    <g opacity={0.55}>
      <rect x={0} y={top} width={W} height={bottom - top} fill="#f4f7f3" />
      <rect x={14} y={top + 14} width={36} height={36} rx={9} fill="#1f6f4a" />
      <rect x={58} y={top + 20} width={90} height={9} rx={4} fill="#b9cbbf" />
      <rect x={58} y={top + 35} width={60} height={7} rx={3} fill="#d3ddd5" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={14} y={top + 66 + i * 26} width={172} height={18} rx={6} fill="#e3ebe4" />
      ))}
    </g>
  );
}

function Status({ dark = false }: { dark?: boolean }) {
  return (
    <g>
      <rect x={0} y={0} width={W} height={20} fill={dark ? "#111" : "#fff"} />
      <T x={16} y={14} s={8.5} w={700} c={dark ? "#fff" : INK}>
        9:41
      </T>
      <rect x={160} y={7} width={24} height={8} rx={2} fill="none" stroke={dark ? "#fff" : INK} strokeWidth={1} />
      <rect x={162} y={9} width={16} height={4} rx={1} fill={dark ? "#fff" : INK} />
    </g>
  );
}

const Dots = ({ x, y, v = false, c = INK }: { x: number; y: number; v?: boolean; c?: string }) => (
  <g fill={c}>
    {[-6, 0, 6].map((d) => (
      <circle key={d} cx={v ? x : x + d} cy={v ? y + d : y} r={1.9} />
    ))}
  </g>
);
const Burger = ({ x, y, c = INK }: { x: number; y: number; c?: string }) => (
  <g stroke={c} strokeWidth={1.8} strokeLinecap="round">
    {[-5, 0, 5].map((d) => (
      <line key={d} x1={x - 7} y1={y + d} x2={x + 7} y2={y + d} />
    ))}
  </g>
);
const Share = ({ x, y, c = BLUE }: { x: number; y: number; c?: string }) => (
  <g fill="none" stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d={`M${x} ${y - 8} v11 M${x - 4} ${y - 4} l4 -4 l4 4`} />
    <path d={`M${x - 4} ${y - 1} h-2 v9 h12 v-9 h-2`} />
  </g>
);
const PlusSq = ({ x, y }: { x: number; y: number }) => (
  <g fill="none" stroke={INK} strokeWidth={1.5}>
    <rect x={x - 6} y={y - 6} width={12} height={12} rx={3} />
    <path d={`M${x} ${y - 3} v6 M${x - 3} ${y} h6`} />
  </g>
);
const Chev = ({ x, y, dir, c = BLUE }: { x: number; y: number; dir: "l" | "r"; c?: string }) => (
  <path d={dir === "l" ? `M${x + 3} ${y - 6} l-6 6 l6 6` : `M${x - 3} ${y - 6} l6 6 l-6 6`} fill="none" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
);
function AppIcon({ x, y, s }: { x: number; y: number; s: number }) {
  const id = `ic${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <g>
      <clipPath id={id}>
        <rect x={x} y={y} width={s} height={s} rx={s * 0.22} />
      </clipPath>
      <rect x={x} y={y} width={s} height={s} rx={s * 0.22} fill="#1f6f4a" />
      <image href="/icon-192.png" x={x} y={y} width={s} height={s} clipPath={`url(#${id})`} />
    </g>
  );
}

/** A list sheet: rows of text with an optional icon on the right. */
function ListRows({ x, y, w, rows, h = 22 }: { x: number; y: number; w: number; rows: { label: string; icon?: React.ReactNode; dim?: boolean; color?: string }[]; h?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={rows.length * h} rx={10} fill="#fff" stroke={LINE} />
      {rows.map((r, i) => (
        <g key={i} opacity={r.dim ? 0.45 : 1}>
          {i > 0 && <line x1={x + 8} x2={x + w} y1={y + i * h} y2={y + i * h} stroke={LINE} />}
          <T x={x + 10} y={y + i * h + h / 2 + 3.2} s={8.6} c={r.color ?? INK}>
            {r.label}
          </T>
          {r.icon}
        </g>
      ))}
    </g>
  );
}

const rowY = (y: number, i: number, h = 22) => y + i * h + h / 2;

/* ---------- iPhone, Safari ---------- */

function IosSafariBottom() {
  return (
    <g>
      <rect x={0} y={244} width={W} height={56} fill="#f7f7f7" stroke={LINE} />
      <rect x={16} y={250} width={168} height={18} rx={8} fill="#e6e7e9" />
      <T x={100} y={262} s={8} c={GREY} a="middle">
        courtcallpb.vercel.app
      </T>
      <Chev x={24} y={284} dir="l" />
      <Chev x={60} y={284} dir="r" c="#c2c6cc" />
      <Share x={100} y={284} />
      <path d="M134 278 h10 a3 3 0 0 1 3 3 v9 h-10 a3 3 0 0 0 -3 -3 z" fill="none" stroke={BLUE} strokeWidth={1.5} />
      <rect x={168} y={278} width={11} height={11} rx={2} fill="none" stroke={BLUE} strokeWidth={1.5} />
      <rect x={171} y={275} width={11} height={11} rx={2} fill="none" stroke={BLUE} strokeWidth={1.5} />
    </g>
  );
}

function Ios26Bottom() {
  return (
    <g>
      <circle cx={24} cy={276} r={14} fill="#fff" stroke={LINE} />
      <Chev x={24} y={276} dir="l" c={INK} />
      <rect x={44} y={262} width={112} height={28} rx={14} fill="#fff" stroke={LINE} />
      <T x={100} y={279} s={8} c={INK} a="middle">
        courtcallpb.vercel.app
      </T>
      <circle cx={176} cy={276} r={14} fill="#fff" stroke={LINE} />
      <Dots x={176} y={276} />
    </g>
  );
}

function IosShareSheet({ rows, top = 92 }: { rows: { label: string; icon?: React.ReactNode; dim?: boolean; color?: string }[]; top?: number }) {
  return (
    <g>
      <rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,.25)" />
      <rect x={0} y={top} width={W} height={H - top} rx={14} fill="#f2f2f6" />
      <AppIcon x={12} y={top + 10} s={24} />
      <T x={42} y={top + 21} s={8.6} w={700}>
        RYVL RIVALS
      </T>
      <T x={42} y={top + 32} s={7.4} c={GREY}>
        courtcallpb.vercel.app
      </T>
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} cx={26 + i * 37} cy={top + 58} r={13} fill={["#34c759", "#0a84ff", "#ffcc00", "#ff3b30", "#c7c7cc"][i]} opacity={0.85} />
      ))}
      <ListRows x={10} y={top + 82} w={180} rows={rows} />
    </g>
  );
}

const SHEET_ROWS_ADD = [
  { label: "Copy" },
  { label: "Add to Reading List" },
  { label: "Add Bookmark" },
  { label: "Add to Favorites" },
  { label: "Find on Page" },
  { label: "Add to Home Screen", icon: <PlusSq x={176} y={rowY(152, 5)} /> },
];

function IosAddDialog({ webApp }: { webApp: boolean }) {
  return (
    <g>
      <rect x={0} y={20} width={W} height={H - 20} fill="#f2f2f6" />
      <T x={12} y={42} s={9} c={BLUE}>
        Cancel
      </T>
      <T x={100} y={42} s={9} w={700} a="middle">
        Add to Home Screen
      </T>
      <T x={188} y={42} s={9.5} w={800} c={BLUE} a="end">
        Add
      </T>
      <rect x={10} y={58} width={180} height={64} rx={10} fill="#fff" />
      <AppIcon x={20} y={68} s={44} />
      <T x={74} y={84} s={10} w={600}>
        RYVL RIVALS
      </T>
      <line x1={74} x2={184} y1={92} y2={92} stroke={LINE} />
      <T x={74} y={106} s={7.6} c={GREY}>
        courtcallpb.vercel.app
      </T>
      {webApp && (
        <g>
          <rect x={10} y={132} width={180} height={30} rx={10} fill="#fff" />
          <T x={20} y={150} s={9}>
            Open as Web App
          </T>
          <rect x={152} y={139} width={30} height={16} rx={8} fill="#34c759" />
          <circle cx={174} cy={147} r={6.5} fill="#fff" />
        </g>
      )}
      <T x={14} y={webApp ? 180 : 142} s={7.4} c={GREY}>
        An icon will be added to your Home Screen.
      </T>
    </g>
  );
}

function HomeScreen({ android }: { android: boolean }) {
  const colors = ["#5ac8fa", "#ff9500", "#34c759", "#af52de", "#ff2d55", "#007aff", "#ffcc00", "#8e8e93", "#30b0c7", "#ff3b30", "#64d2ff"];
  const cells: React.ReactNode[] = [];
  let k = 0;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x = 18 + c * 44;
      const y = 40 + r * 52;
      if (r === 2 && c === 1) {
        cells.push(
          <g key="me">
            <AppIcon x={x} y={y} s={32} />
            <T x={x + 16} y={y + 43} s={6.6} c="#fff" a="middle" w={600}>
              RYVL RIVALS
            </T>
          </g>,
        );
      } else {
        cells.push(<rect key={k} x={x} y={y} width={32} height={32} rx={android ? 16 : 8} fill={colors[k++ % colors.length]} opacity={0.9} />);
      }
    }
  }
  return (
    <g>
      <defs>
        <linearGradient id={android ? "hsA" : "hsI"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={android ? "#2b5876" : "#4b6cb7"} />
          <stop offset="1" stopColor={android ? "#4e4376" : "#182848"} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={W} height={H} fill={`url(#${android ? "hsA" : "hsI"})`} />
      {cells}
      <rect x={14} y={252} width={172} height={36} rx={14} fill="rgba(255,255,255,.25)" />
      <Ring x={18 + 44 + 16} y={40 + 2 * 52 + 22} rx={26} ry={30} />
    </g>
  );
}

/* ---------- Android ---------- */

function ChromeTop({ dotsAt = 186 }: { dotsAt?: number }) {
  return (
    <g>
      <rect x={0} y={20} width={W} height={32} fill="#fff" stroke={LINE} />
      <circle cx={16} cy={36} r={6} fill="none" stroke={GREY} strokeWidth={1.5} />
      <rect x={30} y={26} width={124} height={20} rx={10} fill="#eef0f3" />
      <T x={40} y={39.5} s={8} c={INK}>
        courtcallpb.vercel.app
      </T>
      <rect x={160} y={29} width={13} height={13} rx={3} fill="none" stroke={INK} strokeWidth={1.4} />
      <T x={166.5} y={39} s={7} a="middle" w={700}>
        1
      </T>
      <Dots x={dotsAt} y={36} v />
    </g>
  );
}

function DropMenu({ rows, x = 82, y = 24, w = 114 }: { rows: { label: string; dim?: boolean }[]; x?: number; y?: number; w?: number }) {
  return (
    <g>
      <rect x={x + 2} y={y + 3} width={w} height={rows.length * 21 + 8} rx={8} fill="rgba(0,0,0,.12)" />
      <rect x={x} y={y} width={w} height={rows.length * 21 + 8} rx={8} fill="#fff" />
      {rows.map((r, i) => (
        <T key={i} x={x + 12} y={y + 18 + i * 21} s={8.6} c={r.dim ? GREY : INK}>
          {r.label}
        </T>
      ))}
    </g>
  );
}
const dropRowY = (i: number, y = 24) => y + 15 + i * 21;

function AndroidNav() {
  return (
    <g>
      <rect x={0} y={286} width={W} height={14} fill="#fff" />
      <rect x={80} y={292} width={40} height={3} rx={1.5} fill="#9aa0a6" />
    </g>
  );
}

function InAppTop({ android, name = "Instagram" }: { android: boolean; name?: string }) {
  return (
    <g>
      <rect x={0} y={20} width={W} height={34} fill="#fff" stroke={LINE} />
      <path d="M12 31 l10 10 M22 31 l-10 10" stroke={INK} strokeWidth={1.7} strokeLinecap="round" />
      <T x={100} y={34} s={8.4} w={700} a="middle">
        RYVL RIVALS
      </T>
      <T x={100} y={45} s={7} c={GREY} a="middle">
        courtcallpb.vercel.app
      </T>
      {android ? <Dots x={184} y={37} v /> : <Dots x={182} y={37} />}
      <T x={100} y={H - 10} s={7} c={GREY} a="middle">
        {`Opened inside ${name}`}
      </T>
    </g>
  );
}

function SamsungBottom() {
  return (
    <g>
      <rect x={0} y={256} width={W} height={44} fill="#fafafa" stroke={LINE} />
      <Chev x={22} y={276} dir="l" c={INK} />
      <Chev x={58} y={276} dir="r" c="#bbb" />
      <path d="M100 268 l8 7 v9 h-16 v-9 z" fill="none" stroke={INK} strokeWidth={1.5} />
      <path d="M134 268 h10 v16 l-5 -4 l-5 4 z" fill="none" stroke={INK} strokeWidth={1.5} />
      <Burger x={178} y={276} />
    </g>
  );
}

function FirefoxBottom() {
  return (
    <g>
      <rect x={0} y={252} width={W} height={34} fill="#fbfbfe" stroke={LINE} />
      <circle cx={18} cy={269} r={6} fill="none" stroke={GREY} strokeWidth={1.5} />
      <rect x={32} y={258} width={118} height={22} rx={11} fill="#ececf0" />
      <T x={42} y={272} s={8}>
        courtcallpb.vercel.app
      </T>
      <rect x={158} y={263} width={12} height={12} rx={3} fill="none" stroke={INK} strokeWidth={1.4} />
      <Dots x={186} y={269} v />
    </g>
  );
}

const DRAW: Record<PicId, () => React.ReactNode> = {
  "ios26-dots": () => (
    <>
      <Page />
      <Status />
      <Ios26Bottom />
      <Ring x={176} y={276} rx={20} />
    </>
  ),
  "ios26-menu-share": () => (
    <>
      <Page />
      <Status />
      <Ios26Bottom />
      <ListRows
        x={70}
        y={128}
        w={122}
        rows={[
          { label: "Share", icon: <Share x={178} y={rowY(128, 0)} c={INK} /> },
          { label: "Add to Bookmarks" },
          { label: "Add to Favorites" },
          { label: "Add to Reading List" },
          { label: "Find on Page" },
        ]}
      />
      <Ring x={131} y={rowY(128, 0)} rx={64} ry={15} />
    </>
  ),
  "ios26-sheet-more": () => (
    <>
      <Page />
      <IosShareSheet
        top={70}
        rows={[
          { label: "Copy" },
          { label: "Add to Bookmarks" },
          { label: "View More", color: BLUE, icon: <path d={`M172 ${rowY(152, 2) - 3} l4 4 l4 -4`} fill="none" stroke={BLUE} strokeWidth={1.6} /> },
          { label: "Add to Home Screen", icon: <PlusSq x={176} y={rowY(152, 3)} /> },
          { label: "Find on Page", dim: true },
        ]}
      />
      <Ring x={100} y={rowY(152, 2)} rx={92} ry={14} n={1} />
      <Ring x={100} y={rowY(152, 3)} rx={92} ry={14} n={2} />
    </>
  ),
  "ios26-add": () => (
    <>
      <Status />
      <IosAddDialog webApp />
      <Ring x={166} y={147} rx={24} ry={15} n={1} />
      <Ring x={176} y={39} rx={18} ry={13} n={2} />
    </>
  ),
  "ios-share-bottom": () => (
    <>
      <Page bottom={244} />
      <Status />
      <IosSafariBottom />
      <Ring x={100} y={283} rx={17} ry={15} />
    </>
  ),
  "ios-sheet-add": () => (
    <>
      <Page />
      <IosShareSheet top={70} rows={SHEET_ROWS_ADD} />
      <Ring x={100} y={rowY(152, 5)} rx={92} ry={14} />
    </>
  ),
  "ios-add": () => (
    <>
      <Status />
      <IosAddDialog webApp={false} />
      <Ring x={176} y={39} rx={18} ry={13} />
    </>
  ),
  "ios-home": () => <HomeScreen android={false} />,
  "ios-chrome-share": () => (
    <>
      <Page top={52} bottom={260} />
      <Status />
      <rect x={0} y={20} width={W} height={32} fill="#fff" stroke={LINE} />
      <rect x={10} y={26} width={152} height={20} rx={10} fill="#eef0f3" />
      <T x={20} y={39.5} s={8}>
        courtcallpb.vercel.app
      </T>
      <Share x={178} y={37} c={INK} />
      <rect x={0} y={260} width={W} height={40} fill="#fff" stroke={LINE} />
      <Chev x={22} y={278} dir="l" c={INK} />
      <Chev x={58} y={278} dir="r" c="#bbb" />
      <path d="M100 271 v14 M93 278 h14" stroke={INK} strokeWidth={1.6} />
      <rect x={134} y={272} width={12} height={12} rx={3} fill="none" stroke={INK} strokeWidth={1.4} />
      <Dots x={178} y={278} />
      <Ring x={178} y={36} rx={16} ry={14} />
    </>
  ),
  "ios-other-menu": () => (
    <>
      <Page top={52} bottom={260} />
      <Status />
      <rect x={0} y={20} width={W} height={32} fill="#fff" stroke={LINE} />
      <rect x={10} y={26} width={152} height={20} rx={10} fill="#eef0f3" />
      <T x={20} y={39.5} s={8}>
        courtcallpb.vercel.app
      </T>
      <Share x={178} y={37} c={INK} />
      <rect x={0} y={260} width={W} height={40} fill="#fff" stroke={LINE} />
      <Burger x={178} y={278} />
      <Dots x={100} y={278} />
      <Ring x={178} y={36} rx={16} ry={14} n={1} />
      <Ring x={178} y={278} rx={16} ry={14} n={2} />
    </>
  ),
  "copy-link": () => (
    <>
      <rect x={0} y={0} width={W} height={H} fill="#f4f7f3" />
      <Status />
      <AppIcon x={82} y={34} s={36} />
      <T x={100} y={88} s={9.5} w={800} a="middle">
        Add RYVL RIVALS
      </T>
      <rect x={14} y={104} width={172} height={110} rx={12} fill="#fff" stroke={LINE} />
      <rect x={28} y={120} width={120} height={8} rx={4} fill="#d3ddd5" />
      <rect x={28} y={136} width={90} height={8} rx={4} fill="#e3ebe4" />
      <rect x={28} y={176} width={144} height={26} rx={10} fill="#fff" stroke="#1f6f4a" strokeWidth={1.4} />
      <T x={100} y={192.5} s={9} w={700} c="#1f6f4a" a="middle">
        Copy link
      </T>
      <Ring x={100} y={189} rx={82} ry={20} />
    </>
  ),
  "safari-paste": () => (
    <>
      <Page bottom={244} />
      <Status />
      <IosSafariBottom />
      <rect x={40} y={216} width={80} height={24} rx={8} fill="#333" />
      <path d="M74 240 l6 6 l6 -6 z" fill="#333" />
      <T x={80} y={231.5} s={8.6} c="#fff" a="middle" w={600}>
        Paste and Go
      </T>
      <Ring x={80} y={228} rx={48} ry={17} />
    </>
  ),
  "inapp-ios-dots": () => (
    <>
      <Page top={54} />
      <Status />
      <InAppTop android={false} />
      <Ring x={182} y={37} rx={15} ry={13} />
    </>
  ),
  "inapp-ios-open": () => (
    <>
      <Page top={54} />
      <Status />
      <InAppTop android={false} />
      <rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,.25)" />
      <rect x={0} y={170} width={W} height={130} rx={14} fill="#fff" />
      <ListRows x={10} y={186} w={180} rows={[{ label: "Open in external browser" }, { label: "Copy link" }, { label: "Refresh" }, { label: "Report a problem", dim: true }]} />
      <Ring x={100} y={rowY(186, 0)} rx={92} ry={14} />
    </>
  ),
  "inapp-android-dots": () => (
    <>
      <Page top={54} />
      <Status />
      <InAppTop android />
      <AndroidNav />
      <Ring x={184} y={37} rx={13} ry={15} />
    </>
  ),
  "inapp-android-open": () => (
    <>
      <Page top={54} />
      <Status />
      <InAppTop android />
      <DropMenu x={76} y={26} w={120} rows={[{ label: "Refresh" }, { label: "Copy link" }, { label: "Open in Chrome" }, { label: "Report a problem", dim: true }]} />
      <AndroidNav />
      <Ring x={136} y={dropRowY(2, 26)} rx={64} ry={13} />
    </>
  ),
  "android-chrome-menu": () => (
    <>
      <Page top={52} />
      <Status />
      <ChromeTop />
      <AndroidNav />
      <Ring x={186} y={36} rx={12} ry={15} />
    </>
  ),
  "android-chrome-add": () => (
    <>
      <Page top={52} />
      <Status />
      <ChromeTop />
      <DropMenu
        rows={[
          { label: "New tab" },
          { label: "New Incognito tab" },
          { label: "History" },
          { label: "Downloads" },
          { label: "Bookmarks" },
          { label: "Share..." },
          { label: "Find in page" },
          { label: "Add to Home screen" },
          { label: "Desktop site", dim: true },
        ]}
      />
      <AndroidNav />
      <Ring x={139} y={dropRowY(7)} rx={62} ry={13} />
    </>
  ),
  "android-chrome-install": () => (
    <>
      <Page top={52} />
      <Status />
      <ChromeTop />
      <rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,.35)" />
      <rect x={18} y={92} width={164} height={118} rx={16} fill="#fff" />
      <T x={32} y={116} s={10.5} w={700}>
        Install app
      </T>
      <AppIcon x={32} y={128} s={30} />
      <T x={70} y={141} s={9} w={600}>
        RYVL RIVALS
      </T>
      <T x={70} y={153} s={7.4} c={GREY}>
        courtcallpb.vercel.app
      </T>
      <T x={112} y={192} s={9} w={600} c="#1a73e8" a="end">
        Cancel
      </T>
      <T x={164} y={192} s={9.5} w={800} c="#1a73e8" a="end">
        Install
      </T>
      <AndroidNav />
      <Ring x={150} y={189} rx={22} ry={13} />
    </>
  ),
  "android-home": () => <HomeScreen android />,
  "samsung-menu": () => (
    <>
      <Page top={52} bottom={256} />
      <Status />
      <rect x={0} y={20} width={W} height={32} fill="#fff" stroke={LINE} />
      <rect x={10} y={26} width={180} height={20} rx={10} fill="#eef0f3" />
      <T x={20} y={39.5} s={8}>
        courtcallpb.vercel.app
      </T>
      <SamsungBottom />
      <Ring x={178} y={276} rx={16} ry={15} />
    </>
  ),
  "samsung-add": () => (
    <>
      <Page top={52} />
      <Status />
      <rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,.25)" />
      <rect x={0} y={150} width={W} height={150} rx={16} fill="#fff" />
      {["Bookmarks", "Saved pages", "History", "Add page to", "Downloads", "Share", "Settings", "Dark mode"].map((label, i) => {
        const cx = 27 + (i % 4) * 47;
        const cy = 182 + Math.floor(i / 4) * 52;
        return (
          <g key={label}>
            <circle cx={cx} cy={cy} r={12} fill={label === "Add page to" ? "#e3f0ff" : "#f0f2f4"} />
            {label === "Add page to" && <path d={`M${cx} ${cy - 5} v10 M${cx - 5} ${cy} h10`} stroke={BLUE} strokeWidth={1.8} strokeLinecap="round" />}
            <T x={cx} y={cy + 23} s={6.8} a="middle">
              {label}
            </T>
          </g>
        );
      })}
      <Ring x={168} y={190} rx={24} ry={26} />
    </>
  ),
  "samsung-home": () => (
    <>
      <Page top={52} />
      <Status />
      <rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,.25)" />
      <rect x={0} y={170} width={W} height={130} rx={16} fill="#fff" />
      <T x={16} y={192} s={10} w={700}>
        Add page to
      </T>
      <ListRows x={10} y={204} w={180} rows={[{ label: "Bookmarks" }, { label: "Quick access" }, { label: "Home screen" }, { label: "Saved pages" }]} />
      <Ring x={100} y={rowY(204, 2)} rx={92} ry={14} />
    </>
  ),
  "firefox-menu": () => (
    <>
      <Page top={20} bottom={252} />
      <Status />
      <FirefoxBottom />
      <AndroidNav />
      <Ring x={186} y={269} rx={12} ry={15} />
    </>
  ),
  "firefox-add": () => (
    <>
      <Page top={20} bottom={252} />
      <Status />
      <FirefoxBottom />
      <DropMenu
        x={70}
        y={56}
        w={126}
        rows={[
          { label: "Bookmarks" },
          { label: "History" },
          { label: "Downloads" },
          { label: "Find in page" },
          { label: "Desktop site" },
          { label: "Add app to Home screen" },
          { label: "Save to collection", dim: true },
        ]}
      />
      <AndroidNav />
      <Ring x={133} y={dropRowY(5, 56)} rx={67} ry={13} />
    </>
  ),
  "android-other-menu": () => (
    <>
      <Page top={52} bottom={256} />
      <Status />
      <rect x={0} y={20} width={W} height={32} fill="#fff" stroke={LINE} />
      <rect x={10} y={26} width={160} height={20} rx={10} fill="#eef0f3" />
      <T x={20} y={39.5} s={8}>
        courtcallpb.vercel.app
      </T>
      <Dots x={186} y={36} v />
      <rect x={0} y={256} width={W} height={44} fill="#fafafa" stroke={LINE} />
      <Burger x={178} y={276} />
      <Ring x={186} y={36} rx={12} ry={15} n={1} />
      <Ring x={178} y={276} rx={16} ry={15} n={2} />
    </>
  ),
};

export function InstallPicture({ id, label }: { id: PicId; label: string }) {
  const clip = `ps${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <div className="pic-phone">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} fontFamily="-apple-system, system-ui, Roboto, sans-serif">
        <defs>
          <clipPath id={clip}>
            <rect x={0} y={0} width={W} height={H} rx={18} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clip})`}>
          <rect x={0} y={0} width={W} height={H} fill="#fff" />
          {DRAW[id]()}
        </g>
      </svg>
    </div>
  );
}
