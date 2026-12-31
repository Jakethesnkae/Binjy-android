#!/bin/bash
# Builds dolby/ into android/dolby, for films from 4K discs on devices with Dolby Vision. Needs Rust, and $ANDROID_HOME with an NDK in it.
set -euo pipefail
cd "$(dirname "$0")/dolby"
API=26 OUT=../android/dolby/jniLibs TOOLS=$(ls -d "$ANDROID_HOME"/ndk/* | sort -V | tail -1)/toolchains/llvm/prebuilt/linux-x86_64/bin
rm -rf ../android/dolby
while read -r abi target clang; do
  rustup target add $target
  name=${target^^}; export "CARGO_TARGET_${name//-/_}_LINKER=$TOOLS/$clang$API-clang" "CARGO_TARGET_${name//-/_}_RUSTFLAGS=-Clink-arg=-Wl,-z,max-page-size=16384"
  cargo build --locked --release --target $target
  mkdir -p $OUT/$abi && cp target/$target/release/libmizlydolby.so $OUT/$abi/
done <<< "arm64-v8a aarch64-linux-android aarch64-linux-android
armeabi-v7a armv7-linux-androideabi armv7a-linux-androideabi
x86_64 x86_64-linux-android x86_64-linux-android
x86 i686-linux-android i686-linux-android"
