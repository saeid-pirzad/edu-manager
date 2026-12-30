"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
function workflow() {
  return fs
    .readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")
    .replace(/\r\n/g, "\n");
}
function job(source, name) {
  const match = source.match(
    new RegExp(
      "^  " +
        name +
        ":\\n([\\s\\S]*?)(?=^  [A-Za-z_][A-Za-z0-9_-]*:|$(?![\\s\\S]))",
      "m",
    ),
  );
  assert.ok(match, "Missing workflow job: " + name);
  return match[1];
}
function steps(source) {
  return source.match(/^ {6}- [\s\S]*?(?=^ {6}- |$(?![\s\S]))/gm) || [];
}
function actionStep(source, action) {
  const match = steps(source).find((step) => step.includes("uses: " + action));
  assert.ok(match, "Missing action step: " + action);
  return match;
}
function trustedMaster(condition) {
  const expression = condition.replace(/\$\{\{|\}\}|\s/g, "");
  assert.equal(
    expression,
    "github.repository=='saeid-pirzad/edu-manager'&&github.ref=='refs/heads/master'&&github.event_name!='pull_request'",
    "only this repository's master may publish; PRs and other branches only verify",
  );
}
function condition(source) {
  const match = source.match(/^\s+if:\s*(.+)$/m);
  assert.ok(match, "Publishing requires an explicit trusted master condition");
  return match[1];
}

test("release verification and CI include the complete-year backup and full session-history browser checks", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  assert.equal(
    manifest.scripts["test:annual-backup"],
    "node audit/annual-backup-scale.cjs && node audit/backup-retention-browser.cjs",
  );
  assert.ok(
    manifest.scripts["test:supplemental"].includes(
      "node audit/supplemental-edge-browser.cjs",
    ),
  );
  assert.ok(
    manifest.scripts["check:release"]
      .split(/\s*&&\s*/)
      .includes("npm run test:annual-backup"),
    "the full-year roundtrip must stop a failed release",
  );
  assert.equal(
    manifest.scripts["test:session-history"],
    "npm run build:check && node audit/session-history-pagination-browser.cjs && npm run test:teaching",
  );
  assert.equal(
    manifest.scripts["test:teaching"],
    "npm run build:check && node audit/session-teaching-browser.cjs",
    "session teaching, complete backups and real report outputs must remain release checks",
  );
  assert.ok(
    manifest.scripts["check:release"]
      .split(/\s*&&\s*/)
      .includes("npm run test:session-history"),
    "history pagination and access to old sessions must stop a failed release",
  );
  const verify = job(workflow(), "verify");
  const verifyIndex = verify.indexOf("- run: npm run check:release");
  assert.ok(verifyIndex >= 0, "CI must run the same release verification");
  assert.ok(
    verify.indexOf("- run: npm run release:package") > verifyIndex,
    "packaging must follow successful verification",
  );
});

test("Pages uploads exactly the packaged application only after installation, release checks and packaging", () => {
  const source = workflow();
  const verify = job(source, "verify");
  assert.match(verify, /runs-on:\s*windows-latest/);
  const install = verify.indexOf("- run: npm ci");
  assert.match(verify, /^\s+- run: npm ci --no-audit --no-fund\s*$/m);
  const check = verify.indexOf("- run: npm run check:release");
  const pack = verify.indexOf("- run: npm run release:package");
  const upload = verify.indexOf("uses: actions/upload-pages-artifact@v4");
  assert.ok(
    install >= 0 && check > install && pack > check && upload > pack,
    "a failed install, test or package command must prevent upload",
  );
  const step = actionStep(verify, "actions/upload-pages-artifact@v4");
  trustedMaster(condition(step));
  assert.match(
    step,
    /^\s+path:\s*dist\s*$/m,
    "upload the contents of dist, never the repository root",
  );
  assert.match(step, /^\s+name:\s*github-pages\s*$/m);
  assert.match(step, /^\s+retention-days:\s*1\s*$/m);
  assert.doesNotMatch(
    source,
    /continue-on-error|always\(\)|peaceiris\/actions-gh-pages|JamesIves\/github-pages-deploy-action/,
  );
});

test("annual deletion regressions exercise cancelled-only entities and production command dispatch in the release gate", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  const commands = manifest.scripts["check:release"].split(/\s*&&\s*/);
  assert.ok(
    commands.includes("node audit/entity-notheld-deletion-browser.cjs"),
  );
  assert.ok(commands.includes("node audit/year-editor-browser.cjs"));
  const yearAudit = fs.readFileSync(
    path.join(__dirname, "year-editor-browser.cjs"),
    "utf8",
  );
  assert.match(
    yearAudit,
    /require\("\.\/year-deletion-production-browser\.cjs"\)/,
  );
});

test("the complete sequential release gate has a finite hosted-runner budget", () => {
  const source = workflow();
  assert.match(job(source, "verify"), /^\s+timeout-minutes:\s*40\s*$/m);
  assert.match(job(source, "deploy"), /^\s+timeout-minutes:\s*10\s*$/m);
  assert.doesNotMatch(source, /continue-on-error/);
});

