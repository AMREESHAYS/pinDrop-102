<div align="center">

# PinDrop

### Seal a note, link or files behind six digits.

Drop something in, get a 6‑digit PIN. Whoever types the PIN on PinDrop opens it. No accounts.

[![Live](https://img.shields.io/badge/live-pindrop--102.netlify.app-E9B44C?style=for-the-badge)](https://pindrop-102.netlify.app/)
[![React](https://img.shields.io/badge/React-18-7BC896?style=for-the-badge&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev)

</div>

---

## What it does

1. **Seal**: write a note, paste a link, or add files.
2. **Share the digits**: say them, text them, or send the share link or QR code.
3. **Open**: the other person types the six digits on PinDrop and gets the drop.

---

## Features

| | |
|---|---|
| **6‑digit PINs** | Generated with `crypto.getRandomValues`; the vault refuses a PIN that is already taken |
| **Notes, links, files** | Notes up to 12 000 characters, http/https links, or up to 500 files per drop, each up to 1 GB |
| **Receive mode** | Open an inbox PIN; someone else sends into it once, and after that only you can open it |
| **Share link and QR code** | Both fill in the PIN; the drop opens only when the receiver taps Open, so a link preview or in‑app browser can't use up a one‑open drop |
| **Password lock** | Optional. The drop is encrypted in your browser (PBKDF2‑SHA256, 600 000 iterations, then AES‑GCM); the vault stores the content only as ciphertext (the sender's own browser keeps a readable copy). File bytes are not encrypted (see Security) |
| **Fuse** | Every drop expires: 1 hour, 24 hours (default) or 7 days |
| **Open limits** | Burn after 1 open, or stop after 5 or 25 opens, counted by the server |
| **Owner status** | Drops you sealed update their open count, drop off your list once used up or deleted (expired ones stay, marked EXPIRED, until you delete them), and pull in what arrives in your inbox |
| **Guess lockout** | 20 wrong PINs per network (per /64 on IPv6) per 10 minutes, 100 per IPv6 /48, and 500 across the whole site, then refused until the 10-minute window ends; a used-up or expired PIN counts as a wrong one; at most 20 new drops per network per hour. The vault refuses requests that lack the `X-PinDrop: 1` header PinDrop's page sends, so other websites can't make their visitors' browsers guess |
| **Programs refused** | Programs, scripts, installers, disk images, macro documents and web pages (`.exe`, `.bat`, `.ps1`, `.js`, `.apk`, `.dmg`, `.iso`, `.docm`, `.html`, `.svg` and similar) and files that start like a program are not uploaded. The server also refuses those names, except in password-locked drops, whose file names it can't read. Archives such as `.zip` are not checked inside |
| **Paste** | Paste a file, screenshot, link or text anywhere on the page; a pasted 6‑digit PIN goes to the PIN box |
| **Cancel** | An upload can be cancelled, and the browser asks before you leave the page mid‑upload |
| **About and reporting** | An About, terms and privacy page (`#/about`) says what is stored and for how long; Report links open a GitHub issue |
| **Web app manifest** | Includes a share target, so browsers that support installing web apps and the Web Share Target API can offer PinDrop in the share sheet |

---

## How it works

```
Browser ── drop record ──►  Netlify Function (vault.mjs)  ──►  Netlify Blobs, one record per PIN
   │
   └────── file bytes ────►  tmpfiles.org (≤100 MB) or litterbox.catbox.moe (≤1 GB)
```

- **The vault** (`netlify/functions/vault.mjs`) stores one small JSON record per PIN in Netlify Blobs: type, title, fuse, and the note, link or file URLs. Never file bytes. Sealing is create‑only and returns an owner token, of which only a hash is stored; only that token can check on or shred a drop. Opens, burn‑after‑read and open limits are counted in a compare‑and‑swap, so two readers can't both get the last open. Each request is charged one guess before the lookup and refunded unless it was a wrong guess.
- **Expiry.** Blobs have no expiry of their own, so the vault checks the fuse on every read, a new drop can take over an expired PIN, and `netlify/functions/cleanup.mjs` is scheduled daily in `netlify.toml` to delete expired records.
- **Files** are uploaded from the browser straight to two free third‑party relays: tmpfiles.org for files up to 100 MB (asked to keep them 48 hours), otherwise litterbox.catbox.moe (up to 1 GB, asked for 72 hours). A drop's fuse is cut to that time. An interrupted upload starts over.

---

## Quick start

```bash
git clone https://github.com/AMREESHAYS/pinDrop-102.git
cd pinDrop-102
npm install
npm run dev
```

Open <http://localhost:3000>. For the vault locally, run `npm run dev:functions` alongside; it serves the functions on the port Vite proxies to, with a local Blobs store in `.netlify/dev-blobs`.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on port 3000 |
| `npm run build` | Production build into `dist/` |
| `npm run dev:functions` | Local functions + Blobs on port 9101 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Test suite |
| `npm run pack` | Builds a drag‑and‑drop deploy bundle, `pinDrop-102.zip` |

---

## Deploying

Either connect this repository to Netlify (`netlify.toml` sets the build command, publish directory and functions), or run `npm run pack` and drop the resulting `pinDrop-102.zip` onto **Netlify → your site → Deploys**. The pack script bundles the functions with their dependencies, because drag‑and‑drop deploys don't run `npm install`.

Optional: set `ADMIN_TOKEN` (32+ random characters, e.g. `openssl rand -hex 32`) in Netlify's environment variables to enable takedowns. A takedown deletes any PIN and keeps a copy of its record in the `pindrop-held` Blobs store:

```bash
curl -X DELETE -H "X-Admin-Token: <your token>" https://<your-site>/.netlify/functions/vault/<pin>
```

---

## Testing

```bash
npm test
```

54 tests, run with Node's built‑in test runner; the vault tests use an in‑memory stand‑in for Netlify Blobs. They cover owner tokens, create‑only sealing, burn and open limits under concurrent readers, the guess lockout (including parallel, IPv6 /64 and /48, and site-wide guessing, and used-up PINs costing a guess), refusing requests without PinDrop's header, create limits, PIN reclaim and the daily sweep, field and file‑URL validation, fuses, inboxes, password locks, admin takedown, and the browser‑side drop model.

---

## Security

- **Without a password, the PIN is the only lock.** Six digits is a million combinations. The guess lockout is per network, with wider limits per IPv6 /48 and across the whole site. Someone with many networks can still try more than one network can, until the site-wide limit stops everyone, them included, for the rest of the 10 minutes; that also means a determined guesser can keep PinDrop from opening drops for everyone. Every drop expiring within 7 days limits how long they have. Don't use it for real secrets.
- **A password locks the drop record, not the file bytes.** Note text, links, titles and file names and URLs are encrypted in the browser. The files themselves sit unencrypted on the relay, so the relay can read them. Lose the password and the drop can't be opened.
- **The relays are third parties.** PinDrop doesn't run tmpfiles or litterbox. Whether they keep a file for the requested time, delete it sooner, or go down is up to them.
- **Burn and shred remove the PIN, not the file.** Anyone who already opened the drop has the file URLs, which keep working until the relay deletes the file.

---

## License

[MIT](LICENSE)

---

## Tech

React 18 · TypeScript · Vite 6 · Tailwind CSS 4 · Netlify Functions · Netlify Blobs

<div align="center">

**[Try it →](https://pindrop-102.netlify.app/)**

</div>
