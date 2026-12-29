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
if git diff --quiet "origin/$base" HEAD; then
  echo "Update already present on main."
  exit 0
fi
git merge-base --is-ancestor "origin/$base" HEAD || {
  echo "::error::main moved. Regenerate the update from its current tip before opening a PR."
  exit 1
}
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
git push origin "HEAD:refs/heads/$branch"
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
# Stop all caller-specific publication steps. main is published after review/merge.
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "AUTOMATION_UPDATE_PR=true" >> "$GITHUB_ENV"
fi
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'update_branch=%s\nupdate_sha=%s\n' "$branch" "$sha" >> "$GITHUB_OUTPUT"
fi
bash .github/actions/dispatch-ci-checks/dispatch.sh "$branch" "$sha"
