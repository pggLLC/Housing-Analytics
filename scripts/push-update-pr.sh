#!/usr/bin/env bash
# Publish a generated update for review. Arguments match git push.
set -euo pipefail
# Local helper regression fixtures use disposable remotes without GitHub.
if [ "${GITHUB_ACTIONS:-}" != true ]; then exec git push "$@"; fi
# Preserve explicitly selected non-main branches, including local helper fixtures.
target="${DATA_COMMIT_BRANCH:-${DERIVED_COMMIT_BRANCH:-${GITHUB_REF_NAME:-main}}}"
for arg in "$@"; do
  case "$arg" in HEAD:*) target="${arg#HEAD:}" ;; esac
done
target="${target#refs/heads/}"
if [ "$target" != main ]; then
  exec git push "$@"
fi
: "${GITHUB_REPOSITORY:?repository required}"
: "${GITHUB_RUN_ID:?run id required}"
export GH_TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
: "${GH_TOKEN:?actions token required}"
base=main
git fetch origin "$base"
# All main-bound update paths wait for review, including a generated-only no-op.
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "AUTOMATION_UPDATE_PR=true" >> "$GITHUB_ENV"
fi
if git diff --quiet "origin/$base" HEAD; then
  echo "Update already present on main."
  exit 0
fi
git merge-base --is-ancestor "origin/$base" HEAD || {
  echo "::error::main moved. Regenerate the update from its current tip before opening a PR."
  exit 1
}
# Ordinary update PRs carry source data and its specific derived outputs, not
# repo-wide generated files. CI regenerates these for verification. The post-
# merge reconciliation job owns their separate, single review branch.
if [ "${AUTOMATION_GENERATED_RECONCILIATION:-}" != true ]; then
  shared=(AGENTS.md README.md data/paper methods.html working-paper.html data/_manifest.json data/manifest.json)
  for path in "${shared[@]}"; do
    if [ -n "$(git ls-files -- "$path")" ]; then
      git restore --source="origin/$base" --staged --worktree -- "$path"
    fi
  done
  if git diff --cached --quiet "origin/$base"; then
    echo "Only shared generated changes remain; reconciliation owns them."
    exit 0
  fi
  if ! git diff --cached --quiet; then
    BOT_PR_BRANCH=1 git -c core.hooksPath=/dev/null commit --amend --no-edit --no-gpg-sign
  fi
fi
# Older callers and the deploy-key commit hook may have added a skip marker.
# Remove it from the candidate tip so explicitly dispatched checks can run.
msg=$(mktemp)
body=$(mktemp)
trap 'rm -f "$msg" "$body"' EXIT
git log -1 --format=%B | sed -E 's/\[(skip ci|ci skip|no ci|skip actions|actions skip)\]//Ig' > "$msg"
git log -1 --format=%B > "$body"
if ! cmp -s "$msg" "$body"; then
  BOT_PR_BRANCH=1 git -c core.hooksPath=/dev/null commit --amend -F "$msg" --no-gpg-sign
fi
# One branch, and so one open PR, per workflow and job. Each run regenerates
# its candidate from the current main and replaces the previous candidate, so
# tomorrow's run refreshes today's PR instead of opening another beside it.
workflow="${GITHUB_WORKFLOW_REF:-}"
workflow="${workflow%%@*}"
workflow="${workflow##*/}"
workflow="${workflow%.yml}"
workflow="${workflow%.yaml}"
[ -n "$workflow" ] || workflow="${GITHUB_WORKFLOW:-update}"
slug=$(printf '%s-%s' "$workflow" "${GITHUB_JOB:-update}" | tr 'A-Z' 'a-z' | sed -E 's/[^a-z0-9._-]+/-/g; s/^-+//; s/-+$//')
branch="automation/update-${slug}"
if [ "${AUTOMATION_GENERATED_RECONCILIATION:-}" = true ]; then
  branch=automation/generated-reconciliation
fi
git check-ref-format --branch "$branch" >/dev/null
# The lease names the tip observed just now (empty: the branch must not exist),
# so a concurrent writer makes this push fail instead of being overwritten.
# Replacing this job's own earlier candidate is intended. It is also what lets
# a caller's retry succeed after a PR or check-dispatch failure past the push:
# the retry's amended commit replaces the one already published.
previous=$(git ls-remote origin "refs/heads/$branch" | awk '{print $1}')
# With the update app set up (.github/actions/bot-push-key), push and open the PR as
# the app: then GitHub runs the PR's own pull_request checks, which count toward the
# ruleset, instead of dispatched runs that do not (probe, #3580). Otherwise, as before.
dispatch_token="$GH_TOKEN"
push_to=origin
as_app=
if [ -n "${UPDATE_APP_ID:-}" ] && [ -n "${UPDATE_APP_KEY_FILE:-}" ]; then
  if app_token=$(${UPDATE_APP_TOKEN_CMD:-bash scripts/lib/update-app-token.sh}); then
    echo "::add-mask::$app_token"
    push_to="${UPDATE_APP_PUSH_URL:-https://x-access-token:${app_token}@github.com/${GITHUB_REPOSITORY}.git}"
    export GH_TOKEN="$app_token"
    as_app=1
  else
    echo "::warning::Could not mint the update app's token; this update PR uses the workflow token, and its checks will need dispatching by hand."
  fi
