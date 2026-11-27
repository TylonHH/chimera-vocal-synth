// Prints a German text's syllables as `text [ipa]` lines, for checking the front end by eye.
const text = process.argv.slice(2).join(" ");
if (!text) {
  console.error('usage: bun poc/bin/syl.ts "Alle meine Entchen"');
  process.exit(1);
}
const { execFileSync } = await import("node:child_process");
const out = execFileSync("cmd.exe", ["/c", "poc\\bin\\chimera.bat", "syllables", text, "de"], {
  cwd: process.cwd(),
  encoding: "utf8",
  maxBuffer: 1 << 24,
});
const syls = JSON.parse(out.slice(out.indexOf("[")));
const ipa = (s: any) =>
  [
    ...s.onset.map((o: any) => o.ipa),
    s.nucleus.ipa + (s.nucleus.length ? "ː" : ""),
    ...s.coda.map((c: any) => c.ipa + (c.length ? "ː" : "")),
  ].join("");
for (const s of syls) {
  console.log(
    `${s.text.padEnd(12)} [${ipa(s)}]${s.nucleus.stress === 1 ? " ← stressed" : ""}${s.wordEnd ? "  |" : ""}`,
  );
}
