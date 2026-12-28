import {copyFileSync, mkdirSync} from "node:fs"
import type {ExpoConfig} from "expo/config"
import {AndroidConfig, withAndroidColors, withAndroidManifest, withAndroidStyles, withDangerousMod, withXcodeProject, type ConfigPlugin} from "expo/config-plugins"
import {version} from "./package.json"

// Expo makes the Android and iPhone projects from this file, so there is no Java or Objective-C to keep here. What talks to the players is in modules/player.

/** One app for phones, tablets and TVs: a TV lists only apps that ask for its launcher and bring a banner. */
const withTV: ConfigPlugin = config => withDangerousMod(withAndroidManifest(config, c => {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults), main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults)
  // Turning the device or connecting a remote must not start the app over, because that would leave the room.
  main.$["android:configChanges"] += "|navigation|density|fontScale|layoutDirection|locale"
  app.$["android:largeHeap"] = "true"   // the film is loaded ahead into it
  app.$["android:banner"] = "@drawable/banner"
  main["intent-filter"]!.find(f => f.category?.some(k => k.$["android:name"] === "android.intent.category.LAUNCHER"))!.category!.push({$: {"android:name": "android.intent.category.LEANBACK_LAUNCHER"}})
  c.modResults.manifest["uses-feature"] = ["android.hardware.touchscreen", "android.software.leanback"].map(name => ({$: {"android:name": name, "android:required": "false"}}))
  return c
}), ["android", c => {
  const to = c.modRequest.platformProjectRoot + "/app/src/main/res/drawable-xhdpi"
  mkdirSync(to, {recursive: true}); copyFileSync("assets/banner.png", to + "/banner.png")
  return c
}])

/** Dark from the first moment, dialogs included. */
const withDark: ConfigPlugin = config => withAndroidColors(withAndroidStyles(config, c => {
  const [app, launch] = ["AppTheme", "Theme.App.SplashScreen"].map(name => c.modResults.resources.style!.find(s => s.$.name === name)!)
  app.$.parent = "Theme.AppCompat.NoActionBar"
  launch.item = [{$: {name: "android:windowBackground"}, _: "@color/ground"}]
  return c
}), c => { c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, {name: "ground", value: "#101012"}); return c })

/** AetherEngine comes as a Swift package, which Expo has no setting for. */
const withAether: ConfigPlugin = config => withXcodeProject(config, c => {
  const all = c.modResults.hash.project.objects, own = c.modResults.getFirstTarget()
  const add = (kind: string, id: string, name: string, value: object) => { (all[kind] ??= {})[id] = {isa: kind, ...value}; all[kind][id + "_comment"] = name; return {value: id, comment: name} }
  const from = add("XCRemoteSwiftPackageReference", "AE7E00000000000000000001", "AetherEngine", {repositoryURL: '"https://github.com/superuser404notfound/AetherEngine"', requirement: {kind: "exactVersion", version: "7.87.0"}})
  const product = add("XCSwiftPackageProductDependency", "AE7E00000000000000000002", "AetherEngine", {package: from.value, productName: "AetherEngine"})
  const linked = add("PBXBuildFile", "AE7E00000000000000000003", "AetherEngine in Frameworks", {productRef: product.value})
  const project = c.modResults.getFirstProject().firstProject, target = all.PBXNativeTarget[own.uuid]
  ;(project.packageReferences ??= []).push(from); (target.packageProductDependencies ??= []).push(product)
  c.modResults.pbxFrameworksBuildPhaseObj(own.uuid).files.push(linked)
  return c
})

// Mizly Test has Mizly itself inside it and needs no server. It installs next to the usual app.
const ALONE = !!process.env.MIZLY_ALONE

const SIDES = ["Portrait", "LandscapeLeft", "LandscapeRight", "PortraitUpsideDown"].map(s => "UIInterfaceOrientation" + s)

const config: ExpoConfig = {
  name: ALONE ? "Mizly Test" : "Mizly",
  slug: "mizly",
  version: ALONE ? "0.7.3" : version,
  scheme: ALONE ? "mizlytest" : "mizly",   // "Open in the Mizly app" on invite links: mizly:https://address/#/room/…
  icon: "assets/icon.png",
  platforms: ["android", "ios"],
  android: {
    package: "io.github.jakethesnkae.mizly" + (ALONE ? ".test" : ""),
    versionCode: ALONE ? 15 : 14,
    allowBackup: false,
    adaptiveIcon: {foregroundImage: "assets/icon-front.png", backgroundColor: "#6b4dff"},
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.VIBRATE"],
  },
  ios: {
    bundleIdentifier: "io.github.jakethesnkae.mizly",
    buildNumber: "1",
    deploymentTarget: "17.4",   // what AetherEngine needs
    supportsTablet: true, requireFullScreen: true,   // iPads only let an app turn the screen when it has all of it
    infoPlist: {
      UIUserInterfaceStyle: "Dark",
      UISupportedInterfaceOrientations: SIDES.slice(0, 3), "UISupportedInterfaceOrientations~ipad": SIDES,
      NSAppTransportSecurity: {NSAllowsArbitraryLoads: true},   // the same as Android's plain http, below
      NSLocalNetworkUsageDescription: "So films come straight from your media server when you're at home.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  experiments: {inlineModules: {watchedDirectories: ["modules/player/apple"]}},   // built into the app itself, next to the Swift package it needs
  plugins: [
    // Plain http is allowed because many people run Mizly at home without a certificate.
    ["expo-build-properties", {android: {minSdkVersion: 26, usesCleartextTraffic: true, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true, useLegacyPackaging: true}}],
  ],
}
export default withAether(withDark(withTV(config)))
