#!/usr/bin/env bash
set -euo pipefail

image="$IMAGE_PREFIX/$PRODUCT"
candidate="$image:candidate-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
expected=$(jq -er 'length | select(. > 0)' <<< "$MATRIX")
shopt -s nullglob
artifacts=(digests/*)
[[ ${#artifacts[@]} == "$expected" ]] || { echo "::error::Unexpected digest count"; exit 1; }

sources=()
while read -r scope; do
  digest=$(cat "digests/digest-$scope/$scope.txt")
  [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "::error::Invalid digest for $scope"; exit 1; }
  sources+=("$image@$digest")
done < <(jq -r '.[].scope' <<< "$MATRIX")
[[ $(printf '%s\n' "${sources[@]}" | sort -u | wc -l) == "$expected" ]]

docker buildx imagetools create --tag "$candidate" --metadata-file create.json \
  --annotation "index:org.opencontainers.image.revision=$REVISION" \
  --annotation "index:org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
  --annotation "index:org.opencontainers.image.version=$RELEASE_TAG" \
  "${sources[@]}"
digest=$(jq -er '."containerimage.descriptor".digest | select(test("^sha256:[a-f0-9]{64}$"))' create.json)
docker buildx imagetools inspect --format '{{json .Manifest}}' "$candidate" > candidate.json
jq -e --arg digest "$digest" --argjson count "$expected" '
  .digest == $digest and .mediaType == "application/vnd.oci.image.index.v1+json"
  and (.manifests | length == $count)
' candidate.json
for i in "${!sources[@]}"; do
  platform=$(jq -r ".[$i].platform" <<< "$MATRIX")
  jq -e --arg platform "$platform" --arg digest "${sources[i]#*@}" '
    any(.manifests[]; .digest == $digest and
      .mediaType == "application/vnd.oci.image.manifest.v1+json" and
      (.platform.os + "/" + .platform.architecture) == $platform)
  ' candidate.json || { echo "::error::Candidate mismatch for $platform"; exit 1; }
done
echo "digest=$digest" >> "$GITHUB_OUTPUT"
echo "Validated \`$candidate\` ($expected platforms)" >> "$GITHUB_STEP_SUMMARY"
