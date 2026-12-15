#!/usr/bin/env bash
set -euo pipefail

fail() { echo "::error::$1" >&2; exit 1; }
[[ $RELEASE_TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-z][a-z0-9-]*)?$ ]] ||
  fail "Expected vX.Y.Z with an optional product suffix"
ref="refs/tags/$RELEASE_TAG"
requested=${REQUESTED_COMMIT:-}
if [[ $GITHUB_EVENT_NAME == workflow_dispatch ]]; then
  [[ $GITHUB_REF == "refs/heads/$DEFAULT_BRANCH" ]] || fail "Run Docker Publish from $DEFAULT_BRANCH"
  case "$OPERATION" in
    preview|create|rebuild) ;;
    *) fail "Unknown tag operation" ;;
  esac
else
  [[ $OPERATION == push && $GITHUB_REF == "$ref" ]] || fail "Unexpected tag event"
fi

if git show-ref --verify --quiet "$ref"; then
  [[ $OPERATION != create ]] || fail "Tag already exists. Use rebuild instead."
  [[ -z $requested ]] || fail "An existing tag already fixes the source commit"
  revision=$(git rev-parse --verify "$ref^{commit}")
  action=rebuild
else
  [[ $OPERATION == create || $OPERATION == preview ]] || fail "Tag not found. Use create instead."
  [[ -z $requested || $requested =~ ^[0-9a-f]{40}$ ]] || fail "Expected a full commit SHA"
  revision=$(git rev-parse --verify "${requested:-HEAD}^{commit}") || fail "Unknown commit"
  action=create
fi

if [[ $OPERATION == push ]]; then
  [[ $revision == "$GITHUB_SHA" ]] || fail "Tag changed after push"
else
  git merge-base --is-ancestor "$revision" HEAD || fail "Commit is not in $DEFAULT_BRANCH history"
fi
echo "revision=$revision" >> "$GITHUB_OUTPUT"
echo "## $OPERATION: $RELEASE_TAG ($action at $revision)" >> "$GITHUB_STEP_SUMMARY"
