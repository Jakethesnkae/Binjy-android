#!/bin/bash
# Builds Google's FFmpeg sound decoder for ExoPlayer into android/ffmpeg, for sound that a device has no decoder for: TrueHD, DTS, Dolby Digital.
# Google has the code but no ready-made file. Media3's version must be the one in android/build.gradle. Needs $ANDROID_HOME with an NDK in it.
set -euo pipefail
MEDIA3=1.9.1 FFMPEG=n6.1.7 API=26   # not FFmpeg 6.0, which Google names: it can't play TrueHD in stereo
OUT=$(cd "$(dirname "$0")" && pwd)/android/ffmpeg WORK=$(mktemp -d)
NDK=$(ls -d "$ANDROID_HOME"/ndk/27.* | sort -V | tail -1) HOST=linux-x86_64
git clone -q --depth 1 -b $MEDIA3 --filter=blob:none --sparse https://github.com/androidx/media "$WORK/media" && git -C "$WORK/media" sparse-checkout set libraries/decoder_ffmpeg
MODULE=$WORK/media/libraries/decoder_ffmpeg
git clone -q --depth 1 -b $FFMPEG https://github.com/FFmpeg/FFmpeg "$MODULE/src/main/jni/ffmpeg"
bash "$MODULE/src/main/jni/build_ffmpeg.sh" "$MODULE/src/main" "$NDK" $HOST $API ac3 eac3 dca mlp truehd mp3 alac
rm -rf "$OUT" && mkdir -p "$OUT"
cp -r "$MODULE/src/main/java" "$MODULE/proguard-rules.txt" "$OUT" && rm "$OUT/java/androidx/media3/decoder/ffmpeg/package-info.java"
cd "$MODULE/src/main/jni"
for to in armeabi-v7a:armv7a-linux-androideabi arm64-v8a:aarch64-linux-android x86:i686-linux-android x86_64:x86_64-linux-android; do
  abi=${to%%:*} lib=ffmpeg/android-libs/${to%%:*}
  mkdir -p "$OUT/jniLibs/$abi"
  "$NDK/toolchains/llvm/prebuilt/$HOST/bin/${to#*:}$API-clang++" -std=c++11 -O2 -fPIC -shared -s -static-libstdc++ -I ffmpeg ffmpeg_jni.cc $lib/libswresample.a $lib/libavcodec.a $lib/libavutil.a \
    -landroid -llog -lm -Wl,-Bsymbolic -Wl,-z,max-page-size=16384 -o "$OUT/jniLibs/$abi/libffmpegJNI.so"
done
rm -rf "$WORK"
