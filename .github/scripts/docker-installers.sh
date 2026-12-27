#!/usr/bin/env bash
set -euo pipefail
[[ $RELEASE_TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?$ ]]
for file in install.sh install.ps1; do
  [[ $(grep -c '^# __NOTPLOY_RELEASE_PIN__$' "$file") == 1 ]]
done
sed -i "s|^# __NOTPLOY_RELEASE_PIN__\$|NOTPLOY_VERSION=\"\${NOTPLOY_VERSION:-$RELEASE_TAG}\"|" install.sh
sed -i "s|^# __NOTPLOY_RELEASE_PIN__\$|if (-not \$env:NOTPLOY_VERSION) { \$env:NOTPLOY_VERSION = '$RELEASE_TAG' }|" install.ps1
bash -n install.sh
cp install.sh install-notploy.sh
chmod +x install.sh install-notploy.sh install.ps1
