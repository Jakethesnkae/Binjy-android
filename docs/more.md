# More about the Android apps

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
