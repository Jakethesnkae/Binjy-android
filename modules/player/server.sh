#!/bin/bash
# Fetches Mizly itself for the app that needs no server. Mizly's own repository makes it, and the owner signs what each file must be.
set -euo pipefail
cd "$(dirname "$0")/android"
from=https://github.com/Mizlytv/Mizly/releases/download/apps
to=$(mktemp -d); curl -fsSL $from/signed.txt -o $to/signed
sed '$d' $to/signed >$to/said; sed -n '$s/^signature //p' $to/signed | base64 -d >$to/signature
# The other half of this key is only on the owner's server
printf -- '-----BEGIN PUBLIC KEY-----\n%s\n-----END PUBLIC KEY-----\n' MCowBQYDK2VwAyEAKe2lJmuH+eFX5JRNinZaqQuQWJu24T7qIzuYJ82SxYg= >$to/key
openssl pkeyutl -verify -rawin -pubin -inkey $to/key -in $to/said -sigfile $to/signature
while read -r go android; do
  mkdir -p server/$android && curl -fsSL $from/mizly-android-$go -o server/$android/libmizly.so
  grep -q "$(sha256sum server/$android/libmizly.so | cut -d' ' -f1)  mizly-android-$go" $to/said
done <<< "arm64 arm64-v8a
arm armeabi-v7a
amd64 x86_64
386 x86"
