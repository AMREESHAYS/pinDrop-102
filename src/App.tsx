import { useCallback, useEffect, useRef, useState } from "react";
import {
  destroyDrop,
  fetchDropByPin,
  fetchOwnerStatus,
  fillInbox,
  generatePin,
  isExpired,
  loadVault,
  openOwnInbox,
  parseHash,
  publishDrop,
  saveVault,
  unlockDrop,
  vaultSizeBytes,
  type Drop,
  type OpenVerdict,
} from "./lib/vault";
import { Keypad } from "./components/Keypad";
import { SealStation, type Incoming } from "./components/SealStation";
import { VaultList } from "./components/VaultList";
import { OpenedModal } from "./components/OpenedModal";
import { UnlockModal } from "./components/UnlockModal";
import { About, REPORT_URL } from "./components/About";
import { Reveal, ToastHost, type Toast, type ToastKind } from "./components/ui";
import {
  IconCloud,
  IconFlame,
  IconGlobe,
  IconKey,
  IconLock,
  IconShare,
  IconShield,
  IconTerminal,
  IconUnlock,
  IconVaultDoor,
  IconZap,
} from "./components/icons";

/** Collect what sw.js stashed from the OS share sheet, once, then clear it. */
async function takeShared(): Promise<Incoming | null> {
  if (!("caches" in window)) return null;
  const cache = await caches.open("pindrop-share");
  const meta = await cache.match("/shared/meta");
  if (!meta) return null;
  const { text, count } = (await meta.json()) as { text: string; count: number };
  const files: File[] = [];
  for (let i = 0; i < count; i++) {
    const r = await cache.match(`/shared/file/${i}`);
    if (!r) continue;
    const name = decodeURIComponent(r.headers.get("X-Name") || `shared-${i}`);
    files.push(new File([await r.blob()], name, { type: r.headers.get("Content-Type") || "" }));
  }
  await caches.delete("pindrop-share");
  return { files, text: text || "" };
}

const DRIFT_DIGITS = [
  { ch: "4", left: "6%", top: "18%", delay: "0s", dur: "13s", cls: "text-gold/12" },
  { ch: "0", left: "14%", top: "72%", delay: "1.2s", dur: "16s", cls: "text-mint/10" },
  { ch: "7", left: "28%", top: "34%", delay: "2.4s", dur: "12s", cls: "text-fern/15" },
  { ch: "2", left: "47%", top: "12%", delay: "0.8s", dur: "15s", cls: "text-gold/10" },
  { ch: "9", left: "62%", top: "80%", delay: "3.1s", dur: "14s", cls: "text-mint/10" },
  { ch: "5", left: "74%", top: "26%", delay: "1.8s", dur: "17s", cls: "text-gold/12" },
  { ch: "1", left: "88%", top: "58%", delay: "0.4s", dur: "13s", cls: "text-fern/15" },
  { ch: "8", left: "94%", top: "14%", delay: "2.9s", dur: "15s", cls: "text-mint/10" },
  { ch: "3", left: "38%", top: "88%", delay: "1.5s", dur: "12s", cls: "text-gold/10" },
];

