// Client-side drop model. Reads the esbuild-transpiled copy of vault.ts that
// `npm test` writes first — this Node build has no TypeScript support.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as V from "./.test-build/vault.js";
const { dropFiles, totalBytes } = V;

const mk = (payload) => ({ payload });

test("reads the file list", () => {
  const files = [{ name: "a", size: 1 }, { name: "b", size: 2 }];
  assert.deepEqual(dropFiles(mk({ files })), files);
  assert.equal(totalBytes(files), 3);
});

test("falls back to a legacy single-file record", () => {
  const file = { name: "old", size: 9 };
  assert.deepEqual(dropFiles(mk({ file })), [file]);
});

test("prefers the list when a record somehow has both", () => {
  const files = [{ name: "new", size: 1 }];
  assert.deepEqual(dropFiles(mk({ files, file: { name: "old", size: 9 } })), files);
});

test("returns nothing for a note", () => {
  assert.deepEqual(dropFiles(mk({ text: "hi" })), []);
  assert.deepEqual(dropFiles(mk({ files: [] })), []);
  assert.equal(totalBytes([]), 0);
});

/* ---- relay routing: which host a file goes to, and how it comes back ---- */

const { RELAY_MAX, SMALL_FILE_MAX, BLOB_DOWNLOAD_MAX, safeFile, parseHash, pinFromText, BLOCKED_EXT, isProgram } = V;
const GB = 1024 ** 3;

test("a file caps at litterbox's 1 GB", () => {
  assert.equal(RELAY_MAX, GB);
  assert.ok(SMALL_FILE_MAX < RELAY_MAX);
});

test("programs and scripts are refused before upload", () => {
  for (const n of ["setup.exe", "x.BAT", "invoice.pdf.js", "a.ps1", "b.hta"]) assert.ok(BLOCKED_EXT.test(n), n);
  for (const n of ["photo.jpg", "notes.txt", "archive.zip", "song.mp3", "exe.pdf"]) assert.ok(!BLOCKED_EXT.test(n), n);
  assert.ok(isProgram(Uint8Array.from([0x4d, 0x5a, 0x90, 0])));
  assert.ok(!isProgram(Uint8Array.from([0x25, 0x50, 0x44, 0x46])), "a PDF is fine");
});

test("a decrypted drop may only point at known relays", () => {
  // Locked drops are only checked here, so this is the whole allow-list for them.
  assert.equal(safeFile({ host: "tmpfiles", fileUrl: "https://tmpfiles.org/dl/1/a.pdf" }), true);
  assert.equal(safeFile({ host: "litterbox", fileUrl: "https://litter.catbox.moe/x.zip" }), true);
  assert.equal(safeFile({ host: "r2", fileUrl: "/.netlify/functions/r2/get?key=drops%2Fa%2Fb" }), false);
  assert.equal(safeFile({ host: "tmpfiles", fileUrl: "https://evil.example/invoice.pdf" }), false);
  assert.equal(safeFile({ host: "tmpfiles", fileUrl: "https://tmpfiles.org.evil.example/a" }), false);
  assert.equal(safeFile({ host: "tmpfiles", fileUrl: "http://tmpfiles.org/dl/1/a" }), false);
  assert.equal(safeFile({ host: "gofile", fileUrl: "https://gofile.io/d/abc" }), false);
  assert.equal(safeFile({ host: "r2", fileUrl: "https://evil.example/?key=x" }), false);
});

test("a pasted PIN is recognised, other text is not", () => {
  for (const t of ["123456", " 123 456\n", "123-456"]) assert.equal(pinFromText(t), "123456", JSON.stringify(t));
  for (const t of ["12345", "1234567", "abc123", "123  456", "call 123456"]) assert.equal(pinFromText(t), null, t);
});

test("share links carry only a PIN", () => {
  assert.equal(parseHash("#/d/123456"), "123456");
  assert.equal(parseHash("#/r/global/654321"), "654321");
  assert.equal(parseHash("#/s/eyJzIjoxfQ"), null, "self-contained links are gone");
  assert.equal(parseHash("#/d/12345"), null);
  assert.equal(parseHash(""), null);
});

test("never blob-downloads more than 100 MB", () => {
  // Buffering past this crashes the tab, so the threshold must not drift up
  // with the file cap.
  assert.equal(BLOB_DOWNLOAD_MAX, 100 * 1024 * 1024);
  assert.ok(BLOB_DOWNLOAD_MAX < RELAY_MAX);
});
