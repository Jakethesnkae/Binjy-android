# Mizly for Android and Android TV

Two apps: one for phones and tablets, and one for TVs. They connect to your own Plex, Jellyfin, Emby and Silo. There is no login: [Mizly](https://github.com/Mizlytv/Mizly) itself runs
inside them, and your servers and settings stay on your device.

## Install

Download [Mizly-android.apk](https://github.com/Mizlytv/Mizly-android/releases/latest/download/Mizly-android.apk) and open it. Android asks once whether your
browser may install apps. It needs Android 8 or newer.

On Android TV and Fire TV it's [Mizly-tv.apk](https://github.com/Mizlytv/Mizly-android/releases/latest/download/Mizly-tv.apk). Get it with the app *Downloader*, or run `adb install Mizly-tv.apk` from a
computer. Up to 0.14 one app did both. A TV that has that one needs the new one installed beside it, and your servers added once more. Then remove the old one.

## What the app adds to the website

- **TV:** arrows move around, OK opens, plays and pauses, left and right skip 10 seconds, and Back closes.
- **Phone:** full-screen video turns sideways, Back closes what's open, and invite links go out through Android's share sheet.
- **Adding a server:** Emby, Jellyfin and Silo on the same network show up by themselves, if your Mizly can reach them too.
- **Watch together links:** `mizly.org/join#39A-7M3` opens the app right in the room.
- **Invite links:** the room page has *Open in the Mizly app*. A link to a Mizly other than yours asks first.
- **Settings, Change Mizly:** switches to another address.

Google sign-in doesn't work inside apps. To get a password for such an account, use *Forgot your password?*.

An address without `http://` or `https://` in front gets `https`, except for ones at home such as `192.168.1.20:8000`. Over plain `http`, anyone on
the same network could read what's sent, so use `https` outside your home.

## How films play

Originals play in **ExoPlayer**, straight from your media server, with the device's own video chip. That's what makes HDR, Dolby Vision and sound to a receiver
possible, as far as the device supports them. Sound that neither the device nor its receiver takes, such as TrueHD and DTS on most phones, is decoded by
**FFmpeg** in the app, and Dolby Vision from 4K discs (profile 7) plays as HDR10 where the device can't show it. If ExoPlayer can't play a film's picture, sound or subtitles, Mizly's page plays it instead, as in a browser. It also
plays films that your server converts, and draws styled (ASS) subtitles. This needs a Mizly from December 26, 2026 or later; with an older one, the page plays everything.

## Build it yourself

The app is written in TypeScript with React Native. Expo makes the Android project, Java included, from `app.config.ts` whenever it's needed, so it isn't
kept here. The one exception is `modules/player`, a little Kotlin that puts Google's ExoPlayer on the screen and listens for servers. With Node 24, JDK 17 and the Android SDK with NDK 27:

```sh
npm ci
bash modules/player/sound.sh   # once, on Linux: FFmpeg for TrueHD, DTS and Dolby Digital (the app works without it too)
npx expo run:android --variant release
```

- `src/App.tsx`: the address screen, links and the Back key
- `src/page.ts`: what the app adds to Mizly's page
- `src/address.ts`: which addresses are accepted, and whether Mizly answers there

GitHub builds every change to `main` and uses the app on an emulated phone and TV (`test/run.ts`), against a real Mizly and a made-up Jellyfin.
If all of that works, a new version number in `package.json` becomes a draft, and a release once the owner has signed it with `sudo mizly-release` on their server ([how](https://github.com/Mizlytv/Mizly/blob/main/docs/development.md#signing)).

The app includes parts of [FFmpeg](https://ffmpeg.org) 6.1.7 under the LGPL 2.1, and Google's Media3 under the Apache License 2.0. `modules/player/sound.sh` gets and builds both sources.

## The kinds

- **Mizly-android.apk** and **Mizly-tv.apk**, under [the newest release](https://github.com/Mizlytv/Mizly-android/releases/latest), have Mizly inside them. It runs as a program of its own on the device
  (`modules/player/server.sh` fetches it, `Server.kt` starts it), only for this app. Building with `MIZLY_ALONE=1` makes the one for phones, and with `MIZLY_TV=1` too the one for TVs.
- **Mizly-google-play.aab** and **Mizly-tv-google-play.aab**, next to them, are the same apps for Google Play, where they're called `org.mizly.app` and `org.mizly.tv`. `MIZLY_PLAY=1` makes them. To Android these are
  other apps, so a device can have both.
- **mizly.apk**, under [the test build](https://github.com/Mizlytv/Mizly-android/releases/tag/test), opens a Mizly on a server instead, such as one you run yourself. It runs on phones and TVs alike. That one has accounts, invite links
  and watching together. *Change Mizly* in its settings switches to another address.

## License

[MIT](LICENSE)
