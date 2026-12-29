#!/usr/bin/env bash
# See action.yml. Inputs: BOT_KEY, CHECKOUT, GH_TOKEN, GITHUB_REPOSITORY.
set -euo pipefail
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
# there, as before. Commits on a bot's own PR branch (a named branch other than
# main, or a DATA/DERIVED_COMMIT_BRANCH other than main) do not: a squash merge
# of that PR would copy the marker into main and skip its deploy. The marker is
# built here, never written out, so this file's own commits are not skipped.
marker=$(printf '[%s %s]' skip ci)
hook="$(git rev-parse --git-path hooks)/commit-msg"
mkdir -p "$(dirname "$hook")"
cat > "$hook" <<HOOK
#!/usr/bin/env bash
branch=\$(git symbolic-ref -q --short HEAD || true)
if [ -n "\$branch" ] && [ "\$branch" != main ]; then exit 0; fi
for target in "\${DATA_COMMIT_BRANCH:-main}" "\${DERIVED_COMMIT_BRANCH:-main}"; do
  [ "\$target" = main ] || exit 0
done
grep -qiF -- '$marker' "\$1" || printf '\n%s\n' '$marker' >> "\$1"
HOOK
chmod +x "$hook"
echo "Pushes now use the data bots' deploy key; commits carry the skip-CI marker."
