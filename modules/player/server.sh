#!/bin/bash
# Fetches Mizly itself for the app that needs no server. Mizly's own repository makes it at every change.
set -euo pipefail
cd "$(dirname "$0")/android"
from=https://github.com/Jakethesnkae/Mizly/releases/download/apps
curl -fsSL $from/sums.txt -o /tmp/sums.txt
while read -r go android; do
  mkdir -p server/$android && curl -fsSL $from/mizly-android-$go -o server/$android/libmizly.so
  grep -q "$(sha256sum server/$android/libmizly.so | cut -d' ' -f1)  mizly-android-$go" /tmp/sums.txt
done <<< "arm64 arm64-v8a
arm armeabi-v7a
amd64 x86_64
386 x86"
