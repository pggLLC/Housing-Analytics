// Stops the funding watch from reporting the same change twice.
//
// The watch compares each page with the copy recorded in data/audit/funding-watch.json
// on main. Since update PRs (#3566), that copy moves only when the refresh PR merges,
// so while one is open every daily run finds the same change again. Issues were found
// by their marker among open issues only, so a closed alert came back as a new issue
// (the State AHTC 2026 report, #3603 then #3612) and an open one got the same comment
// every day (#2789, #2790).
//
// Each report now carries a key: a hash of its text. A report whose key is already on
// the issue for that marker (its body or a comment), or on an issue with that marker
// closed in the last REPEAT_WINDOW_DAYS, is skipped. A change with any different line
// has a different key and is still reported. Loaded by chfa-qap-watch.yml.
'use strict';

const crypto = require('crypto');

const REPEAT_WINDOW_DAYS = 30;

// Run times (the headings of the combined reports carry one) are not part of the change.
const RUN_TIME_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z/g;

function reportKey(text) {
  const norm = String(text).replace(/\r\n/g, '\n').replace(RUN_TIME_RE, '<time>')
    .split('\n').map(l => l.trimEnd()).join('\n').trim();
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

const keyMark = (key) => `<!-- funding-watch-key:${key} -->`;

// True when the key is already on the open issue, or on a recently closed one with the marker.
async function alreadyReported({ github, owner, repo, marker, key, openIssue, now = new Date() }) {
  const mark = keyMark(key);
  const onIssue = async (issue) => {
    if ((issue.body || '').includes(mark)) return true;
    const comments = await github.paginate(github.rest.issues.listComments,
      { owner, repo, issue_number: issue.number, per_page: 100 });
    return comments.some(c => (c.body || '').includes(mark));
  };
  if (openIssue && await onIssue(openIssue)) return true;
  const since = new Date(now.getTime() - REPEAT_WINDOW_DAYS * 86400000).toISOString();
  const closed = (await github.paginate(github.rest.issues.listForRepo,
    { owner, repo, state: 'closed', since, per_page: 100 }))
    .filter(i => !i.pull_request && (i.body || '').includes(marker));
  for (const issue of closed) {
    if (await onIssue(issue)) return true;
  }
  return false;
}

module.exports = { REPEAT_WINDOW_DAYS, reportKey, keyMark, alreadyReported };