export default function App() {
  const [drops, setDrops] = useState<Drop[]>(() => loadVault());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sealed, setSealed] = useState<Drop | null>(null);
  const [opened, setOpened] = useState<{ drop: Drop; burned: boolean; via?: "local" | "cloud" } | null>(null);
  const [autoPin, setAutoPin] = useState<string | null>(null);
  const [autoNonce, setAutoNonce] = useState(0);
  /** someone else's inbox PIN we're about to send into */
  const [inboxTarget, setInboxTarget] = useState<{ pin: string; title: string } | null>(null);
  /** a password-locked PIN waiting for its password */
  const [locked, setLocked] = useState<{ pin: string; salt: string } | null>(null);
  const [shared, setShared] = useState<Incoming | null>(null);
  const [about, setAbout] = useState(() => window.location.hash === "#/about");

  useEffect(() => {
    const sync = () => {
      const on = window.location.hash === "#/about";
      setAbout(on);
      if (on) window.scrollTo(0, 0);
      // Coming back from About, an anchor like #seal only exists after the next render.
      else if (/^#[a-z]+$/.test(window.location.hash))
        window.setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView(), 50);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  /* ------- arrived via the OS share sheet (installed app) ------- */
  useEffect(() => {
    if (window.location.hash !== "#/share") return;
    history.replaceState(null, "", window.location.pathname);
    void takeShared().then((got) => {
      if (!got) return;
      setShared(got);
      document.getElementById("seal")?.scrollIntoView({ behavior: "smooth" });
    });
  }, []);

  const dropsRef = useRef(drops);
  useEffect(() => {
    dropsRef.current = drops;
  }, [drops]);

  const toast = useCallback((kind: ToastKind, msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, kind, msg }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const persist = useCallback(
    (next: Drop[]): boolean => {
      if (!saveVault(next)) {
        toast("error", "This browser's storage is full — delete an old drop and try again.");
        return false;
      }
      setDrops(next);
      return true;
    },
    [toast]
  );

  /* ------- share-link routing: #/d/pin ------- */
  useEffect(() => {
    const handle = () => {
      const pin = parseHash(window.location.hash);
      if (!pin) return;
      setAutoPin(pin);
      setAutoNonce((n) => n + 1);
      document.getElementById("terminal")?.scrollIntoView({ behavior: "smooth" });
    };
    handle();
    window.addEventListener("hashchange", handle);
    return () => window.removeEventListener("hashchange", handle);
  }, []);

  /* ------- seal: publish to cloud vault + shelve locally ------- */
  const handleSeal = useCallback(
    async (draft: Drop, password?: string): Promise<Drop | null> => {
      if (inboxTarget) {
        try {
          await fillInbox(inboxTarget.pin, draft);
        } catch (e) {
          const why = String(e);
          toast(
            "error",
            why.includes("409")
              ? "That inbox already got its delivery — ask for a new PIN."
              : why.includes("410")
              ? "That inbox expired before you sent."
              : why.includes("429")
              ? "Too many attempts from this network — try again in a few minutes."
              : "Couldn't deliver — can't reach PinDrop. Check your connection."
          );
          return null;
        }
        toast("success", `Delivered to inbox ••${inboxTarget.pin.slice(-4)}. Only its owner can open it now.`);
        setInboxTarget(null);
        return draft;
      }
      let drop = draft;
      try {
        // The vault refuses a taken PIN outright; mint another and retry.
        for (let tries = 0; ; tries++) {
          if (dropsRef.current.some((d) => d.pin === drop.pin)) {
            drop = { ...drop, pin: generatePin() };
            continue;
          }
          try {
            const { owner, expiresAt } = await publishDrop(drop, password);
            drop = { ...drop, owner, expiresAt, locked: !!password || undefined, remote: { bucket: "global" } };
            break;
          } catch (e) {
            if (String(e).includes("taken") && tries < 5) drop = { ...drop, pin: generatePin() };
            else throw e;
          }
        }
      } catch (e) {
        // Nothing was published, so there is no PIN to show; the form keeps its content for a retry.
        toast(
          "error",
          String(e).includes("429")
            ? "Too many attempts from this network — nothing was sent. Try again in a few minutes."
            : "Couldn't reach PinDrop — nothing was sent. Check your connection and press Send again."
        );
        return null;
      }
      if (!persist([drop, ...dropsRef.current])) return null;
      setSealed(drop);
      toast("success", `Sent. PIN ${drop.pin} now works on any device.`);
      return drop;
    },
    [inboxTarget, persist, toast]
  );

  /* ------- open: local shelf first (owner preview), then the cloud vault ------- */
  const attemptOpen = useCallback(
    async (pin: string): Promise<OpenVerdict> => {
      const drops = dropsRef.current;
      const local = drops.find((d) => d.pin === pin);
      if (local) {
        if (isExpired(local)) {
          persist(drops.filter((d) => d.id !== local.id));
          void destroyDrop(local);
          toast("info", "That drop expired and was deleted.");
          return { status: "expired" };
        }
        if (local.type === "inbox") {
          toast("info", "That's your own inbox — still waiting for someone to send into it.");
          return { status: "inbox", title: local.title };
        }
        // Your own drop on your own device is a preview: it neither counts
        // as an open nor burns the PIN for the person you sent it to.
        setOpened({ drop: local, burned: false, via: "local" });
        return { status: "ok", drop: local, burned: false, via: "local" };
      }
      const res = await fetchDropByPin(pin);
      if (res === "offline") return { status: "offline" };
      if (res === "none") return { status: "unknown" };
      if (res === "limited") return { status: "limited" };
      if (res === "filled") return { status: "filled" };
      if (res === "expired") {
        toast("info", "That drop has expired.");
        return { status: "expired" };
      }
      if ("needsPassword" in res) {
        setLocked({ pin, salt: res.needsPassword.salt });
        return { status: "locked" };
      }
      if ("inbox" in res) {
        setInboxTarget(res.inbox);
        toast("info", `PIN ••${pin.slice(-4)} is an inbox — whatever you send next goes straight to its owner.`);
        document.getElementById("seal")?.scrollIntoView({ behavior: "smooth" });
        return { status: "inbox", title: res.inbox.title };
      }
      setOpened({ drop: res.drop, burned: res.burned, via: "cloud" });
      return { status: "ok", drop: res.drop, burned: res.burned, via: "cloud" };
    },
    [persist, toast]
  );

  const handleUnlock = useCallback(
    async (password: string): Promise<string | null> => {
      if (!locked) return null;
      const res = await unlockDrop(locked.pin, locked.salt, password);
      if (typeof res === "object" && "drop" in res) {
        setLocked(null);
        setOpened({ drop: res.drop, burned: res.burned, via: "cloud" });
        return null;
      }
      if (typeof res === "object" && "needsPassword" in res) return "Wrong password — that counted as a wrong guess.";
      if (res === "limited") return "Too many wrong tries from this network — wait 10 minutes.";
      if (res === "offline") return "Can't reach PinDrop — check your connection.";
      if (res === "corrupt") return "The password was right but the drop is damaged — it can't be decrypted.";
      setLocked(null);
      toast("info", "That drop is gone — opened already, expired or deleted.");
      return null;
    },
    [locked, toast]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const target = dropsRef.current.find((d) => d.id === id);
      // Keep the owner token until the vault confirms, or a failed shred leaves a live drop nobody can kill.
      if (target && !(await destroyDrop(target))) {
        toast("error", "Couldn't delete it — PinDrop didn't answer. Try again.");
        return;
      }
      persist(dropsRef.current.filter((d) => d.id !== id));
      if (sealed?.id === id) setSealed(null);
      toast("info", "Drop deleted — its PIN no longer works anywhere.");
    },
    [persist, sealed, toast]
  );

  /* ------- owner status: who opened what, what arrived, which drops are gone ------- */
  useEffect(() => {
    let running = false;
    const check = async (inboxesOnly = false) => {
      if (running) return;
      running = true;
      try {
        const mine = dropsRef.current.filter(
          (d) => d.remote && d.owner && !isExpired(d) && (!inboxesOnly || d.type === "inbox")
        );
        if (mine.length === 0) return;
        let next = dropsRef.current;
        // One at a time: parallel calls from one IP fight over the same guess counter.
        for (const d of mine) {
          const st = await fetchOwnerStatus(d);
          if (st === "offline") continue;
          if (st === "gone") {
            next = next.filter((x) => x.id !== d.id);
            toast("info", `Drop ••${d.pin.slice(-4)} is gone — open limit reached, expired or deleted.`);
          } else if (d.type === "inbox") {
            if (!st.filled) continue;
            const arrived = await openOwnInbox(d);
            if (!arrived) continue;
            next = next.map((x) => (x.id === d.id ? arrived : x));
            toast("success", `Something arrived in your inbox ••${d.pin.slice(-4)} — open it under Your drops.`);
          } else if (st.opens !== d.opens) {
            next = next.map((x) => (x.id === d.id ? { ...x, opens: st.opens, expiresAt: st.expiresAt } : x));
            toast("success", `Drop ••${d.pin.slice(-4)} was opened (${st.opens}×).`);
          }
        }
        if (next !== dropsRef.current) persist(next);
      } finally {
        running = false;
      }
    };
    void check();
    // Each check costs the vault a request per drop: re-check when the tab comes
    // back, and poll only while an inbox of ours is open and waiting.
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      const waiting = dropsRef.current.some((d) => d.type === "inbox" && d.owner && !isExpired(d));
      if (waiting && document.visibilityState === "visible") void check(true);
    }, 10_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [persist, toast]);

  const ownerOpen = useCallback(
    (drop: Drop) => {
      void attemptOpen(drop.pin).then((v) => {
        if (v.status === "expired" || v.status === "unknown" || v.status === "offline") {
          toast("error", "That drop can't be opened anymore.");
        }
      });
    },
    [attemptOpen, toast]
  );

  const sizeKb = (vaultSizeBytes(drops) / 1024).toFixed(1);

  return (
    <div className="app-shell relative font-body text-fog">
      <div className="noise-overlay" />

      {/* ambient glows + drifting digits */}
      <div className="ambient pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-gold/[0.07] blur-[110px]" />
        <div className="absolute -right-32 top-1/3 h-[28rem] w-[28rem] rounded-full bg-mint/[0.05] blur-[100px]" />
        <div className="absolute bottom-0 left-1/4 h-[22rem] w-[22rem] rounded-full bg-fern/[0.06] blur-[90px]" />
        {DRIFT_DIGITS.map((d, i) => (
          <span
            key={i}
            className={`animate-drift absolute font-mono text-7xl font-bold ${d.cls}`}
            style={{ left: d.left, top: d.top, animationDelay: d.delay, animationDuration: d.dur }}
          >
            {d.ch}
          </span>
        ))}
      </div>

      {/* ================= header ================= */}
      <header className="app-header sticky top-0 z-[100] border-b border-line/80 bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a href="#terminal" className="group flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gold text-ink shadow-[0_0_24px_-4px_rgba(233,180,76,0.6)] transition-transform group-hover:-rotate-6">
              <IconLock width={19} height={19} strokeWidth={2.1} />
            </span>
            <span className="font-display text-xl font-extrabold tracking-tight text-fog">
              Pin<span className="text-gold">Drop</span>
            </span>
          </a>
          <nav className="hidden items-center gap-1 font-mono text-[11px] font-semibold tracking-[0.16em] text-sage sm:flex">
            <a href="#terminal" className="rounded-md px-3 py-2 transition-colors hover:bg-moss hover:text-brass">OPEN</a>
            <a href="#seal" className="rounded-md px-3 py-2 transition-colors hover:bg-moss hover:text-brass">SEND</a>
            <a href="#vault" className="rounded-md px-3 py-2 transition-colors hover:bg-moss hover:text-brass">
              YOUR DROPS{drops.length > 0 && <span className="ml-1.5 rounded-full bg-gold/20 px-1.5 py-0.5 text-[10px] text-brass">{drops.length}</span>}
            </a>
          </nav>
          <span className="hidden items-center gap-1.5 rounded-full border border-mint/30 bg-mint/10 px-3 py-1.5 font-mono text-[10px] font-semibold tracking-[0.14em] text-mint md:flex">
            <IconGlobe width={12} height={12} />
            NO ACCOUNT · WORKS ANYWHERE
          </span>
        </div>
      </header>

      {about ? (
        <main className="relative z-10">
          <About />
        </main>
      ) : (
      <main className="relative z-10">
        {/* ================= terminal ================= */}
        <section id="terminal" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16 pt-10 sm:px-6 sm:pt-16">
          <div className="grid items-start gap-10 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12">
            {/* min-w-0: the w-max ticker would otherwise stretch this column and push the keypad off-screen */}
            <div className="min-w-0">
              <Reveal>
                <p className="flex items-center gap-2.5 font-mono text-[11px] font-semibold tracking-[0.28em] text-gold">
                  <IconTerminal width={15} height={15} />
                  PINDROP // SEND WITH A 6-DIGIT PIN
                </p>
                <h1 className="mt-4 font-display text-[2.6rem] font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-[4.2rem]">
                  Send anything.
                  <br />
                  Share <span className="text-outline-gold">six digits.</span>
                </h1>
              </Reveal>
              <Reveal delay={120}>
                <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-sage sm:text-lg">
                  Notes, links and files — put them in and get a <strong className="font-semibold text-fog">6-digit PIN</strong>. Whoever
                  types that PIN on PinDrop, on any device, gets them. No account needed. Every drop expires within 7 days, can be
                  limited to one open, and wrong guesses get locked out.
                </p>
              </Reveal>

              <Reveal delay={200}>
                <div className="mt-8 grid gap-3 sm:max-w-md sm:grid-cols-2">
                  <a
                    href="#seal"
                    className="flex items-center justify-center gap-2.5 rounded-xl bg-gold px-5 py-4 font-display text-lg font-extrabold text-ink shadow-[0_10px_30px_-10px_rgba(233,180,76,0.55)] transition-transform hover:-translate-y-0.5"
                  >
                    <IconLock width={20} height={20} /> Send something
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("pin-input")?.focus({ preventScroll: true });
                      document.getElementById("open")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className="flex items-center justify-center gap-2.5 rounded-xl border border-gold/60 bg-gold/10 px-5 py-4 font-display text-lg font-extrabold text-brass transition-transform hover:-translate-y-0.5"
                  >
                    <IconKey width={20} height={20} /> I have a PIN
                  </button>
                </div>
              </Reveal>
            </div>

            <Reveal delay={160} className="lg:sticky lg:top-24">
              <div id="open" className="scroll-mt-20" />
              <Keypad onAttempt={attemptOpen} autoPin={autoPin} autoNonce={autoNonce} />
              <p className="mt-4 flex items-start gap-2.5 px-2 text-sm leading-relaxed text-sage">
                <span className="mt-0.5 shrink-0 text-gold">
                  <IconKey width={16} height={16} />
                </span>
                Got a PIN from someone? Type it here. A share link or QR code fills it in for you — then tap Open.
              </p>
            </Reveal>
          </div>
        </section>

        {/* ================= seal ================= */}
        <section id="seal" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
          <Reveal className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] font-semibold tracking-[0.28em] text-gold">SEND</p>
              <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-5xl">
                Send something
              </h2>
            </div>
            <p className="max-w-[40ch] text-sm leading-relaxed text-sage">
              Pick what to send, choose when it expires and how many times it can be opened, then press
              Send. You get a PIN to give to the other person.
            </p>
          </Reveal>
          <Reveal delay={120}>
            <SealStation
              takenPins={new Set(drops.map((d) => d.pin))}
              seal={handleSeal}
              onError={(m) => toast("error", m)}
              sealed={sealed}
              onDismissReceipt={() => setSealed(null)}
              inboxTarget={inboxTarget}
              onCancelInbox={() => setInboxTarget(null)}
              shared={shared}
            />
          </Reveal>
        </section>

        {/* ================= vault ================= */}
        <section id="vault" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
          <Reveal className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.28em] text-gold">
                <IconVaultDoor width={15} height={15} /> YOUR DROPS
              </p>
              <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-5xl">
                What you've sent from this browser
              </h2>
            </div>
            <span className="rounded-full border border-line bg-pine px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.16em] text-sage">
              {drops.length} DROP{drops.length === 1 ? "" : "S"} · {sizeKb}KB ON DEVICE
            </span>
          </Reveal>
          <VaultList drops={drops} onOpen={ownerOpen} onDelete={handleDelete} />
        </section>

        {/* ================= how it works ================= */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <Reveal className="mb-10">
            <p className="font-mono text-[11px] font-semibold tracking-[0.28em] text-gold">HOW IT WORKS</p>
            <h2 className="mt-2 max-w-[26ch] font-display text-3xl font-extrabold tracking-tight sm:text-5xl">
              Three steps, any distance
            </h2>
          </Reveal>
          <div className="divide-y divide-line border-y border-line">
            {[
              {
                n: "01",
                icon: <IconLock width={22} height={22} />,
                title: "Send it",
                body: "Write a note, paste a link, or add files. PinDrop picks a random 6-digit PIN, uploads the files to a free file host, and saves the drop under that PIN. You choose when it expires (1 hour to 7 days) and how many times it can be opened — once means the PIN stops working after the first open.",
                offset: "lg:pl-0",
              },
              {
                n: "02",
                icon: <IconShare width={22} height={22} />,
                title: "Share the digits",
                body: "Say them, text them, write them on a napkin, or send the share link or QR code. Nothing has to be set up on the other end.",
                offset: "lg:pl-16",
              },
              {
                n: "03",
                icon: <IconUnlock width={22} height={22} />,
                title: "They open it",
                body: "They go to PinDrop, type the six digits, and get the note, the link or the files — on any device, anywhere. A wrong PIN just shows an error; too many wrong PINs from one network get locked out for a while.",
                offset: "lg:pl-32",
              },
            ].map((row, i) => (
              <Reveal key={row.n} delay={i * 130}>
                <div className={`group flex flex-col gap-5 py-8 transition-colors hover:bg-pine/50 sm:flex-row sm:items-start sm:gap-8 ${row.offset}`}>
                  <span className="font-mono text-5xl font-bold text-line transition-colors group-hover:text-gold sm:text-6xl">
                    {row.n}
                  </span>
                  <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-line bg-moss text-gold transition-transform group-hover:-rotate-6 group-hover:border-gold/50">
                      {row.icon}
                    </span>
                    <div>
                      <h3 className="font-display text-2xl font-bold text-fog">{row.title}</h3>
                      <p className="mt-2 max-w-[62ch] leading-relaxed text-sage">{row.body}</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ================= why strip ================= */}
        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                icon: <IconZap width={18} height={18} />,
                t: "No account",
                b: "Nothing to sign up for on either end. Drops you send are remembered in this browser, so you can check on them or delete them.",
              },
              {
                icon: <IconCloud width={18} height={18} />,
                t: "Any device",
                b: "The PIN works in any browser, on any phone or computer. No app to install.",
              },
              {
                icon: <IconFlame width={18} height={18} />,
                t: "Expiry and open limits",
                b: "Every drop expires, and you can limit how many times it opens. PinDrop's server counts the opens, so they can't be skipped by changing the page.",
              },
            ].map((c, i) => (
              <Reveal key={c.t} delay={i * 110} as="article">
                <div className="card-lift h-full rounded-xl border border-line bg-pine p-5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gold/12 text-gold">{c.icon}</span>
                  <h3 className="mt-3.5 font-display text-lg font-bold text-fog">{c.t}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-sage">{c.b}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      </main>

      )}

      {/* ================= footer ================= */}
      <footer className="relative z-10 border-t border-line bg-pine/60">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold text-ink">
                <IconLock width={16} height={16} strokeWidth={2.1} />
              </span>
              <span className="font-display text-lg font-extrabold text-fog">
                Pin<span className="text-gold">Drop</span>
              </span>
            </div>
            <p className="mt-3 max-w-[60ch] font-mono text-[10px] leading-relaxed tracking-[0.06em] text-fern">
              HOW IT WORKS, HONESTLY: DROPS LIVE IN PINDROP'S STORE UNDER YOUR 6-DIGIT PIN — READABLE BY ANYONE
              WHO KNOWS IT, AND NOT ENCRYPTED UNLESS YOU ADD A PASSWORD. WRONG GUESSES ARE LOCKED OUT PER NETWORK
              AND EVERY DROP EXPIRES WITHIN 7 DAYS, BUT SIX DIGITS IS STILL ONLY A MILLION COMBINATIONS. FILES GO
              TO FREE THIRD-PARTY RELAYS (TMPFILES / LITTERBOX) THAT CAN SEE THEM, PASSWORD OR NOT.
              DON'T DROP REAL SECRETS.
            </p>
            <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <a href="#/about" className="text-sage underline-offset-4 hover:text-brass hover:underline">
                About, terms and privacy
              </a>
              <a href={REPORT_URL} target="_blank" rel="noopener noreferrer" className="text-sage underline-offset-4 hover:text-brass hover:underline">
                Report abuse
              </a>
            </p>
          </div>
          <a
            href="#terminal"
            className="flex items-center gap-2 rounded-lg border border-line px-4 py-2.5 font-mono text-[11px] font-semibold tracking-[0.16em] text-sage transition-colors hover:border-gold/50 hover:text-brass"
          >
            <IconShield width={14} height={14} />
            BACK TO THE TOP ↑
          </a>
        </div>
      </footer>

      {locked && <UnlockModal pin={locked.pin} onUnlock={handleUnlock} onClose={() => setLocked(null)} />}
      {opened && (
        <OpenedModal drop={opened.drop} burned={opened.burned} via={opened.via} onClose={() => setOpened(null)} />
      )}
      <ToastHost toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
