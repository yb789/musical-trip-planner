// Show data goes live on its own (20 Dec 2026, Yuval's yes): a Show-Data Keeper pull request that
// changes only the show data files is merged by itself once its tests pass. These tests pin down
// what "only show data" means, so nothing else can ever slip through without Yuval's merge.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./fixtures.js";
import { decide, DATA_FILES } from "../../scripts/show-data-automerge.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = "yb789/musical-trip-planner";
const good = () => ({
  repo: REPO,
  run: { event: "pull_request", conclusion: "success", head_sha: "abc", head_branch: "show-data/2026-12-21" },
  pr: { number: 1, state: "open", draft: false, labels: [], base: { ref: "main" }, head: { ref: "show-data/2026-12-21", sha: "abc", repo: { full_name: REPO } } },
  files: [{ filename: "data/shows-london.json", status: "modified" }, { filename: "data/guide-ignore.json", status: "modified" }],
  jobs: [
    { name: "local copy (sample schedule)", conclusion: "success", steps: [{ name: "Run the tests", conclusion: "success" }] },
    { name: "deployed site (live schedule)", conclusion: "success", steps: [{ name: "Run the tests", conclusion: "skipped" }] },
  ],
});
const change = fn => { const g = good(); fn(g); return decide(g); };

test.describe("show data goes live on its own", () => {
  test("a data-only pull request with passing tests is merged", () => {
    expect(decide(good())).toEqual({ merge: true });
    expect(DATA_FILES).toEqual(["data/shows-london.json", "data/shows-broadway.json", "data/guide-ignore.json"]);
  });

  test("anything but the show data files waits for Yuval", () => {
    for (const filename of ["lib/go.js", "e2e/tests/go.spec.js", "index.html", "data/other.json", ".github/workflows/e2e.yml", "scripts/show-data-automerge.mjs", "data/shows-london.json.bak", "vercel.json"]) {
      const v = change(g => g.files.push({ filename, status: "modified" }));
      expect(v.merge, filename).toBe(false);
    }
    expect(change(g => { g.files[0].status = "removed"; }).merge).toBe(false);
    expect(change(g => { g.files[0].status = "renamed"; }).merge).toBe(false);
    expect(change(g => { g.files = []; }).merge).toBe(false);
  });

  test("failed, missing or stale tests never merge", () => {
    expect(change(g => { g.run.conclusion = "failure"; }).merge).toBe(false);
    expect(change(g => { g.jobs[0].conclusion = "failure"; }).merge).toBe(false);
    expect(change(g => { g.jobs[0].steps[0].conclusion = "skipped"; }).merge).toBe(false);
    expect(change(g => { g.jobs[1].conclusion = "failure"; }).merge).toBe(false);
    expect(change(g => { g.jobs = []; }).merge).toBe(false);
    expect(change(g => { g.pr.head.sha = "newer"; }).merge).toBe(false);
    expect(change(g => { g.run.event = "push"; }).merge).toBe(false);
  });

  test("other branches, outside repositories, drafts and held pull requests wait for Yuval", () => {
    expect(change(g => { g.pr.head.ref = "claude/something"; }).merge).toBe(false);
    expect(change(g => { g.pr.head.repo.full_name = "someone/musical-trip-planner"; }).merge).toBe(false);
    expect(change(g => { g.pr.head.repo = null; }).merge).toBe(false);
    expect(change(g => { g.pr.base.ref = "other"; }).merge).toBe(false);
    expect(change(g => { g.pr.draft = true; }).merge).toBe(false);
    expect(change(g => { g.pr.labels = [{ name: "wait-for-yuval" }]; }).merge).toBe(false);
    expect(change(g => { g.pr.state = "closed"; }).merge).toBe(false);
    expect(change(g => { g.pr = null; }).merge).toBe(false);
  });

  test("the workflow runs only the script from main and never the pull request's own code", () => {
    const yml = fs.readFileSync(path.join(ROOT, ".github/workflows/show-data-automerge.yml"), "utf8");
    expect(yml).toContain("workflow_run:");
    expect(yml).toContain("ref: main");
    expect(yml).toContain("node scripts/show-data-automerge.mjs");
    expect(yml).not.toMatch(/head_sha|head\.ref|pull_request_target/);
    expect(yml).toContain("startsWith(github.event.workflow_run.head_branch, 'show-data/')");
    expect(yml).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
  });
});
