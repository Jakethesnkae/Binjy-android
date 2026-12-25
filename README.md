# Watchcloud for Android and Android TV

One app for phones, tablets and TVs. It asks for the address of your [Watchcloud](https://github.com/Jakethesnkae/Watchcloud)
once, then shows it full screen.

## Install the test build

Download `watchcloud.apk` from [Releases](https://github.com/Jakethesnkae/Watchcloud-android/releases) and open it. Android asks once whether your
browser may install apps. It needs Android 8 or newer.

On a TV, send the file over with an app such as *Send files to TV*, or run `adb install watchcloud.apk` from a computer.

The remote control, subtitles and sharing need a Watchcloud from December 25, 2026 or later.

## What the app adds to the website

- **TV:** arrows move around, OK opens, plays and pauses, left and right skip 10 seconds, and Back closes.
- **Phone:** full-screen video turns sideways, Back closes what's open, and invite links go out through Android's share sheet.
- **Invite links:** the room page has *Open in the Watchcloud app*. A link to a Watchcloud other than yours asks first.
- **Settings, Change Watchcloud:** switches to another address.

Google sign-in doesn't work inside apps. To get a password for such an account, use *Forgot your password?*.

An address without `http://` or `https://` in front gets `https`, except for ones at home such as `192.168.1.20:8000`. Over plain `http`, anyone on
the same network could read what's sent, so use `https` outside your home.

## Build it yourself

With JDK 17 or newer and the Android SDK: `./gradlew assembleDebug`, or open the folder in Android Studio.

GitHub builds every change to `main` and uses the app on an emulated phone and TV (`test/run.mjs`), against a real Watchcloud and a made-up Jellyfin.
If all of that works, the build replaces the one under Releases.
