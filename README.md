# Binjy for Android and Android TV

One app for phones, tablets and TVs. It starts with `app.metadb.net` filled in as the address, and any other
[Binjy](https://github.com/Jakethesnkae/Binjy) works too. After that it opens full screen by itself.

## Install the test build

Download `binjy.apk` from [Releases](https://github.com/Jakethesnkae/Binjy-android/releases) and open it. Android asks once whether your
browser may install apps. It needs Android 8 or newer.

On a TV, send the file over with an app such as *Send files to TV*, or run `adb install binjy.apk` from a computer.

The remote control, subtitles and sharing need a Binjy from December 25, 2026 or later.

## What the app adds to the website

- **TV:** arrows move around, OK opens, plays and pauses, left and right skip 10 seconds, and Back closes.
- **Phone:** full-screen video turns sideways, Back closes what's open, and invite links go out through Android's share sheet.
- **Invite links:** the room page has *Open in the Binjy app*. A link to a Binjy other than yours asks first.
- **Settings, Change Binjy:** switches to another address.

Google sign-in doesn't work inside apps. To get a password for such an account, use *Forgot your password?*.

An address without `http://` or `https://` in front gets `https`, except for ones at home such as `192.168.1.20:8000`. Over plain `http`, anyone on
the same network could read what's sent, so use `https` outside your home.

## Build it yourself

The app is written in TypeScript with React Native. Expo makes the Android project, Java included, from `app.config.ts` whenever it's needed, so it isn't
kept here. With Node 24, JDK 17 and the Android SDK:

```sh
npm ci
npx expo run:android --variant release
```

- `src/App.tsx`: the address screen, links and the Back key
- `src/page.ts`: what the app adds to Binjy's page
- `src/address.ts`: which addresses are accepted, and whether Binjy answers there

GitHub builds every change to `main` and uses the app on an emulated phone and TV (`test/run.ts`), against a real Binjy and a made-up Jellyfin.
If all of that works, the build replaces the one under Releases.
