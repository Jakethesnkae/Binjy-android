# Working on Mizly for Android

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
