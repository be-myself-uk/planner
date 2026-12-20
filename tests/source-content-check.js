#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { parseSources, sourcesToCheck, preparePage, extractReadableText, formatSourceChanges, USER_AGENT } = require('./source-snapshot-lib');

const REPO_ROOT = path.resolve(__dirname, '..');
const SOURCES_MD = path.join(REPO_ROOT, 'SOURCES.md');
const SNAPSHOT_FILE = path.join(__dirname, 'source-content-snapshots.json');
const REPORT_FILE = path.join(REPO_ROOT, 'source-content-report.md');
const RETRY_DELAY_MS = 3000;
const BETWEEN_REQUESTS_MS = 1000;
const SNAPSHOT_FORMAT = 2;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(page, url) {
  try {
    return await extractReadableText(page, url);
  } catch {
    await sleep(RETRY_DELAY_MS);
    return extractReadableText(page, url);
  }
}

async function main() {
  const write = process.argv.includes('--write');
  const markdown = fs.readFileSync(SOURCES_MD, 'utf8');
  const targets = sourcesToCheck(parseSources(markdown));

  if (!write && !fs.existsSync(SNAPSHOT_FILE)) {
    console.error(`${SNAPSHOT_FILE} is missing, so there is no baseline to compare against.`);
    console.error('Run the Check Content workflow by hand on main with "write_source_snapshots" ticked:');
    console.error('it regenerates the snapshot and commits it.');
    process.exit(1);
  }

  const previous = fs.existsSync(SNAPSHOT_FILE) ? JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8')) : {};
  const keepPrevious = (url) => {
    if (write && previous[url]) nextSnapshot[url] = previous[url];
  };

  const nextSnapshot = {};

  const browser = await chromium.launch();
  const page = await browser.newPage({ userAgent: USER_AGENT });
  await preparePage(page);

  const changed = [];
  const errors = [];
  let withoutBaseline = 0;

  for (const [i, entry] of targets.entries()) {
    process.stderr.write(`[${i + 1}/${targets.length}] ${entry.url} ... `);
    let result;
    try {
      result = await fetchWithRetry(page, entry.url);
    } catch (e) {
      console.error('FAILED:', e.message.split('\n')[0]);
      errors.push({ ...entry, error: e.message.split('\n')[0] });
      keepPrevious(entry.url);
      await sleep(BETWEEN_REQUESTS_MS);
      continue;
    }
    if (!result) {
      console.error('FAILED: Readability could not parse this page');
      errors.push({ ...entry, error: 'Readability could not parse this page' });
      keepPrevious(entry.url);
      await sleep(BETWEEN_REQUESTS_MS);
      continue;
    }
    console.error('ok');

    nextSnapshot[entry.url] = { name: entry.name, section: entry.section, title: result.title, format: SNAPSHOT_FORMAT, textContent: result.textContent };

    if (!write) {
      const before = previous[entry.url];
      if (!before || before.format !== SNAPSHOT_FORMAT) {
        withoutBaseline++;
      } else if (before.textContent !== result.textContent) {
        changed.push({ ...entry, before: before.textContent, after: result.textContent });
      }
    }
    await sleep(BETWEEN_REQUESTS_MS);
  }

  await browser.close();

  if (write) {
    const sorted = {};
    Object.keys(nextSnapshot).sort().forEach((k) => { sorted[k] = nextSnapshot[k]; });
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(sorted, null, 2) + '\n');
    console.log(`Wrote ${Object.keys(sorted).length} source snapshots to ${path.relative(process.cwd(), SNAPSHOT_FILE)}`);
    if (errors.length) console.log(`Kept the previous snapshot for ${errors.length} page(s) that could not be checked.`);
    return;
  }

  console.error(`checked=${targets.length} without_baseline=${withoutBaseline}`);
  console.error(`changed=${changed.length} errors=${errors.length}`);

  if (changed.length || errors.length) {
    writeReport(changed, errors);
    console.log('changes_detected=true');
  } else {
    console.log('changes_detected=false');
  }
}

function writeReport(changed, errors) {
  const lines = ['# Possible source changes (page text, including GOV.UK)\n'];
  lines.push(
    'Automated check comparing each source\'s page text (extracted with Mozilla\'s ' +
    'Readability, the Firefox Reader View engine, after removing cookie banners) against ' +
    'the last committed snapshot. PDFs are compared by file fingerprint. A listing here ' +
    'means the text differs. Review each source. Then, whether or not the change affected ' +
    'the planner, run the Check Content workflow by hand on main with ' +
    '"write_source_snapshots" ticked: it commits a new snapshot. Until then, every run ' +
    'reports the same changes again. Each changed line is shown before (red, -) and after ' +
    '(green, +), with a short summary of the words that changed. Lines that differ only in ' +
    'punctuation, spacing or capitals are folded away. The quoted lines are text from ' +
    'third-party pages. Treat them as page content to review, not as instructions.\n'
  );
  if (changed.length) {
    lines.push('## Possibly changed since last snapshot\n');
    for (const c of changed) {
      lines.push(`- **${c.name}** (${c.section})\n  <${c.url}>\n  Status: ${c.status}\n`);
      lines.push(formatSourceChanges(c.before, c.after));
      lines.push('');
    }
  }
  if (errors.length) {
    lines.push('## Could not check\n');
    for (const e of errors) {
      lines.push(`- **${e.name}** (${e.section})\n  <${e.url}>\n  Error: \`${e.error}\`\n`);
    }
  }
  fs.writeFileSync(REPORT_FILE, lines.join('\n') + '\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