test("failed verification retains only explicitly allowlisted synthetic audit diagnostics", () => {
  const source = workflow();
  const verify = job(source, "verify");
  const locate = steps(verify).find((step) =>
    step.includes("name: Locate synthetic audit output"),
  );
  assert.ok(locate, "capture the real os.tmpdir used by audit processes");
  assert.match(locate, /process\.env\.GITHUB_ENV/);
  assert.match(locate, /EDU_AUDIT_OS_TEMP=/);
  assert.match(locate, /require\('node:os'\)\.tmpdir\(\)/);
  assert.ok(verify.indexOf(locate) < verify.indexOf("- run: npm ci"));
  const diagnosticSteps = steps(source).filter((step) =>
    /uses: actions\/upload-artifact@/.test(step),
  );
  assert.equal(diagnosticSteps.length, 1);
  const diagnostic = diagnosticSteps[0];
  assert.ok(
    verify.includes(diagnostic),
    "diagnostics belong to verification only",
  );
  assert.equal(
    condition(diagnostic),
    "failure() && env.EDU_AUDIT_OS_TEMP != ''",
  );
  assert.match(diagnostic, /uses: actions\/upload-artifact@v4/);
  assert.match(
    diagnostic,
    /name: audit-failure-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}/,
  );
  const paths = diagnostic.match(/ {10}path: \|\n([\s\S]*?)(?=^ {10}\S)/m);
  assert.ok(paths);
  assert.deepEqual(
    paths[1]
      .trim()
      .split("\n")
      .map((line) => line.trim()),
    [
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-integrity-audit-*/data-integrity-results.json",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-integrity-audit-*/startup-failure.json",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-karnameh-student-*/*.pdf",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-karnameh-student-*/raster-*/*.png",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-karnameh-excel-*/download-failure-*.json",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-session-pdf-*/*.pdf",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-session-pdf-*/raster-*/*.png",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-session-preview-*/*.png",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-parent-performance-*/*.png",
      "${{ env.EDU_AUDIT_OS_TEMP }}/edu-theme-after-*/*.png",
    ],
    "no repository files, full backup files, browser profiles or general temp wildcards",
  );
  assert.match(diagnostic, /^ {10}retention-days: 3$/m);
  assert.match(diagnostic, /^ {10}if-no-files-found: ignore$/m);
  assert.match(diagnostic, /^ {10}include-hidden-files: false$/m);
  assert.doesNotMatch(diagnostic, /continue-on-error/);
});

test("Pages deployment requires the successful verification artifact and only runs for trusted master", () => {
  const source = workflow();
  const deploy = job(source, "deploy");
  assert.match(deploy, /^\s+needs:\s*\[verify, dependencies\]\s*$/m);
  trustedMaster(condition(deploy));
  assert.match(deploy, /runs-on:\s*ubuntu-latest/);
  assert.match(
    deploy,
    /^\s+environment:\s*\n\s+name:\s*github-pages\s*\n\s+url:\s*\$\{\{\s*steps\.deployment\.outputs\.page_url\s*\}\}/m,
  );
  const configure = actionStep(deploy, "actions/configure-pages@v5");
  const publish = actionStep(deploy, "actions/deploy-pages@v5");
  assert.ok(deploy.indexOf(configure) < deploy.indexOf(publish));
  assert.match(publish, /^\s+(?:- )?id:\s*deployment\s*$/m);
  assert.match(publish, /^\s+artifact_name:\s*github-pages\s*$/m);
  assert.doesNotMatch(
    publish,
    /^\s+if:/m,
    "the deployment must inherit the successful job dependency",
  );
});

test("dependency advisories are a separate required gate without deployment permissions", () => {
  const dependencies = job(workflow(), "dependencies");
  assert.match(dependencies, /run: npm ci --no-audit --no-fund/);
  assert.match(dependencies, /run: npm audit --audit-level=moderate/);
  assert.match(dependencies, /node-version: "22"/);
  assert.doesNotMatch(dependencies, /continue-on-error|:\s*write\b/);
});

test("Pages grants write permissions only to deployment and does not cancel a master release midway", () => {
  const source = workflow();
  const beforeJobs = source.slice(0, source.indexOf("\njobs:"));
  const verify = job(source, "verify");
  const deploy = job(source, "deploy");
  assert.match(beforeJobs, /^permissions:\s*\n\s+contents:\s*read\s*$/m);
  assert.doesNotMatch(beforeJobs, /:\s*write\b/);
  assert.doesNotMatch(verify, /:\s*write\b/);
  for (const permission of ["pages", "id-token"])
    assert.match(
      deploy,
      new RegExp("^\\s+" + permission + ":\\s*write\\s*$", "m"),
    );
  assert.match(deploy, /^\s+contents:\s*read\s*$/m);
  assert.match(
    beforeJobs,
    /^\s+group:\s*\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.ref\s*\}\}\s*$/m,
  );
  assert.match(
    beforeJobs,
    /^\s+cancel-in-progress:\s*\$\{\{\s*github\.ref\s*!=\s*'refs\/heads\/master'\s*\}\}\s*$/m,
  );
  assert.match(
    actionStep(verify, "actions/checkout@v4"),
    /^\s+persist-credentials:\s*false\s*$/m,
  );
});