fi
# actions/checkout persists the workflow token as an http extraheader, which Git sends
# ahead of the token in the URL; an empty value resets it, so the app really pushes
# (Codex, #3599). Without the app, origin and its own credentials are used as before.
reset_auth=()
if [ -n "$as_app" ]; then
  site=$(printf '%s' "$push_to" | sed -nE 's#^(https?://)([^@/]*@)?([^/]+)/.*#\1\3/#p')
  reset_auth=(-c http.extraHeader=)
  [ -n "$site" ] && reset_auth+=(-c "http.${site}.extraheader=")
fi
git "${reset_auth[@]}" push --force-with-lease="refs/heads/$branch:$previous" "$push_to" "HEAD:refs/heads/$branch"
sha=$(git rev-parse HEAD)
on_main=$(git rev-parse --short "origin/$base")
cat > "$body" <<EOF
Generated update from workflow run ${GITHUB_RUN_ID} (attempt ${GITHUB_RUN_ATTEMPT:-1}), built on main at ${on_main}.

Each run of this job replaces this candidate with one rebuilt from the current main. codex-clean fails while the candidate is built on an older main: rerun the workflow to rebuild it. Required checks run on the candidate branch. It merges once Codex is clean on this commit and every required check passes.

Candidate branch: $branch
Candidate commit: $sha
EOF
title=$(git log -1 --format=%s)
number=$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" --state open --json number --jq '.[0].number // empty')
if [ -z "$number" ]; then
  url=$(gh pr create --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" --title "$title" --body-file "$body")
  number=${url##*/}
else
  gh pr edit "$number" --repo "$GITHUB_REPOSITORY" --title "$title" --body-file "$body"
fi
# Each new candidate asks Codex to review it (paul, 31 Dec 2026: data updates merge
# once Codex is clean and every check passes). The ask names what to check against
# which source. A failed ask only warns: the Daily PR check asks instead.
case "$number" in
  ''|*[!0-9]*) echo "::warning::No PR number for $branch; Codex was not asked." ;;
  *)
    # A retry of the same candidate asks once: skip when an ask already names this commit.
    # A failed lookup counts as not asked, so a missed ask is retried (Codex, #3604).
    asked=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$number/comments?per_page=100" \
      --jq ".[] | select(.body | contains(\"candidate ${sha},\")) | .id" 2>/dev/null || true)
    if [ -n "$asked" ]; then
      echo "Codex was already asked to review $sha on #$number."
    else
    # awk reads all of git's output, so a long list cannot kill git with SIGPIPE under
    # pipefail and stop the check dispatch below (Codex, #3604).
    files=$(git diff --name-only "origin/$base...HEAD" | awk 'NR <= 40 { print "- " $0 } END { if (NR > 40) print "- ... and " NR - 40 " more" }')
    {
      echo '@codex review'
      echo
      echo "Automated data update: ${title} (workflow run ${GITHUB_RUN_ID}, candidate ${sha}, built on main at ${on_main})."
      echo 'Please check each changed file against the source it names (its source, URL and vintage fields, and its entry in js/data-source-inventory.js): values match the source as of its stated date, the vintage is the newest the source publishes and has not gone backwards, and no place, series, field or entry from the previous file is silently dropped or renamed.'
      echo
      echo 'Changed files:'
      echo "$files"
    } > "$body"
    gh pr comment "$number" --repo "$GITHUB_REPOSITORY" --body-file "$body" \
      || echo "::warning::Could not ask Codex to review #$number; the Daily PR check asks instead."
    fi
    ;;
esac
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'update_branch=%s\nupdate_sha=%s\n' "$branch" "$sha" >> "$GITHUB_OUTPUT"
fi
if [ -n "$as_app" ]; then
  # The app's push and PR start ci-checks, nothing-lost and site-audit themselves.
  # codex-clean is still told at once, with the workflow token (it needs actions: write).
  GH_TOKEN="$dispatch_token" REQUIRED_WORKFLOWS=codex-clean.yml bash .github/actions/dispatch-ci-checks/dispatch.sh "$branch" "$sha"
else
  bash .github/actions/dispatch-ci-checks/dispatch.sh "$branch" "$sha"
fi
