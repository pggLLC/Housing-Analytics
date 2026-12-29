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
branch="automation/update-${GITHUB_RUN_ID}-${GITHUB_JOB:-update}-${GITHUB_RUN_ATTEMPT:-1}"
git check-ref-format --branch "$branch" >/dev/null
if [ "${AUTOMATION_GENERATED_RECONCILIATION:-}" = true ]; then
  branch=automation/generated-reconciliation
  previous=$(git ls-remote origin "refs/heads/$branch" | awk '{print $1}')
  git push --force-with-lease="refs/heads/$branch:$previous" origin "HEAD:refs/heads/$branch"
else
  git push origin "HEAD:refs/heads/$branch"
fi
sha=$(git rev-parse HEAD)
number=$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" --state open --json number --jq '.[0].number // empty')
if [ -z "$number" ]; then
  cat > "$body" <<EOF
Generated update from workflow run ${GITHUB_RUN_ID}.

Review the data and generated outputs together. Required checks are dispatched on the candidate branch. Merge requires owner review.

Candidate branch: $branch
EOF
  gh pr create --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" --title "$(git log -1 --format=%s)" --body-file "$body"
fi
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'update_branch=%s\nupdate_sha=%s\n' "$branch" "$sha" >> "$GITHUB_OUTPUT"
fi
bash .github/actions/dispatch-ci-checks/dispatch.sh "$branch" "$sha"
