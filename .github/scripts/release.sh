#!/usr/bin/env bash
# Release bot for .github/workflows/release.yml. Usage: release.sh offer|decide|publish
set -euo pipefail
# From the workflow: PR, TITLE, EVENT, SENDER, TAG, GH_TOKEN.

marker='<!-- release-bot -->'
done_marker='<!-- release-bot:done -->'
image="ghcr.io/${GITHUB_REPOSITORY,,}"

conventional='^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: .+'

# Conventional-commit title -> major|minor|patch.
bump_for() {
  local re='^([a-z]+)(\([^)]*\))?(!)?: '
  if [[ $1 =~ $re ]]; then
    [[ -n ${BASH_REMATCH[3]} ]] && echo major && return
    [[ ${BASH_REMATCH[1]} == feat ]] && echo minor && return
  fi
  echo patch
}

latest_tag() {
  git tag -l 'v*.*.*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1 || true
}

next_tag() {
  local major minor patch
  IFS=. read -r major minor patch <<<"${1#v}"
  case $2 in
  major) echo "v$((major + 1)).0.0" ;;
  minor) echo "v$major.$((minor + 1)).0" ;;
  *) echo "v$major.$minor.$((patch + 1))" ;;
  esac
}

# Prints the bot comment's id, or nothing.
comment_id() {
  gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" --paginate \
    --jq ".[] | select(.user.login == \"github-actions[bot]\" and (.body | contains(\"$marker\"))) | .id" |
    head -1
}

set_comment() {
  local id=$1 body=$2
  if [[ -n $id ]]; then
    gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -f body="$body" >/dev/null
  else
    gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" -f body="$body" >/dev/null
  fi
}

output() { echo "$1=$2" >>"$GITHUB_OUTPUT"; }

# Post or refresh the comment with the bump this title implies; keeps the box's state.
offer() {
  local id body box=' ' bump current
  id=$(comment_id)
  if [[ -n $id ]]; then
    body=$(gh api "repos/$GITHUB_REPOSITORY/issues/comments/$id" --jq .body)
    [[ $body == *"$done_marker"* ]] && return
    [[ $body == *'- [x]'* ]] && box=x
  fi
  bump=$(bump_for "${TITLE:?}")
  current=$(latest_tag)
  local note=''
  [[ $TITLE =~ $conventional ]] ||
    note=$'\n> [!WARNING]\n> The title isn\'t [Conventional Commits](https://www.conventionalcommits.org) style, so this counts as a patch.\n'
  set_comment "$id" "$marker
**Release:** the title makes this a **$bump** bump: ${current:-none yet} → **$(next_tag "${current:-v0.0.0}" "$bump")**.
(\`feat:\` is minor, \`type!:\` is major, anything else is a patch.)
$note
- [$box] Release this pull request: tick before merging to release on merge, or after to release now."
}

# Tag the merge commit if the box is ticked and the PR is merged. Outputs tag (empty: nothing to do).
decide() {
  if [[ $EVENT == push ]]; then
    output tag "$GITHUB_REF_NAME"
    return
  fi

  local pr merged sha title id body tag
  pr=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR")
  merged=$(jq -r .merged <<<"$pr")
  sha=$(jq -r .merge_commit_sha <<<"$pr")
  title=$(jq -r .title <<<"$pr")
  [[ $merged == true ]] || { echo "Not merged yet; the release happens on merge."; return; }

  id=$(comment_id)
  [[ -n $id ]] || { echo "No release comment."; return; }
  body=$(gh api "repos/$GITHUB_REPOSITORY/issues/comments/$id" --jq .body)
  [[ $body == *'- [x]'* && $body != *"$done_marker"* ]] || { echo "Box not ticked."; return; }

  if [[ $EVENT == issue_comment ]]; then
    local perm
    perm=$(gh api "repos/$GITHUB_REPOSITORY/collaborators/$SENDER/permission" --jq .permission)
    [[ $perm == admin || $perm == maintain || $perm == write ]] ||
      { echo "$SENDER can't release."; return; }
  fi

  tag=$(git tag --points-at "$sha" | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1 || true)
  if [[ -n $tag ]]; then
    echo "$sha is already $tag."
    return
  fi

  local current
  current=$(latest_tag)
  tag=$(next_tag "${current:-v0.0.0}" "$(bump_for "$title")")
  git config user.name "github-actions[bot]"
  git config user.email "41898283+github-actions[bot]@users.noreply.github.com"
  git tag -a "$tag" -m "$title (#$PR)" "$sha"
  git push origin "$tag"
  output tag "$tag"
}

# Publish the GitHub release and mark the comment released.
publish() {
  local url
  # A release made by hand in the GitHub UI already exists.
  url=$(gh release view "$TAG" --json url --jq .url 2>/dev/null ||
    gh release create "$TAG" --verify-tag --generate-notes)
  [[ -n ${PR:-} ]] || return 0
  set_comment "$(comment_id)" "$marker $done_marker
**Released [$TAG]($url)**: \`$image:$TAG\`

- [x] Release this pull request"
}

case ${1:-} in
offer) offer ;;
decide) decide ;;
publish) publish ;;
*)
  echo "usage: $0 offer|decide|publish" >&2
  exit 2
  ;;
esac
