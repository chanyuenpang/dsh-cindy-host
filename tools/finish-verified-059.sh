#!/usr/bin/env bash
# One-off recovery: the tag run passed every registry gate twice, then its
# Windows connection to npm aborted before promotion. Cannot publish bytes.
set -euo pipefail
repo=chanyuenpang/dsh-cindy-host
v=0.1.59
run=52086100991
sha=2cc21a56120debe1047096a7aae76a0aca63915e
digest=8b984806d2e501e32b3ae82238ab0c0ae1730e5dfee6ef73f2ed389ead327954
tag=verify-0-1-59-$run
test "$GITHUB_REPOSITORY" = "$repo" && test "$GITHUB_REF" = refs/heads/main || exit 1
test "$(gh api "repos/$repo/git/ref/tags/v$v" --jq .object.sha)" = "$sha"
gh api "repos/$repo/actions/runs/$run/attempts/3" | jq -e --arg sha "$sha" '.event=="push" and .head_sha==$sha and .path==".github/workflows/publish.yml" and .status=="completed"' >/dev/null
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh run view "$run" --repo "$repo" --attempt 3 --log-failed > "$work/gates"
for target in 0.3.0-rc.5 0.4.0-alpha.1 0.4.0-alpha.3 0.4.0-rc.1; do
  grep -Fq "PASS dsh $target: native exact registry install, compose, 105-file identity, host-owned peers" "$work/gates"
  grep -Fq "PASS dsh $target: Web activation, plugin status $v, provider and project reads, no handler errors" "$work/gates"
done
registry=https://registry.npmjs.org
curl --fail --silent --show-error --retry 4 "$registry/dsh-cindy-host/-/dsh-cindy-host-$v.tgz" -o "$work/pkg"
echo "$digest  $work/pkg" | sha256sum --check --status
state() {
  curl --fail --silent --show-error --retry 4 -H 'Cache-Control: no-cache' "$registry/dsh-cindy-host" > "$work/state"
  jq -e --arg sri "$(jq -r .integrity doc/releases/0.1.59.json)" '.name=="dsh-cindy-host" and .versions["0.1.59"].dist.integrity==$sri' "$work/state" >/dev/null
}
state
latest=$(jq -r '."dist-tags".latest' "$work/state")
if [[ $latest != "$v" ]]; then
  test "$latest" = 0.1.57 && test "$(jq -r --arg t "$tag" '."dist-tags"[$t]' "$work/state")" = "$v" || exit 1
  npm dist-tag add "dsh-cindy-host@$v" latest --registry "$registry"
fi
for i in {1..18}; do state; [[ $(jq -r '."dist-tags".latest' "$work/state") == "$v" ]] && break; sleep 5; done
test "$(jq -r '."dist-tags".latest' "$work/state")" = "$v"
owner=$(jq -r --arg t "$tag" '."dist-tags"[$t]' "$work/state")
if [[ $owner != null ]]; then
  test "$owner" = "$v"
  npm dist-tag rm dsh-cindy-host "$tag" --registry "$registry"
fi
for i in {1..18}; do state; jq -e --arg t "$tag" '."dist-tags".latest=="0.1.59" and (."dist-tags" | has($t) | not)' "$work/state" >/dev/null && exit 0; sleep 5; done
exit 1
