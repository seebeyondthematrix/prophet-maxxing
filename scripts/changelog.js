// Change log for the header: the most recent commits (who, when, a one-line summary), so
// everyone working on the project can see what changed last.
//
//   node scripts/changelog.js site      -> writes site/changes.json
//
// In CI the checkout must include history (fetch-depth > 1), or only the latest commit shows.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const site = path.resolve(process.argv[2] || "site");
const N = 25, US = "\x1f", RS = "\x1e";

const git = (...a) => execFileSync("git", a, { cwd: path.dirname(site), encoding: "utf8" });
const out = git("log", `-${N}`, `--format=%H${US}%aI${US}%an${US}%s${US}%b${RS}`);
const commits = out.split(RS).map((r) => r.trim()).filter(Boolean).map((r) => {
  const [hash, date, author, subject, body] = r.split(US);
  // First paragraph of the body, minus the co-author trailer, as the optional detail line.
  const detail = (body || "").split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  return { hash, date, author, subject, detail: /^co-authored-by:/i.test(detail) ? "" : detail };
});

let repo = process.env.GITHUB_REPOSITORY || "";
if (!repo) {
  try { repo = (git("remote", "get-url", "origin").match(/github\.com[:/](.+?)(?:\.git)?\s*$/) || [])[1] || ""; } catch {}
}
fs.writeFileSync(path.join(site, "changes.json"), JSON.stringify({ repo, commits }));
console.log(`changes.json: ${commits.length} commits, latest ${commits[0]?.date} by ${commits[0]?.author}`);
