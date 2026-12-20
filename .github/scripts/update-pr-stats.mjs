// Updates the merged and open PR stats between the OWASP-PRS markers in README.md.
// Runs in GitHub Actions (Node 20+, no dependencies).

import { readFile, writeFile } from "node:fs/promises";

const USER = "nios-x";
const ORG = "OWASP";
const README = "README.md";
const START = "<!-- OWASP-PRS:START -->";
const END = "<!-- OWASP-PRS:END -->";

// Pretty names for repos; anything not listed shows its repo name as-is.
const DISPLAY_NAMES = {
  "owasp-ctf-in-a-box": "CTF-in-a-Box",
};

// How many repos to list after the total (new repos appear automatically).
const MAX_REPOS = 4;

const MERGED_QUERY = `author:${USER} org:${ORG} is:pr is:merged`;
const OPEN_QUERY = `author:${USER} org:${ORG} is:pr is:open`;

const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": `${USER}-readme-stats`,
  ...(process.env.GITHUB_TOKEN && {
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
  }),
};

async function fetchPRs(query) {
  const items = [];
  for (let page = 1; page <= 10; page++) {
    const url =
      "https://api.github.com/search/issues" +
      `?q=${encodeURIComponent(query)}&per_page=100&page=${page}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    if (data.incomplete_results) {
      throw new Error("GitHub returned incomplete results; skipping this run.");
    }
    items.push(...data.items);
    if (items.length >= data.total_count || data.items.length < 100) break;
  }
  return items;
}

function searchUrl(query) {
  return (
    "https://github.com/search?q=" +
    encodeURIComponent(query).replace(/%20/g, "+") +
    "&type=pullrequests"
  );
}

function render(merged, open) {
  // repo -> { merged, open }
  const counts = new Map();
  const tally = (prs, kind) => {
    for (const pr of prs) {
      // repository_url looks like https://api.github.com/repos/OWASP/Nest
      const [owner, repo] = pr.repository_url.split("/").slice(-2);
      const key = `${owner}/${repo}`;
      const c = counts.get(key) ?? { merged: 0, open: 0 };
      c[kind]++;
      counts.set(key, c);
    }
  };
  tally(merged, "merged");
  tally(open, "open");

  const repos = [...counts.entries()]
    .sort(
      (a, b) =>
        b[1].merged - a[1].merged ||
        b[1].open - a[1].open ||
        a[0].localeCompare(b[0]),
    )
    .slice(0, MAX_REPOS);

  const repoList = repos
    .map(([full, c]) => {
      const name = full.split("/")[1];
      const parts = [];
      if (c.merged) parts.push(`${c.merged} merged`);
      if (c.open) parts.push(`${c.open} open`);
      return `[${DISPLAY_NAMES[name] ?? name}](https://github.com/${full}) (${parts.join(", ")})`;
    })
    .join(", ");

  const mergedLabel =
    merged.length === 1 ? "merged pull request" : "merged pull requests";
  let headline = `**[${merged.length} ${mergedLabel}](${searchUrl(MERGED_QUERY)})**`;
  if (open.length > 0) {
    headline += ` · **[${open.length} open](${searchUrl(OPEN_QUERY)})**`;
  }
  return `${headline} · ${repoList}`;
}

const prs = await fetchPRs(MERGED_QUERY);
const openPrs = await fetchPRs(OPEN_QUERY);
if (prs.length === 0) {
  // Guard against API glitches wiping the line.
  console.log("No PRs returned; leaving README untouched.");
  process.exit(0);
}

const readme = await readFile(README, "utf8");
const s = readme.indexOf(START);
const e = readme.indexOf(END);
if (s === -1 || e === -1 || e < s) {
  throw new Error(`Markers ${START} / ${END} not found in ${README}`);
}

const updated =
  readme.slice(0, s + START.length) + render(prs, openPrs) + readme.slice(e);

if (updated === readme) {
  console.log(`No change (${prs.length} merged, ${openPrs.length} open PRs).`);
} else {
  await writeFile(README, updated);
  console.log(`README updated: ${prs.length} merged, ${openPrs.length} open PRs.`);
}
