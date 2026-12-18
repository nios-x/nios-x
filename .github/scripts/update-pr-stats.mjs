// Updates the merged-PR stats between the OWASP-PRS markers in README.md.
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

const query = `author:${USER} org:${ORG} is:pr is:merged`;

const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": `${USER}-readme-stats`,
  ...(process.env.GITHUB_TOKEN && {
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
  }),
};

async function fetchMergedPRs() {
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

function render(prs) {
  const counts = new Map();
  for (const pr of prs) {
    // repository_url looks like https://api.github.com/repos/OWASP/Nest
    const [owner, repo] = pr.repository_url.split("/").slice(-2);
    const key = `${owner}/${repo}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const repos = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_REPOS);

  const searchUrl =
    "https://github.com/search?q=" +
    encodeURIComponent(query).replace(/%20/g, "+") +
    "&type=pullrequests";

  const repoList = repos
    .map(([full, n]) => {
      const name = full.split("/")[1];
      return `[${DISPLAY_NAMES[name] ?? name}](https://github.com/${full}) (${n})`;
    })
    .join(", ");

  const label = prs.length === 1 ? "merged pull request" : "merged pull requests";
  return `**[${prs.length} ${label}](${searchUrl})** · ${repoList}`;
}

const prs = await fetchMergedPRs();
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
  readme.slice(0, s + START.length) + render(prs) + readme.slice(e);

if (updated === readme) {
  console.log(`No change (${prs.length} merged PRs).`);
} else {
  await writeFile(README, updated);
  console.log(`README updated: ${prs.length} merged PRs.`);
}
