import type { ReactNode } from "react";

const REPO = "https://github.com/AMREESHAYS/pinDrop-102";

/** Reports go to public GitHub issues (no email address is published). */
export const REPORT_URL =
  `${REPO}/issues/new?` +
  new URLSearchParams({
    title: "Abuse report",
    body: [
      "PIN of the drop:",
      "",
      "What's wrong with it:",
      "",
      "---",
      "Issues are public: until the drop is taken down, anyone reading this could use the PIN. " +
        "Don't paste the drop's content or file links here.",
      "For child sexual abuse material, also report it to NCMEC's CyberTipline " +
        "(https://www.missingkids.org/gethelpnow/cybertipline) or to the police where you live.",
    ].join("\n"),
  }).toString();

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-brass underline underline-offset-2 hover:text-gold">
    {children}
  </a>
);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-extrabold tracking-tight text-fog">{title}</h2>
      <div className="mt-3 space-y-3 text-base leading-relaxed text-sage">{children}</div>
    </section>
  );
}

/** About, terms and privacy in one page, at #/about. Every claim here must match the code. */
export function About() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-6 sm:pt-16">
      <a href="#" className="font-mono text-[11px] font-bold tracking-[0.2em] text-sage hover:text-brass">
        ← BACK TO PINDROP
      </a>
      <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">About, terms and privacy</h1>

      <Section title="Who runs PinDrop">
        <p>
          PinDrop is a hobby project by <A href="https://github.com/AMREESHAYS">AMREESHAYS</A>, not a company. The source
          code is public on <A href={REPO}>GitHub</A> under the MIT license. It's hosted on Netlify.
        </p>
      </Section>

      <Section title="Rules">
        <ul className="list-disc space-y-2 pl-5">
          <li>Don't use PinDrop for anything illegal, for malware or phishing, to harass anyone, or to share other people's private information.</li>
          <li>Drops that break these rules can be taken down at any time, without notice.</li>
          <li>
            PinDrop is free and comes with no guarantee. A drop can fail to send, expire, or lose its files (they live on
            third-party hosts, below). Don't use it for anything you can't afford to lose or that must stay secret.
          </li>
        </ul>
      </Section>

      <Section title="What PinDrop stores, and for how long">
        <p>
          <strong className="text-fog">Your drop.</strong> One record per PIN on Netlify's storage: the type, the label,
          the note text or link, and for files their names, sizes and links. Also when it expires, its open limit and
          how often it was opened, and a scrambled (hashed) copy of the secret that lets the sender manage it. With a
          password, the note, link, label and file details are stored only in encrypted form.
        </p>
        <p>
          A drop is removed when it expires: when someone next uses that PIN, or by a cleanup job scheduled to run daily.
          The sender can delete it earlier. When a drop reaches its open limit, its content is removed right away; a
          small marker without the content stays until the drop would have expired.
        </p>
        <p>
          <strong className="text-fog">Files</strong> never go to PinDrop. Your browser uploads them straight to{" "}
          <A href="https://tmpfiles.org/">tmpfiles.org</A> (up to 100 MB) or litterbox from{" "}
          <A href="https://catbox.moe/">catbox.moe</A> (up to 1 GB), which can read them and follow their own rules.
          PinDrop asks them to keep files for 48 or 72 hours but can't delete them, and anyone who has a file's link can
          download it until the host deletes it.
        </p>
        <p>
          <strong className="text-fog">Your IP address.</strong> To limit PIN guessing and spam, PinDrop counts wrong
          PINs and new drops per IP address (for IPv6, per /64 network), and wrong PINs per IPv6 /48 network and across
          the whole site. Each counter is stored under that address (the site-wide one under no address) and removed by
          the cleanup job once its 10-minute or 1-hour window has passed.
        </p>
        <p>
          <strong className="text-fog">Taken-down drops.</strong> When a drop is taken down for abuse, a copy of its
          record is kept so it can be passed on to the authorities if needed. That copy isn't deleted
          automatically; it stays until PinDrop's operator deletes it by hand.
        </p>
        <p>
          <strong className="text-fog">In your browser.</strong> Drops you send are saved in this browser's local storage
          (including their content, unencrypted even when you set a password, and the secret to manage them) until you
          delete them, try to open one after it has expired, or PinDrop reports it gone. Files shared to PinDrop from a
          phone's share menu wait in the browser's cache only until the page picks them up.
        </p>
        <p>
          <strong className="text-fog">Who else sees your visit.</strong> Netlify hosts the site and handles every
          request (<A href="https://www.netlify.com/privacy/">Netlify's privacy policy</A>). Fonts are served by PinDrop
          itself, not by Google. Sending or opening a drop with files connects your browser to the file host, which
          sees your IP address. PinDrop sets no cookies and has no ads or analytics.
        </p>
      </Section>

      <Section title="Report abuse">
        <p>
          To report a drop, <A href={REPORT_URL}>open a report on GitHub</A> (you need a free GitHub account) and give its
          PIN. Reports there are public, so don't paste the drop's content or file links. To get a file removed from
          tmpfiles or litterbox, contact that host as well.
        </p>
        <p>
          For child sexual abuse material, also report it to{" "}
          <A href="https://www.missingkids.org/gethelpnow/cybertipline">NCMEC's CyberTipline</A> or to the police where
          you live.
        </p>
      </Section>
    </article>
  );
}
