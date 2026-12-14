// Change log for the header: the most recent commits (who, when, a one-line summary), so
// everyone working on the project can see what changed last.
//
//   node scripts/changelog.js site      -> writes site/changes.json
//
// In CI the checkout must include history (fetch-depth > 1), or only the latest commit shows.
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
// Display names for commits made before git had a name set on that machine (git then fell back
// to the computer account's name). Keyed by a hash of the commit email, so no name or address
// is written here. Any author whose email isn't listed is shown by the name on the commit.
const ALIAS = { e96f197fea93b0f6: "matrix", "293709398+seebeyondthematrix@users.noreply.github.com": "matrix" };
const h16 = (e) => crypto.createHash("sha256").update(e).digest("hex").slice(0, 16);
const site = path.resolve(process.argv[2] || "site");
const N = 25, US = "\x1f", RS = "\x1e";

const git = (...a) => execFileSync("git", a, { cwd: path.dirname(site), encoding: "utf8" });
const out = git("log", `-${N}`, `--format=%H${US}%aI${US}%an${US}%ae${US}%s${US}%b${RS}`);
const commits = out.split(RS).map((r) => r.trim()).filter(Boolean).map((r) => {
  const [hash, date, name, email, subject, body] = r.split(US);
  const author = ALIAS[email] || ALIAS[h16(email)] || name;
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
