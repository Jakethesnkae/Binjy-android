<div align="center">

# Mizly for Android and Android TV

Your Plex, Jellyfin, Emby and Silo in one app on your phone, tablet or TV.<br>Without an account and without a server.

<a href="https://github.com/Mizlytv/Mizly-android/releases/latest/download/Mizly-android.apk"><img src="docs/phone.svg" height="52" alt="Get Mizly for phones and tablets"></a>
<a href="https://github.com/Mizlytv/Mizly-android/releases/latest/download/Mizly-tv.apk"><img src="docs/tv.svg" height="52" alt="Get Mizly for Android TV and Fire TV"></a>

[mizly.org](https://mizly.org) · [All the apps](https://github.com/Mizlytv) · [Report a problem](https://github.com/Mizlytv/Mizly/issues/new)

<img src="docs/app.webp" width="880" alt="Mizly on an Android TV and on a phone: a film with its picture, and the page of another film">

</div>

## Install

**On a phone or tablet,** download the app and open it. Android asks once whether your browser may install apps. It needs Android 8 or newer.

**On Android TV and Fire TV,** get [Mizly-tv.apk](https://github.com/Mizlytv/Mizly-android/releases/latest/download/Mizly-tv.apk) with the app *Downloader*, or run `adb install Mizly-tv.apk` from a computer.

Up to 0.14 one app did both. A TV that has that one needs the new one installed beside it, and your servers added once more. Then remove the old one.

## Good to know

- **4K, HDR and Dolby Vision,** as far as your device supports them. Films play as the original file, straight from your media server.
- **Servers at home show up by themselves:** Emby, Jellyfin and Silo on the same network.
- **Your servers and settings stay on your device.**
- **Google sign-in doesn't work inside apps.** To get a password for such an account, use *Forgot your password?*.

[More about the apps](docs/more.md) · [Working on them](docs/development.md)

## License

Mizly doesn't come with any films, and isn't made or endorsed by Plex, Jellyfin, Emby or Silo.

[MIT](LICENSE). The app includes parts of [FFmpeg](https://ffmpeg.org) 6.1.7 under the LGPL 2.1, and Google's Media3 under the Apache License 2.0.
