#!/usr/bin/env bash
# Decides whether the fork needs a new web build. Finds the newest upstream
# desktop nightly tag, and when this fork has no release for that tag plus the
# current feature-branch commit (or FORCE=true), rebases the feature branch onto
# the tag locally (nothing is pushed) and bundles the rebased commits for the
# build job. Writes GitHub step outputs and the job summary.
set -euo pipefail

: "${UPSTREAM_REPO:?}" "${FEATURE_BRANCH:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_RUN_NUMBER:?}"
force="${FORCE:-false}"
out="${GITHUB_OUTPUT:-/dev/stdout}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stderr}"
work="${WORK_DIR:-${RUNNER_TEMP:-/tmp}/fork-build}"
bundle="${BUNDLE_PATH:-${RUNNER_TEMP:-/tmp}/rebased-source/rebased.bundle}"
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
upstream_url="https://github.com/$UPSTREAM_REPO"
fork_url="https://github.com/$GITHUB_REPOSITORY"

feature_sha=$(git ls-remote "$fork_url.git" "refs/heads/$FEATURE_BRANCH" | cut -f1)
if [[ -z "$feature_sha" ]]; then
  echo "::error::Could not resolve $GITHUB_REPOSITORY $FEATURE_BRANCH."
  exit 1
fi

# Desktop nightly tags are v<x.y.z>-nightly.<date>.<run>. Mobile and legacy
# tags (mobile-*, nightly-v*, android-nightly) do not match. The 40 highest
# versions are candidates; the newest by creation date among them is the tag
# the official nightly app was built from.
mapfile -t candidates < <(
  git ls-remote --tags --refs "$upstream_url.git" 'refs/tags/v*-nightly.*' |
    cut -f2 | sed 's#^refs/tags/##' |
    grep -E '^v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+$' |
    sort -V | tail -n 40
)
if ((${#candidates[@]} == 0)); then
  echo "::error::No v*-nightly.* tag found in $UPSTREAM_REPO."
  exit 1
fi

rm -rf "$work"
git init -q "$work"
cd "$work"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git config core.longpaths true
git config merge.json-keys.driver "node '$script_dir/merge-json-keys.mjs' %O %A %B"
echo "apps/*/src/i18n/translations/*.json merge=json-keys" > .git/info/attributes

refspecs=()
for tag in "${candidates[@]}"; do refspecs+=("+refs/tags/$tag:refs/tags/$tag"); done
git fetch -q --filter=blob:none --no-tags "$upstream_url.git" "${refspecs[@]}"
# creatordate is the tagger date of an annotated tag, else the commit date.
upstream_tag=$(git for-each-ref --sort=-creatordate --count=1 --format='%(refname:strip=2)' refs/tags)
upstream_sha=$(git rev-parse "refs/tags/$upstream_tag^{commit}")
tag_date=$(git for-each-ref --format='%(creatordate:iso-strict)' "refs/tags/$upstream_tag")

marker="<!-- fork-web-build upstream=$upstream_tag feature=$feature_sha -->"
release_tag="web-$upstream_tag-r$GITHUB_RUN_NUMBER"
{
  echo "upstream_tag=$upstream_tag"
  echo "upstream_sha=$upstream_sha"
  echo "feature_sha=$feature_sha"
  echo "marker=$marker"
  echo "release_tag=$release_tag"
} >> "$out"

# Every published per-build release carries a marker naming the upstream tag
# and the feature commit it was built from. web-latest is a moving copy.
already=false
if gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq '.[] | select((.draft | not) and .tag_name != "web-latest") | .body // ""' |
  grep -F -- "$marker" > /dev/null; then
  already=true
fi
if [[ "$already" == true && "$force" != true ]]; then
  echo "build=false" >> "$out"
  {
    echo "## Nothing new"
    echo
    echo "Newest upstream nightly is \`$upstream_tag\` and \`$FEATURE_BRANCH\` is at \`${feature_sha:0:10}\`; a release for that pair exists, so this run builds nothing. Run the workflow with \`force\` to build anyway."
  } >> "$summary"
  exit 0
fi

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
    echo "\`$FEATURE_BRANCH\` (\`${feature_sha:0:10}\`, $feature_count commits) does not rebase onto $UPSTREAM_REPO \`$upstream_tag\` (\`${upstream_sha:0:10}\`)."
    echo
    echo "Stopped at feature commit: \`$stopped\`"
    echo
    echo "Conflicting files:"
    echo
    while IFS= read -r file; do [[ -n "$file" ]] && echo "- \`$file\`"; done <<< "$conflicts"
    echo
    echo "Upstream commits since the branch's base: \`${base_sha:0:10}..${upstream_sha:0:10}\` ($upstream_new commits, [compare]($compare_url))."
    echo
    echo "Rebase \`$FEATURE_BRANCH\` onto \`$upstream_tag\` locally, resolve these files, and push it. The next run builds it."
  } >> "$summary"
  git rebase --abort || true
  echo "::error::$FEATURE_BRANCH conflicts with $UPSTREAM_REPO $upstream_tag in: $(echo $conflicts)"
  exit 1
fi

rebased_sha=$(git rev-parse HEAD)
# The bundle needs the feature's blobs, which the blob-less fetch has not
# downloaded yet; the diff fetches them in one batch.
git diff --stat "$upstream_sha" HEAD
mkdir -p "$(dirname "$bundle")"
git bundle create -q "$bundle" fork-build "^$upstream_sha"

{
  echo "build=true"
  echo "base_sha=$base_sha"
  echo "rebased_sha=$rebased_sha"
} >> "$out"
{
  echo "## Building the web app for $upstream_tag"
  echo
  echo "- Upstream tag: [\`$upstream_tag\`]($upstream_url/commit/$upstream_sha) (\`${upstream_sha:0:10}\`, created $tag_date), $upstream_new commits past the branch's base \`${base_sha:0:10}\` ([compare]($compare_url))"
  echo "- \`$FEATURE_BRANCH\`: [\`${feature_sha:0:10}\`]($fork_url/commit/$feature_sha), $feature_count commits"
  echo "- Rebased commit (built, not pushed): \`${rebased_sha:0:10}\`"
  echo "- Release tag: \`$release_tag\`$([[ "$already" == true ]] && echo " (forced; a release for this pair already exists)")"
} >> "$summary"
