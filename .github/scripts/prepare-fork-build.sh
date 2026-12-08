#!/usr/bin/env bash
# Decides whether the fork needs a new build. When it does, rebases the feature
# branch onto upstream main locally (nothing is pushed) and bundles the rebased
# commits for the build jobs. Writes GitHub step outputs and the job summary.
set -euo pipefail

: "${UPSTREAM_REPO:?}" "${FEATURE_BRANCH:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_RUN_NUMBER:?}"
out="${GITHUB_OUTPUT:-/dev/stdout}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stderr}"
work="${WORK_DIR:-${RUNNER_TEMP:-/tmp}/fork-build}"
bundle="${BUNDLE_PATH:-${RUNNER_TEMP:-/tmp}/rebased-source/rebased.bundle}"
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
upstream_url="https://github.com/$UPSTREAM_REPO"
fork_url="https://github.com/$GITHUB_REPOSITORY"

upstream_sha=$(git ls-remote "$upstream_url.git" refs/heads/main | cut -f1)
feature_sha=$(git ls-remote "$fork_url.git" "refs/heads/$FEATURE_BRANCH" | cut -f1)
if [[ -z "$upstream_sha" || -z "$feature_sha" ]]; then
  echo "::error::Could not resolve $UPSTREAM_REPO main or $GITHUB_REPOSITORY $FEATURE_BRANCH."
  exit 1
fi
marker="<!-- fork-build upstream=$upstream_sha feature=$feature_sha -->"
{
  echo "upstream_sha=$upstream_sha"
  echo "feature_sha=$feature_sha"
  echo "marker=$marker"
} >> "$out"

# Every published fork build carries a marker naming the two commits it was built from.
last_marker=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=30" \
  --jq '[.[] | select(.draft | not) | .body // "" | select(contains("<!-- fork-build "))][0] // ""' |
  grep -o '<!-- fork-build [^>]*-->' || true)
if [[ "$last_marker" == "$marker" ]]; then
  echo "build=false" >> "$out"
  {
    echo "## Nothing new"
    echo
    echo "Upstream main (\`${upstream_sha:0:10}\`) and \`$FEATURE_BRANCH\` (\`${feature_sha:0:10}\`) match the last published fork build, so this run builds nothing."
  } >> "$summary"
  exit 0
fi

rm -rf "$work"
git init -q "$work"
cd "$work"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git config core.longpaths true
git config merge.json-keys.driver "node '$script_dir/merge-json-keys.mjs' %O %A %B"
echo "apps/*/src/i18n/translations/*.json merge=json-keys" > .git/info/attributes
git fetch -q --filter=blob:none --no-tags "$upstream_url.git" "$upstream_sha"
git fetch -q --filter=blob:none --no-tags "$fork_url.git" "$feature_sha"
base_sha=$(git merge-base "$feature_sha" "$upstream_sha")
upstream_new=$(git rev-list --count "$base_sha..$upstream_sha")
feature_count=$(git rev-list --count "$base_sha..$feature_sha")
compare_url="$upstream_url/compare/$base_sha...$upstream_sha"

# Root files only: the rebase works in the index, and conflicts land on disk.
git sparse-checkout set --cone
git checkout -q -b fork-build "$feature_sha"
if ! git rebase -q "$upstream_sha" > rebase.log 2>&1; then
  cat rebase.log
  stopped=$(git log -1 --format='%h %s' REBASE_HEAD 2>/dev/null || echo unknown)
  conflicts=$(git diff --name-only --diff-filter=U)
  {
    echo "## Rebase conflict"
    echo
    echo "\`$FEATURE_BRANCH\` (\`${feature_sha:0:10}\`, $feature_count commits) does not rebase onto $UPSTREAM_REPO main (\`${upstream_sha:0:10}\`)."
    echo
    echo "Stopped at feature commit: \`$stopped\`"
    echo
    echo "Conflicting files:"
    echo
    while IFS= read -r file; do [[ -n "$file" ]] && echo "- \`$file\`"; done <<< "$conflicts"
    echo
    echo "Upstream commits since the branch's base: \`${base_sha:0:10}..${upstream_sha:0:10}\` ($upstream_new commits, [compare]($compare_url))."
    echo
    echo "Rebase \`$FEATURE_BRANCH\` onto upstream main locally, resolve these files, and push it. The next run builds it."
  } >> "$summary"
  git rebase --abort || true
  echo "::error::$FEATURE_BRANCH conflicts with $UPSTREAM_REPO main in: $(echo $conflicts)"
  exit 1
fi

rebased_sha=$(git rev-parse HEAD)
# The bundle needs the feature's blobs, which the blob-less fetch has not
# downloaded yet; the diff fetches them in one batch.
git diff --stat "$upstream_sha" HEAD
mkdir -p "$(dirname "$bundle")"
git bundle create -q "$bundle" fork-build "^$upstream_sha"

desktop_version=$(git show HEAD:apps/desktop/package.json | jq -r .version)
IFS=. read -r major minor patch <<< "${desktop_version%%[-+]*}"
# Upstream nightlies are <next patch>-nightly.<date>.<run>. A fork run number
# offset by 100000 sorts above any upstream nightly of the same day.
version="$major.$minor.$((patch + 1))-nightly.$(date -u +%Y%m%d).$((100000 + GITHUB_RUN_NUMBER))"

{
  echo "build=true"
  echo "base_sha=$base_sha"
  echo "rebased_sha=$rebased_sha"
  echo "version=$version"
} >> "$out"
{
  echo "## Building $version"
  echo
  echo "- Upstream main: [\`${upstream_sha:0:10}\`]($upstream_url/commit/$upstream_sha), $upstream_new commits past the branch's base \`${base_sha:0:10}\` ([compare]($compare_url))"
  echo "- \`$FEATURE_BRANCH\`: [\`${feature_sha:0:10}\`]($fork_url/commit/$feature_sha), $feature_count commits"
  echo "- Rebased commit (built, not pushed): \`${rebased_sha:0:10}\`"
} >> "$summary"
