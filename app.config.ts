import {copyFileSync, mkdirSync} from "node:fs"
import type {ExpoConfig} from "expo/config"
import {AndroidConfig, withAndroidColors, withAndroidManifest, withAndroidStyles, withDangerousMod, type ConfigPlugin} from "expo/config-plugins"
import {version} from "./package.json"

// Expo makes the Android project from this file, so there is no Java to keep here. The one Kotlin file is ExoPlayer's, in modules/player.

// With Mizly inside, there are two apps: one for phones and tablets, and with MIZLY_TV one for TVs. The one for a server of your own runs on both.
const {MIZLY_ALONE: ALONE, MIZLY_TV: TV, MIZLY_PLAY: PLAY} = process.env, PHONE = ALONE && !TV

/** A TV lists only apps that ask for its launcher and bring a banner. An app that says nothing about touch is for touch screens, so stores keep it off TVs. */
const withTV: ConfigPlugin = config => withDangerousMod(withAndroidManifest(config, c => {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults), main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults)
  main.$["android:supportsPictureInPicture"] = "true"
  // Turning the device or connecting a remote must not start the app over, because that would leave the room.
  main.$["android:configChanges"] += "|navigation|density|fontScale|layoutDirection|locale"
  app.$["android:largeHeap"] = "true"   // the film is loaded ahead into it
  if (PHONE) return c
  app.$["android:banner"] = "@drawable/banner"
  main["intent-filter"]!.find(f => f.category?.some(k => k.$["android:name"] === "android.intent.category.LAUNCHER"))!.category!.push({$: {"android:name": "android.intent.category.LEANBACK_LAUNCHER"}})
  c.modResults.manifest["uses-feature"] = ["android.hardware.touchscreen", "android.software.leanback"].map(name => ({$: {"android:name": name, "android:required": TV && PLAY && name.endsWith("leanback") ? "true" : "false"}}))
  return c
}), ["android", c => {
  if (PHONE) return c
  const to = c.modRequest.platformProjectRoot + "/app/src/main/res/drawable-xhdpi"
  mkdirSync(to, {recursive: true}); copyFileSync("assets/banner.png", to + "/banner.png")
  return c
}])

/** Dark from the first moment, dialogs included. */
const withDark: ConfigPlugin = config => withAndroidColors(withAndroidStyles(config, c => {
  const [app, launch] = ["AppTheme", "Theme.App.SplashScreen"].map(name => c.modResults.resources.style!.find(s => s.$.name === name)!)
  app.$.parent = "Theme.AppCompat.NoActionBar"
  app.item.push({$: {name: "android:windowLayoutInDisplayCutoutMode", "tools:targetApi": "30"}, _: "always"})   // also beside the camera
  launch.item = [{$: {name: "android:windowBackground"}, _: "@color/ground"}]
  return c
}), c => { c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, {name: "ground", value: "#101012"}); return c })

const config: ExpoConfig = {
  name: TV ? "Mizly TV" : "Mizly",
  slug: "mizly",
  version,
  scheme: "mizly",   // "Open in the Mizly app" on invite links: mizly:https://address/#/room/…
  icon: "assets/icon.png",
  platforms: ["android"],
  android: {
    // Google Play has it under Mizly's own name. The others keep the old one, because Android only installs an update over an app with the same name.
    package: (PLAY ? "org.mizly." : "io.github.jakethesnkae.mizly") + (TV ? PLAY ? "tv" : ".tv" : PLAY ? "app" : ""),
    versionCode: 26,
    allowBackup: false,
    adaptiveIcon: {foregroundImage: "assets/icon-front.png", backgroundColor: "#6b4dff"},
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.VIBRATE"],
  },
  plugins: [
    // Plain http is allowed because many people run Mizly at home without a certificate.
    ["expo-build-properties", {android: {minSdkVersion: 26, usesCleartextTraffic: true, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true, useLegacyPackaging: true}}],
  ],
}
export default withDark(withTV(config))
