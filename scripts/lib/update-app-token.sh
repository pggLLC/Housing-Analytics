#!/usr/bin/env bash
# Print an installation token for the update app (coho-update-bot), so update PRs
# are opened and pushed as the app and their pull_request checks run and count
# (docs/runbooks/update-pr-enforcement-proposal.md). Minted here, just before the
# push, so a long build never outlives the token's hour.
# Env: UPDATE_APP_ID, UPDATE_APP_KEY_FILE (written by .github/actions/bot-push-key),
#      GITHUB_REPOSITORY. Prints only the token; exits non-zero on any failure.
set -euo pipefail
: "${UPDATE_APP_ID:?}" "${UPDATE_APP_KEY_FILE:?}" "${GITHUB_REPOSITORY:?}"
[ -s "$UPDATE_APP_KEY_FILE" ] || { echo "update app key file is empty" >&2; exit 1; }
api="${GITHUB_API_URL:-}"
[ -n "$api" ] || api=https://api.github.com
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
now=$(date +%s)
header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
payload=$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' "$((now - 60))" "$((now + 540))" "$UPDATE_APP_ID" | b64url)
sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -sign "$UPDATE_APP_KEY_FILE" | b64url)
jwt="$header.$payload.$sig"
auth=(-H "Authorization: Bearer $jwt" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")
installation=$(curl -fsS "${auth[@]}" "$api/repos/$GITHUB_REPOSITORY/installation" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
# Only this repository, and only what the app was granted (contents, pull requests).
repo_name="${GITHUB_REPOSITORY#*/}"
curl -fsS -X POST "${auth[@]}" "$api/app/installations/$installation/access_tokens" \
  -d "{\"repositories\":[\"$repo_name\"]}" | python3 -c 'import json,sys; t=json.load(sys.stdin).get("token",""); assert t; print(t)'
