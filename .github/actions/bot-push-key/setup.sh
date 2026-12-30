#!/usr/bin/env bash
# See action.yml. Inputs: BOT_KEY, CHECKOUT, GH_TOKEN, GITHUB_REPOSITORY.
set -euo pipefail
# The update app (optional): its key goes to a private file for scripts/push-update-pr.sh,
# which mints a short-lived token just before it pushes. Never echoed or put in the env.
if [ -n "${APP_ID:-}" ] && [ -n "${APP_KEY:-}" ]; then
  appkey="${RUNNER_TEMP:-$HOME}/update-app-key.pem"
  ( umask 077; printf '%s\n' "$APP_KEY" > "$appkey" )
  { echo "UPDATE_APP_ID=$APP_ID"; echo "UPDATE_APP_KEY_FILE=$appkey"; } >> "${GITHUB_ENV:-/dev/null}"
  echo "Update PRs will be opened as the update app."
fi
if [ -z "${BOT_KEY:-}" ]; then
  echo "No BOT_DEPLOY_KEY set: pushes use the workflow token."
  exit 0
fi
cd "${CHECKOUT:-.}"

dir="$HOME/.ssh"
mkdir -p "$dir" && chmod 700 "$dir"
key="$dir/coho_bot_key"
printf '%s\n' "$BOT_KEY" > "$key"
chmod 600 "$key"

# GitHub's own host keys, read over HTTPS from its API rather than trusted on first use.
hosts="$dir/known_hosts_github"
gh api meta --jq '.ssh_keys[]' | sed 's/^/github.com /' > "$hosts"
[ -s "$hosts" ] || { echo "::error::could not read GitHub's SSH host keys"; exit 1; }

git config core.sshCommand "ssh -i $key -o IdentitiesOnly=yes -o UserKnownHostsFile=$hosts -o StrictHostKeyChecking=yes"
# Only pushes change: fetches keep using the token the checkout set up.
git remote set-url --push origin "git@github.com:${GITHUB_REPOSITORY}.git"

# Commits bound for main carry the skip-CI marker, so a bot commit starts nothing
# there, as before. Commits for a bot's own PR branch do not: a squash merge of
# that PR would copy the marker into main and skip its deploy. Those commits say
# so with BOT_PR_BRANCH=1 (docs-sync, market_data_build), or name another branch
# in DATA_COMMIT_BRANCH / DERIVED_COMMIT_BRANCH. The local branch name is not used:
# the commit helpers push HEAD:main from whatever branch they run on (Codex, #3543).
# The marker is built here, never written out, so this file's own commits are not skipped.
marker=$(printf '[%s %s]' skip ci)
hook="$(git rev-parse --git-path hooks)/commit-msg"
mkdir -p "$(dirname "$hook")"
cat > "$hook" <<HOOK
#!/usr/bin/env bash
[ "\${BOT_PR_BRANCH:-}" = 1 ] && exit 0
for target in "\${DATA_COMMIT_BRANCH:-main}" "\${DERIVED_COMMIT_BRANCH:-main}"; do
  [ "\$target" = main ] || exit 0
done
grep -qiF -- '$marker' "\$1" || printf '\n%s\n' '$marker' >> "\$1"
HOOK
chmod +x "$hook"
echo "Pushes now use the data bots' deploy key; commits carry the skip-CI marker."
