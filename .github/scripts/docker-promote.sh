#!/usr/bin/env bash
set -euo pipefail
image="$IMAGE_PREFIX/$PRODUCT"
[[ $DIGEST =~ ^sha256:[0-9a-f]{64}$ ]]
jq -e --arg tag "$RELEASE_TAG" '.[0] == $tag and length >= 3' <<< "${TAGS:?Missing promotion tags}"
mapfile -t tags < <(jq -r '.[]' <<< "$TAGS")
latest=false
for tag in "${tags[@]}"; do
  ref="$image:$tag"
  # Older retries must not roll a moving alias back. Existing images may
  # predate index annotations, so read the platform's OCI version label.
  if [[ $tag == latest || ( $tag == "${tags[1]}" && "${tags[1]}" =~ ^v[0-9]+\.[0-9]+$ ) ]]; then
    if config=$(docker buildx imagetools inspect --format '{{json .Image}}' "$ref" 2>inspect.err); then
      current=$(jq -er '."linux/amd64".config.Labels["org.opencontainers.image.version"]
        | capture("^(?<version>v[0-9]+\\.[0-9]+\\.[0-9]+)(-.*)?$").version' <<< "$config")
      if [[ $(printf '%s\n' "$current" "$VERSION" | sort -V | tail -1) != "$VERSION" ]]; then
        echo "Kept newer $ref ($current)" >> "$GITHUB_STEP_SUMMARY"
        continue
      fi
    elif ! grep -Eqi 'manifest unknown|not found|404' inspect.err; then
      cat inspect.err >&2
      exit 1
    fi
  fi
  # Copy the signed index verbatim; rebuilding it could change its digest.
  docker buildx imagetools create --tag "$ref" "$image@$DIGEST"
  docker buildx imagetools inspect --format '{{json .Manifest}}' "$ref" |
    jq -e --arg digest "$DIGEST" '.digest == $digest'
  echo "Verified \`$ref\` → \`$DIGEST\`" >> "$GITHUB_STEP_SUMMARY"
  if [[ $tag == latest ]]; then latest=true; fi
done
echo "latest=$latest" >> "$GITHUB_OUTPUT"
