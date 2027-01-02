// Uses the real app on a running emulator, against a real Mizly and a made-up Jellyfin: node test/run.ts phone|tv
// Expects ./tested.apk, a built ./mizly/mizly, ffmpeg and adb.
import {execFileSync, spawn} from "node:child_process"
import {createServer} from "node:http"
import {mkdirSync, mkdtempSync, readFileSync} from "node:fs"
import {writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {chromecast} from "./chromecast.ts"

const tv = process.argv[2] === "tv", ALONE = process.argv[3] === "alone", APP = "io.github.jakethesnkae.mizly" + (tv && ALONE ? ".tv" : ""), HOST = "10.0.2.2:8000"
const work = mkdtempSync(tmpdir() + "/media-"), pictures = new URL("pictures/", import.meta.url).pathname, notes: string[] = []
mkdirSync(pictures, {recursive: true})
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, {maxBuffer: 1 << 28, timeout: 120000, stdio: ["ignore", "pipe", "pipe"]})
const adb = (...args: string[]) => run("adb", ...args).toString()
const sleep = (s: number) => new Promise(ok => setTimeout(ok, s * 1000))
const said = (e: unknown) => e instanceof Error ? e.message : String(e)
const note = (what: string, value: unknown) => { console.log(what, value); notes.push(`${what}: ${value}`) }

// ---------- something to watch
const colors = [["1b2a5c", "f2a65a"], ["3a1c4d", "f7c8c8"], ["0f3d3e", "d8e59a"], ["40120f", "ffd166"], ["12263a", "9ad1d4"], ["2d1e4f", "e0aaff"], ["1f3b2c", "cfe8b0"], ["3b2a1f", "e8cfb0"]]
const names = ["Harbor Lights", "Paper Moons", "The Long Orchard", "Night Ferry", "Copper Sky", "Glass Garden", "Tall Grass", "Low Tide"]
const ff = (...args: string[]) => run("ffmpeg", "-v", "error", "-y", ...args)
colors.forEach(([a, b], n) => { for (const [kind, size] of [["p", "400x600"], ["w", "1280x720"]]) ff("-f", "lavfi", "-i", `gradients=s=${size}:c0=0x${a}:c1=0x${b}:x0=0:y0=${size.split("x")[1]}:x1=0:y1=0`, "-frames:v", "1", `${work}/${kind}${n}.jpg`) })
ff("-f", "lavfi", "-i", "gradients=s=1280x720:r=24:speed=0.02:c0=0x1b2a5c:c1=0x7a3b2e", "-f", "lavfi", "-i", "sine=440", "-t", "90", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", `${work}/film.mp4`)
// For ExoPlayer: plain green, with a subtitle inside. Then with sound that no emulator can decode by itself, and with sound that only the page passes over. TrueHD is in stereo because FFmpeg 6.0 fails on that.
await writeFile(work + "/words.srt", "1\n00:00:00,000 --> 00:01:30,000\nI kept the light on for you.\n")
for (const [name, ...sound] of [["green", "aac"], ["dts", "dca", "-strict", "-2"], ["odd", "wmav2"], ["truehd", "truehd", "-strict", "-2", "-ac", "2"]]) ff("-f", "lavfi", "-i", "color=0x209040:s=1280x720:r=24", "-f", "lavfi", "-i", "sine=440:r=48000", "-i", work + "/words.srt", "-t", "90", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-g", "48", "-c:a", ...sound, "-c:s", "srt", `${work}/${name}.mkv`)
// Like a film from a 4K disc: Dolby Vision's profile 7, which no emulator takes either.
ff("-i", "test/disc.mkv", "-f", "lavfi", "-i", "sine=440:r=48000", "-t", "90", "-c:v", "copy", "-c:a", "aac", `${work}/disc.mkv`)
const FILES: Record<string, [string, string]> = {f6: ["disc.mkv", "aac"], f7: ["truehd.mkv", "truehd"], f3: ["green.mkv", "aac"], f4: ["dts.mkv", "dts"], f5: ["odd.mkv", "wmav2"]}
const inside = (id: string) => id in FILES && [{Type: "Video", Index: 0, Codec: id === "f6" ? "hevc" : "h264"}, {Type: "Audio", Index: 1, Codec: FILES[id][1], DisplayTitle: "English"}, ...(id === "f3" ? [{Type: "Subtitle", Index: 2, Codec: "subrip", DisplayTitle: "English"}] : [])]
const subtitles = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,20,20,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:01:30.00,Default,,0,0,0,,I kept the light on for you.\n`
const film = (n: number) => ({Id: "f" + n, Type: "Movie", Name: names[n], ProductionYear: 2020 + n, OfficialRating: "PG-13", RunTimeTicks: 9e8, Overview: "Two old friends reopen the harbor light and find that someone has kept it burning every winter since they left.",
  MediaSources: [{Id: "m", DefaultAudioStreamIndex: 1, DefaultSubtitleStreamIndex: `f${n}` in FILES && n !== 3 ? -1 : 2, MediaStreams: inside("f" + n) || [{Type: "Audio", Index: 1, DisplayTitle: "English AAC"}, {Type: "Subtitle", Index: 2, DisplayTitle: "English ASS"}]}]})
let gone = false, slow = 60   // whether the media server answers, and how many ms it waits between the pieces of a download
createServer(async (req, res) => {
  if (gone) return void req.socket.destroy()
  const {pathname: p, searchParams: q} = new URL(req.url!, "http://x"), json = (d: object) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)) }
  const picture = p.match(/^\/Items\/f(\d)\/Images\/(\w+)/)
  if (p === "/System/Info/Public") return json({ServerName: "Den", Version: "10.11", Id: "den-12345", LocalAddress: "http://10.0.2.2:9001"})
  if (p.endsWith("AuthenticateByName")) return json({AccessToken: "token", User: {Id: "u", Name: "jake"}})
  if (p === "/UserViews") return json({Items: [{Name: "Movies", Id: "m", CollectionType: "movies"}]})
  if (p === "/Items") return json({Items: q.has("Ids") ? [film(+q.get("Ids")![1])] : names.map((_, n) => film(n))})
  if (p.endsWith("/PlaybackInfo")) return json({PlaySessionId: "s", MediaSources: [{Id: "m", Container: p.split("/")[2] in FILES ? "mkv" : "mp4", SupportsDirectPlay: true, MediaStreams: inside(p.split("/")[2]) || [{Type: "Subtitle", Index: 2, Codec: "ass", DeliveryMethod: "External", DeliveryUrl: "/subtitles.ass"}]}]})
  if (p === "/subtitles.ass") return res.end(subtitles)
  if (picture && picture[2] !== "Logo") return res.setHeader("Content-Type", "image/jpeg").end(readFileSync(`${work}/${picture[2] === "Primary" ? "p" : "w"}${picture[1]}.jpg`))
  if (p.endsWith("/Download")) {
    const all = readFileSync(`${work}/${FILES[p.split("/")[2]][0]}`); res.setHeader("Content-Type", "video/x-matroska"); res.setHeader("Content-Length", all.length)
    const some = Math.ceil(all.length / 200)
    for (let at = 0; at < all.length; at += some) { res.write(all.subarray(at, at + some)); await sleep(slow / 1000) }
    return res.end()
  }
  if (p.endsWith("/stream")) {
    const all = readFileSync(`${work}/${FILES[p.split("/")[2]]?.[0] ?? "film.mp4"}`), [, from, to] = req.headers.range?.match(/bytes=(\d+)-(\d*)/) ?? [], end = to ? +to : all.length - 1
    res.setHeader("Content-Type", "video/mp4"); res.setHeader("Accept-Ranges", "bytes")
    if (from) { res.statusCode = 206; res.setHeader("Content-Range", `bytes ${from}-${end}/${all.length}`) }
    return res.end(all.subarray(+(from ?? 0), end + 1))
  }
  if (picture) { res.statusCode = 404; return res.end() }
  json({Items: []})
}).listen(9001)
createServer((_, res) => res.setHeader("Content-Type", "application/json").end(`{"ServerName":"Attic","Version":"4.9","Id":"x"}`)).listen(9002)
const data = mkdtempSync(tmpdir() + "/data-"), startMizly = () => spawn("./mizly", {cwd: "mizly", env: {...process.env, DATA_DIR: data, PORT: "8000"}, stdio: "inherit"})
let mizly = startMizly()

// ---------- hands and eyes
const KEYS: Record<string, number> = {home: 3, back: 4, up: 19, down: 20, left: 21, right: 22, ok: 23, enter: 66, delete: 67}
const press = async (...keys: string[]) => { for (const k of keys) { adb("shell", "input", "keyevent", String(KEYS[k])); await sleep(.7) } }
const type = async (text: string) => { adb("shell", "input", "text", text); await sleep(.7) }
const shot = (name: string) => run("sh", "-c", `adb exec-out screencap -p > ${pictures}${process.argv.slice(2).join("-")}-${name}.png`)
async function until<T>(what: string, check: () => T | Promise<T>, seconds = 40): Promise<T> {
  let last: unknown
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(.5)) try { const got = await check(); if (got) return got; last = got } catch (e) { last = said(e) }
  throw Error(`Gave up waiting for: ${what} (${last})`)
}
// The words in the app's own screens, which aren't a web page.
const sees = (text: string) => until(`"${text}" on screen`, () => { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); return adb("shell", "cat", "/sdcard/ui.xml").includes(text) })
async function tap(text: string) {
  await sees(text)
  const [x1, y1, x2, y2] = adb("shell", "cat", "/sdcard/ui.xml").match(new RegExp(`text="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))!.slice(1).map(Number)
  adb("shell", "input", "tap", String((x1 + x2) / 2 | 0), String((y1 + y2) / 2 | 0)); await sleep(.7)
}
const keyboard = () => adb("shell", "dumpsys", "input_method").includes("mInputShown=true")
const inFront = () => adb("shell", "dumpsys", "activity", "activities").match(/ResumedActivity.*/)?.[0] ?? ""
// Runs something in the page, as if a finger had asked for it.
async function js(expression: string): Promise<any> {
  adb("forward", "tcp:9333", "localabstract:webview_devtools_remote_" + adb("shell", "pidof", APP).trim())
  const page = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t: {type: string}) => t.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl)
  try {
    return await new Promise((ok, no) => {
      const late = setTimeout(() => no(Error("the page didn't answer")), 15000)
      ws.onopen = () => ws.send(JSON.stringify({id: 1, method: "Runtime.evaluate", params: {expression, awaitPromise: true, returnByValue: true, userGesture: true}}))
      ws.onerror = () => no(Error("no connection to the page"))
      ws.onmessage = m => { const {result: r} = JSON.parse(m.data); clearTimeout(late); r?.exceptionDetails ? no(Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)) : ok(r?.result?.value) }
    })
  } finally { ws.close() }
}
// Writes a problem down and goes on, so one run shows all of them.
const problems: string[] = []
const part = async (what: string, steps: () => Promise<void>) => { try { await steps() } catch (e) { shot("problem-" + problems.length); problems.push(`${what}: ${said(e)}`); note("PROBLEM", problems.at(-1)) } }
const page = (what: string, expression: string, seconds?: number) => until(what, () => js(expression), seconds)
const start = () => adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity")
const link = (url: string) => adb("shell", `am start -W -a android.intent.action.VIEW -d '${url}'`)
const FOCUS = "(a => a.ariaLabel || a.innerText || a.placeholder || a.tagName)(document.activeElement)"

async function hunt(seconds: number) {
  let r = Number(process.env.SEED ?? 1); const rnd = () => { r |= 0; r = r + 0x6D2B79F5 | 0; let t = Math.imul(r ^ r >>> 15, 1 | r); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }, one = <X>(a: X[]) => a[Math.floor(rnd() * a.length)]
  const trail: string[] = [], found = new Set<string>(), end = Date.now() + seconds * 1000; let steps = 0, left = 0, compared = 0, pics = 0
  const look = (name: string) => { if (pics++ > 7) return; try { console.log(`PIC ${name.replace(/\W+/g, "-").slice(0, 50)} ${run("sh", "-c", "adb exec-out screencap -p | ffmpeg -v error -f image2pipe -c:v png -i - -vf scale='if(gt(iw,ih),800,400)':-2 -q:v 9 -f mjpeg -").toString("base64")}`) } catch {} }
  const bad = (what: string) => { const k = what.replace(/[\d.]+/g, "N").slice(0, 110); if (found.has(k)) return; found.add(k); console.log("FOUND " + what.slice(0, 600) + "\n      after " + trail.slice(-8).join(" > ")); look(k) }
  await js(`window.oops = [], addEventListener("error", e => oops.push(e.message + " " + (e.error?.stack ?? "").slice(0, 300))), addEventListener("unhandledrejection", e => oops.push("promise " + (e.reason?.stack ?? e.reason))), 0`)
  const PICK = `(()=>{const P=document.getElementById('player'),top=[...document.querySelectorAll('dialog[open]')].at(-1)??(P.hidden||P.classList.contains('mini')?document:P);const all=window.__all=[...top.querySelectorAll('a[href],button,select,input')].filter(n=>!n.disabled&&n.checkVisibility()&&n.getBoundingClientRect().width>2&&!/^https?:|mizly:/.test(n.getAttribute('href')??''));return all.map(n=>(n.ariaLabel||n.innerText||n.tagName).trim().slice(0,30).replace(/\\n/g,' ')+'|'+n.type)})()`
  adb("logcat", "-c"); look("start")
  while (Date.now() < end) try {
    const playing = await js(`!document.getElementById("player").hidden`), roll = rnd()
    if (!playing && roll < .4) { const f = one(["f0", "f1", "f3", "f3", "f4", "f6"]); trail.push("PLAY " + f); await js(`void getItem(home.rows[0].items[0].server, "${f}").then(i => openPlayer(i.title, {server: i.server, id: i.id, ...usualTracks(i)}, 0, i)).catch(playerFail)`) }
    else if (tv && roll < .85) { const k = one(["UP", "DOWN", "LEFT", "RIGHT", "RIGHT", "DOWN", "CENTER", "CENTER"]); trail.push(k); adb("shell", "input", "keyevent", "KEYCODE_DPAD_" + k) }
    else if (roll < .5) { trail.push("back"); adb("shell", "input", "keyevent", "KEYCODE_BACK") }
    else if (roll < .53) { trail.push("home and back"); adb("shell", "input", "keyevent", "KEYCODE_HOME"); await sleep(one([1, 4])); start() }
    else if (roll < .56) { trail.push("play/pause key"); adb("shell", "input", "keyevent", "KEYCODE_MEDIA_PLAY_PAUSE") }
    else if (!tv && roll < .6) { const n = one([0, 1, 3]); trail.push("turn " + n); adb("shell", "settings", "put", "system", "accelerometer_rotation", "0"); adb("shell", "settings", "put", "system", "user_rotation", String(n)) }
    else if (!tv && roll < .72) { const x = 60 + rnd() * 960 | 0, y = 200 + rnd() * 1900 | 0, x2 = 60 + rnd() * 960 | 0, y2 = 200 + rnd() * 1900 | 0, tap = rnd() < .7; trail.push(tap ? `tap ${x},${y}` : `swipe ${x},${y}-${x2},${y2}`); tap ? adb("shell", "input", "tap", String(x), String(y)) : adb("shell", "input", "swipe", String(x), String(y), String(x2), String(y2), "220") }
    else {
      const all = await js(PICK) as string[], ok = all.map((t, n) => [t, n] as const).filter(([t]) => !/Sign out|Remove|Delete|Disconnect|Clear|Add a server/.test(t)); if (!ok.length) { await sleep(.3); continue }
      const [t, n] = one(ok); trail.push(t.split("|")[0])
      if (/range/.test(t)) await js(`(()=>{const s=__all[${n}];s.value=+s.min+(s.max-s.min)*${rnd()};s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))})()`); else await js(`__all[${n}]?.click()`)
    }
    steps++; await sleep(one([.1, .4, 1]))
    if (!inFront().includes(APP)) { await sleep(1.5); if (!inFront().includes(APP)) { left++; const log = adb("logcat", "-d").split("\n").filter(l => /FATAL EXCEPTION|AndroidRuntime:|Fatal signal|Abort message|ANR in|Renderer process/.test(l)).slice(0, 14).join("\n"); if (log) bad("CRASH " + log); start(); await sleep(3); await page("the page", `!!document.querySelector(".card, .sections, .hero, main h1")`, 40); await js(`window.oops ??= []`) } }
    if (steps % 5 === 0) {
      await sleep(3)
      const LOOK = `JSON.stringify({shut:box.hidden,own,paused:video.paused,time:video.currentTime,length:video.duration,ended:video.ended,ready:video.readyState,busy:box.classList.contains("busy"),menu:!!document.querySelector("dialog[open]"),how:$("how").textContent,hash:location.hash,toast:document.querySelector(".toast")?.innerText??"",text:main.innerText.trim().length,wide:document.documentElement.scrollWidth-innerWidth,oops:(window.oops??[]).splice(0)})`
      const a = JSON.parse(await js(LOOK)), sess = adb("shell", "dumpsys", "media_session").match(new RegExp(APP.replaceAll(".", "\\.") + "[\\s\\S]{0,1400}?state=PlaybackState \\{state=(\\w+)(?:\\((\\d)\\))?"))?.slice(1).join(" ") ?? "none"; await sleep(1); const b = JSON.parse(await js(LOOK))
      for (const o of [...a.oops, ...b.oops]) bad("ERROR " + o)
      if (a.toast && !/Marked|watchlist|Removed|Fit|Fill|Night|Nothing is playing|Downloading/.test(a.toast)) bad("SAYS " + a.toast)
      if (a.wide > 1) bad("WIDER " + a.wide + " " + a.hash)
      if (!a.text && a.shut && !b.text) bad("EMPTY " + a.hash)
      if (!a.shut && !b.shut && !a.paused && !b.paused && !a.ended && !a.menu && a.hash === b.hash) { compared++; if (b.time <= a.time && !b.busy) bad(`STANDS STILL ${JSON.stringify([a, b])} ${sess}`); if (a.busy && b.busy && b.time > a.time) bad("spinner stays " + JSON.stringify(b)) }
      if (a.shut && b.shut && /^(PLAYING|3)/.test(sess)) bad("still PLAYING with the player closed " + sess)
      const log = adb("logcat", "-d").split("\n").filter(l => /FATAL EXCEPTION|ANR in|Fatal signal|ReactNativeJS.*(Error|Warn)|Renderer process.*(crash|gone)/.test(l)); if (log.length) bad("LOG " + log.slice(0, 8).join("\n"))
    }
  } catch (e) { bad("TROUBLE " + said(e)); await sleep(1); start(); await sleep(2) }
  look("end"); console.log(`== android ${process.argv[2]} ${process.env.SEED}: ${steps} steps, ${compared} compared, left the app ${left} times, ${found.size} things`)
}

try {
  await until("Mizly", async () => (await fetch("http://127.0.0.1:8000/api/auth/options")).ok)
  // A new emulator restarts Google's own services for a while, and Android then closes every app that uses them.
  await sleep(tv ? 120 : 30)
  adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed")  // Android's one-time tip about full screen, which takes the first Back
  for (const name of ["io.github.jakethesnkae.mizly", "io.github.jakethesnkae.mizly.tv"]) try { adb("uninstall", name) } catch {}   // with two of them, Android asks which one opens a link
  adb("install", "-r", ALONE ? `alone-${tv ? "tv" : "android"}.apk` : "tested.apk")

  if (ALONE) {   // The app people get: Mizly runs on the device itself, so the one next to this test isn't needed
    mizly.kill()
    const began = Date.now()
    start(); await page("the welcome screen without a server", `document.querySelector(".first h1")?.textContent === "Mizly"`, 60)
    note("welcome after", (Date.now() - began) / 1000 + " s"); await sleep(1); shot("welcome")
    if (tv) note("remote starts on", await js(FOCUS))
    const came = await js(`api("/api/connect", {type: "jellyfin", address: "10.0.2.2:9001", username: "jake", password: "pw"}).then(() => { forgetHome(); return "connected" }, String)`)
    note("connecting", came); if (came !== "connected") throw Error(came)
    await js(`location.hash = "#/"; route()`); await page("posters", `document.querySelectorAll(".card").length > 5`); await sleep(1); shot("home")
    if (process.env.HUNT) { await hunt(+process.env.HUNT); process.exit() }
    await js(`getItem(home.rows[0].items[0].server, "f3").then(i => openPlayer("Green", {server: i.server, id: "f3"}, 0, i))`)
    await page("a film with ExoPlayer", `own && video.currentTime > 2 && !video.paused`, 60); await sleep(1); shot("film")
    if (!tv) await page("the phone turned by itself", "innerWidth > innerHeight", 10)
    await js(`setPref("sideways", false)`); await sleep(1)   // the rest looks at it upright too
    note("how", await js(`$("how").textContent`)); await js("closePlayer()")
    if (await js("typeof setWords === 'function'")) {   // how subtitles look, and night mode
      await js(`getItem(home.rows[0].items[0].server, "f3").then(i => openPlayer("Green", {server: i.server, id: "f3", sub: i.subs[0].id}, 0, i))`); await page("its subtitles", "own && video.currentTime > 2", 60)
      await js(`box.classList.add("quiet")`); await sleep(1); const dots = () => run("sh", "-c", "adb exec-out screencap -p | ffmpeg -v error -f image2pipe -c:v png -i - -vf scale=640:-1,format=gray -f rawvideo -").filter(v => v > 225).length, before = dots()
      await js(`setWords("wordSize", 200)`); await sleep(1.5); const after = dots(); shot("words"); note("subtitle, normal and huge", `${before} and ${after} white dots`); if (after < before * 2) throw Error("subtitles didn't get bigger")
      await js(`setWords("wordSize", 100); setNight(true)`); await sleep(2); const night = await js(`JSON.stringify([aboutOwn().find(([n]) => n === "Audio")[1].find(([n]) => n === "Night mode"), video.paused])`); note("night mode", night); if (!/on/i.test(night.split(",")[1]) || !night.endsWith("false]")) throw Error("night mode isn't on"); await js("setNight(false)")
      if (await js("typeof setLate === 'function'")) {   // the subtitle is there from the start, so a minute later it isn't yet. From the start, because a line that is already on the screen stays until the next one
        await js(`setLate("sub", 60); seekTo(0)`); await sleep(7); await js(`box.classList.add("quiet")`); await sleep(1); const gone = dots() /* with what else is white on a phone */; shot("late"); await js(`setLate("sub", 0)`); await sleep(3); await js(`box.classList.add("quiet")`); await sleep(1); const there = dots(); note("subtitle, a minute later and as it was", `${gone} and ${there} white dots`); if (there - gone < 200) throw Error("subtitles don't move")
        await js(`setLate("audio", .5)`); await sleep(2); const was = await js("video.currentTime"); await sleep(2); if (!await js(`own && !video.paused && video.currentTime > ${was + 1}`)) throw Error("the film doesn't go on with later sound"); await js(`setLate("audio", 0)`)
      }
      await js("closePlayer()")
    }
    // A download goes on while another app is open, and plays without the server
    await js(`api("/api/downloads", {server: home.rows[0].items[0].server, id: "f3", kbps: 0})`)
    const service = () => adb("shell", "dumpsys", "activity", "services", APP).includes("mizly.player.Downloads")
    await until("the download's service", service, 10); await press("home"); await sleep(1); shot("downloading")
    await until("the end of the download, with another app open", () => !service(), 60)
    start(); await page("a whole download", `api("/api/downloads").then(d => d.items[0]?.state === "done")`, 10); gone = true
    await js(`getItem(home.rows[0].items[0].server, "f3").then(i => openPlayer("Green", {server: i.server, id: "f3", audio: i.audio[0].id, sub: i.subs[0].id}, 0, i))`)
    await page("a download with ExoPlayer, without its server", `own && video.currentTime > 2 && !video.paused && $("how").textContent.includes("on this device")`, 60); shot("download"); await js("closePlayer()"); gone = false
    note("downloads", "go on in the background, and play without their server")
    if (!tv && await js("mayCast")) {   // a film on a TV goes on while another app is open, and so does Mizly with it
      const box = chromecast(8019)
      await js(`api("/api/cast/found", {found: [{id: "abc123", name: "Living Room TV", model: "Chromecast Ultra", address: "10.0.2.2:8019"}]}).then(() => heedCasts())`)
      await js(`getItem(home.rows[0].items[0].server, "f3").then(i => openPlayer("Green", {server: i.server, id: "f3"}, 0, i))`)
      await page("a film to send over", "video.currentTime > 2", 60); await js(`$("devices").click()`); await sleep(1); shot("tvs")
      await js(`[...document.querySelectorAll("dialog.pop button")].find(b => b.textContent.includes("Living Room TV")).click()`)
      await page("the film on the TV", `box.hidden && casts[0]?.state?.at > 1`, 40); await sleep(1); shot("on-tv")
      if (!box.film.includes("/stream")) throw Error("the TV got " + box.film)
      await press("home"); await sleep(3); const asked = box.asked; await sleep(8)
      if (!service() || box.asked - asked < 5) throw Error(`in the background Mizly forgot the TV: ${box.asked - asked} questions, service ${service()}`)
      start(); await sleep(2); await js(`document.querySelector(".remote .acts button:last-child").click()`)
      await until("the end of it", () => !service() && !box.on, 20); note("a TV", `went on in the background, ${box.asked} questions`); box.close()
    }
    // Names on the internet, which programs on Android can only look up through the system
    note("names", await js(`api("/api/connect", {type: "jellyfin", address: "https://github.com", username: "a", password: "b"}).catch(e => e.message)`))
    // Android may stop the program behind the app's back
    adb("shell", "input", "keyevent", "3"); await sleep(2)
    adb("root"); await sleep(3); adb("shell", "pkill -9 libmizly.so || true"); await sleep(1)
    start(); await page("the same after Android stopped it", `document.querySelectorAll(".card").length > 5`, 60)
    adb("shell", "am", "force-stop", APP); await sleep(3)
    if (adb("shell", "ps -A | grep -c libmizly || true").trim() !== "0") throw Error("it outlived the app")
    start(); await page("everything remembered", `document.querySelectorAll(".card").length > 5`, 60); shot("again")
    // A friend's link, while the app runs and when it starts the app
    const invited = (code: string) => page("a link to a room", `document.querySelector("form.gate input")?.value === "${code}"`, 60)
    link("mizly:join/39A-7M3"); await invited("39A7M3"); shot("invited")
    adb("shell", "am", "force-stop", APP); await sleep(3); link("mizly:join/K7M-Q2X"); await invited("K7MQ2X")
    console.log("::notice::" + notes.join("%0A")); process.exit()
  }

  // It opens the usual address by itself. Nothing on the internet answers here, so the test doesn't depend on the real one.
  adb("shell", "settings", "put", "global", "http_proxy", "127.0.0.1:1")
  start(); await sees("reach https://app.mizly.org"); shot("first")
  adb("shell", "settings", "put", "global", "http_proxy", ":0")

  // Another address
  await tap("Change address"); await sees("Where is your Mizly")
  await sees("app.mizly.org")
  await type("10.0.2.2:9999"); await press("enter")
  await sees("No answer from http://10.0.2.2:9999")
  shot("address")
  await press(...Array(4).fill("delete")); await type("8000"); await press("enter")
  await page("the first page", `document.querySelector(".gate h1")?.textContent === "Set up Mizly"`)
  note("agent", await js("navigator.userAgent"))
  const called = await js("window.mizlyDevice")
  if (!called || typeof called !== "string") throw Error(`The page must hear what the device is called, not ${called}`)
  note("called", called)
  await sleep(1); shot("setup")

  // The owner's account, typed with the remote or the keyboard
  if (tv) {
    note("remote starts on", await js("document.activeElement.autocomplete"))
    await press("ok"); await sleep(1.5)
    if (!keyboard()) throw Error("OK on a text field must open the keyboard")
    shot("keyboard"); await press("back")
    await js(`window.keys = []; addEventListener("keyup", e => keys.push(e.key)); 0`)
  }
  for (const [n, text] of ["jake", "jake@example.com", "correct-horse-9"].entries()) {
    if (tv) { if (n) await press("down") } else await js(`document.querySelectorAll(".gate input")[${n}].focus()`)
    await type(text)
    if (!tv) continue
    const open = keyboard()
    if (open) await press("back")   // while it's open, the arrows move around in the keyboard
    note("typing", `${await js("document.activeElement.autocomplete + ' ' + keys.splice(0).slice(-4)")}, keyboard was ${open ? "open" : "closed"}, now ${keyboard() ? "open" : "closed"}`)
  }
  note("typed", await js(`[...document.querySelectorAll(".gate input")].map(i => i.value).join(" ")`))
  await press(...(tv ? ["down", "ok"] : ["enter"]))
  await page("an empty home page", `document.body.textContent.includes("Add your first server")`)
  await js(`api("/api/connect", {type: "jellyfin", address: "http://127.0.0.1:9001", username: "jake", password: "x"}).then(() => location.reload())`)
  await page("titles", `document.querySelectorAll(".card").length > 5 && !!document.querySelector(".scene")`)
  // shortcut: on the emulator, video stops after a few seconds if the app's very first page couldn't be reached, until the app is
  // started again. Real people rarely change the address, so the test starts it again; look into it when someone reports it.
  if (!tv) { adb("shell", "am", "force-stop", APP); await sleep(2); start(); await page("titles again", `document.querySelectorAll(".card").length > 5`) }
  await sleep(3); shot("home")

  // Watching
  await js(`setPref("sideways", false)`); await sleep(1)
  if (tv) {
    note("home starts on", await js(FOCUS))
    for (let n = 0; n < 4 && !await js(`document.activeElement.matches(".card")`); n++) await press("down")
    await press("right", "right"); await sleep(1); shot("rows")
    note("card", await js(FOCUS)); await press("ok")
  } else await js(`document.querySelectorAll(".card")[2].click()`)
  await page("the title's page", `location.hash.includes("/item/") && !!document.querySelector(".specs select")`)
  await sleep(2); shot("title")
  if (tv && await js(FOCUS) !== "Play") throw Error("the remote is on " + await js(FOCUS) + " instead of Play")
  await (tv ? press("ok") : js(`document.querySelector(".acts .main").click()`))
  await page("the video", "video.currentTime > 3")
  note("video", await js(`$("how").textContent + ", " + video.videoWidth + "x" + video.videoHeight`))
  await part("subtitles", async () => {
    // The film is dark, so whatever is white on screen while the controls are hidden is the subtitle.
    const white = async () => {
      await js(`box.classList.add("quiet")`); await sleep(1); shot("subtitles")
      const grey = run("ffmpeg", "-v", "error", "-i", `${pictures}${process.argv[2]}-subtitles.png`, "-vf", tv ? "format=gray" : "crop=iw:ih*0.4:0:ih*0.3,format=gray", "-f", "rawvideo", "-")
      return grey.reduce((n: number, v: number) => n + Number(v > 230), 0)
    }
    // Drawing them takes a slow device a while the first time.
    const from = Date.now(); let seen = 0
    while ((seen = await white()) < 300 && Date.now() - from < 30000) await sleep(1)
    note("subtitles", `${seen} white dots after ${Math.round((Date.now() - from) / 1000)} s, at ${(await js("video.currentTime")).toFixed(1)} s, ${await js(`[video.paused, video.readyState, video.networkState, video.playbackRate, video.error?.message, [...Array(video.buffered.length).keys()].map(i => video.buffered.start(i).toFixed(1) + "-" + video.buffered.end(i).toFixed(1)), JSON.stringify(video.getVideoPlaybackQuality()), document.querySelectorAll("canvas").length, typeof logs === "undefined" ? "" : logs.slice(-4).join(" / ")].join(", ")`)}`)
    if (seen < 300) throw Error("no subtitles on screen")
  })
  note("screen stays on", (adb("shell", "dumpsys", "power").match(/.*SCREEN_BRIGHT_WAKE_LOCK.*/g) ?? ["no"]).join().trim())
  await js("wake()"); await sleep(.5); shot("player")
  if (tv) await part("remote in the player", async () => {
    const at = await js("video.currentTime")
    await press("right"); await page("a 10 second skip", `video.currentTime > ${at + 9}`)
    await press("ok"); await page("a pause", "video.paused")
    await press("ok"); await page("playing again", "!video.paused")
  })
  else await part("held sideways", async () => {
    const turn = (to: number) => { adb("shell", "settings", "put", "system", "accelerometer_rotation", "0"); adb("shell", "settings", "put", "system", "user_rotation", String(to)) }
    const [short, long] = adb("shell", "wm", "size").match(/(\d+)x(\d+)/)!.slice(1).map(Number).sort((a, b) => a - b)
    turn(1)
    try { await page("all of the screen, without pressing full screen", `!document.fullscreenElement && Math.abs(innerWidth * devicePixelRatio - ${long}) < 4 && Math.abs(innerHeight * devicePixelRatio - ${short}) < 4`); shot("sideways") }
    catch (e) { note("sideways", `${await js("[innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]")} of ${long}x${short}`); shot("sideways"); throw e }
    finally { turn(0); await sleep(2); adb("shell", "settings", "put", "system", "accelerometer_rotation", "1") }
  })
  if (!tv) await part("full screen", async () => {
    await js(`$("full").click()`); await page("full screen", "!!document.fullscreenElement && innerWidth > innerHeight")
    await sleep(2); await js("wake()"); await sleep(.5); shot("full")
    // The menus must really be on the screen there, not only in the page. A finger opens one, and the picture has to change.
    const look = (name: string) => { shot(name); return run("ffmpeg", "-v", "error", "-i", `${pictures}${process.argv[2]}-${name}.png`, "-vf", "scale=60:28,format=gray", "-f", "rawvideo", "-") }
    await js("video.pause()"); await sleep(1); const before = look("menu-before")
    // How it was until December 25, 2026: a dialog on top of the page. Kept as a note, in case Android's browser learns it.
    await js(`(d => { d.id = "old"; d.textContent = "x"; d.style.cssText = "width:80vw;height:80vh;background:#fff"; document.body.append(d); d.showModal() })(document.createElement("dialog")); 0`); await sleep(1)
    const old = look("menu-old"); note("a dialog on top of the page in full screen", `${Math.round(old.filter((v: number, n: number) => Math.abs(v - before[n]) > 12).length / old.length * 100)}% of the screen changed`)
    await js(`document.querySelector("#old").remove(); 0`); await sleep(.5)
    const [x, y] = await js(`(r => [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio])($("quality").getBoundingClientRect())`)
    adb("shell", "input", "tap", String(Math.round(x)), String(Math.round(y))); await sleep(1.5)
    const open = await js(`document.querySelector("dialog[open] h2")?.textContent ?? "none"`), after = look("menu"), changed = after.filter((v: number, n: number) => Math.abs(v - before[n]) > 12).length / after.length
    note("menu in full screen", `${open}, ${Math.round(changed * 100)}% of the screen changed`)
    if (open !== "Quality" || changed < .1) throw Error("the quality menu doesn't show in full screen")
    await press("back"); await sleep(1)
    if (await js(`!!document.querySelector("dialog[open]") || !document.fullscreenElement`)) note("Back with a menu open", "left more than the menu")
    if (!await js("!!document.fullscreenElement")) { await js(`$("full").click()`); await sleep(2) }
    await js("video.play()")
    note("window", adb("shell", "dumpsys", "window").match(/mCurrentFocus=.*/)?.[0])
    let presses = 0
    while (await js("!!document.fullscreenElement") && presses++ < 3) { await press("back"); await sleep(3) }
    note("Back presses to leave full screen", presses)
    await page("out of full screen, still watching", "!document.fullscreenElement && !box.hidden", 5)
  })
  // Leaving the app stops the sound.
  await part("leaving and coming back", async () => {
    const before = await js("video.currentTime")
    await press("home"); await sleep(8); start(); await sleep(1)
    const after = await js("video.currentTime"); note("8 s away", `${before.toFixed(1)} to ${after.toFixed(1)}, paused ${await js("video.paused")}`)
    if (after - before > 6) throw Error("the video went on without anyone watching")
    await press("back"); await page("the player closed", "box.hidden", 10)
  })
  await js("box.hidden || $('close').click()")

  // A pretend server on the device itself, which hears a question to everyone too, and answers whichever comes first. The address it tells is one where Mizly finds the made-up server.
  await part("servers on the network", async () => {
    await writeFile(work + "/emby.json", JSON.stringify({Address: "http://127.0.0.1:9002", Id: "x", Name: "Attic"})); adb("push", work + "/emby.json", "/data/local/tmp/emby.json")
    const says = spawn("adb", ["shell", "while true; do timeout 1 toybox nc -u -l -p 7359 < /data/local/tmp/emby.json; done"], {stdio: "ignore"})
    try {
      await sleep(1); note("heard on the network", await js(`OWN.near().then(n => JSON.stringify(n))`))
      await js(`location.hash = "#/connect"`); await page("the server it heard", `main.innerText.includes("Attic")`, 15); shot("near")
      await js(`[...document.querySelectorAll("main .group button")].find(b => b.innerText.includes("Attic")).click()`); await page("its sign-in page", `!!main.querySelector(".meet h2")`); shot("met")
      await js(`location.hash = "#/"`); await page("home", `document.querySelectorAll(".card").length > 5`)
    } finally { says.kill() }
  })

  // ExoPlayer, behind the page
  const playerSays = () => adb("logcat", "-d", "-v", "raw", "ExoPlayerImplInternal:W", "MediaCodecVideoRenderer:V", "MediaCodecRenderer:V", "MediaCodecInfo:V", "ffmpeg_jni:V", "MediaCodec:W", "CCodec:W", "*:S").split("\n").filter(l => l.trim() && !/^\s*at |^-----/.test(l)).slice(-9).map(l => l.slice(0, 400)).join("\n")
  const watch = async (id: string) => {
    await js(`location.hash = "#/item/" + home.rows[0].items[0].server + "/${id}"`); await page("its page", `location.hash.endsWith("/${id}") && !!document.querySelector(".acts .main")`); await sleep(1)
    await js(`document.querySelector(".acts .main").click()`); await page("the film", "video.currentTime > 3").catch(async e => {
      throw Error([said(e), await js(`JSON.stringify([own, spare, video.currentTime, video.error?.message, $("how").textContent, $("people").textContent, logs.slice(-4)])`), playerSays()].join("\n"))
    })
  }
  const see = (name: string, area = "crop=8:8:iw/2:ih/4") => { shot(name); return [...run("ffmpeg", "-v", "error", "-i", `${pictures}${process.argv[2]}-${name}.png`, "-vf", area + ",scale=1:1,format=rgb24", "-f", "rawvideo", "-")] as number[] }
  const green = ([r, g, b]: number[]) => g > 110 && r < 70 && b < 100
  await part("ExoPlayer", async () => {
    await watch("f3")
    if (!await js("own")) throw Error("the page played it by itself, " + await js("spare"))
    await js(`setPref("stats", true); box.classList.add("quiet")`); await sleep(1.5); const about = await js(`$("stats").textContent`); note("exo", about.replaceAll("\n", ", "))
    if (!about.includes("your home network")) throw Error("it didn't play straight from the server at home")
    // What Mizly would ask if it couldn't reach this server: words and a picture, and nothing from a server with another id.
    const carried = (o: object) => js(`OWN.carry(${JSON.stringify({id: "den-12345", tried: ["http://10.0.2.2:9001"], method: "GET", headers: {}, ...o})}).then(g => [g.status, g.type, atob(g.data ?? "").length].join())`)
    const [words1, picture1, other] = [await carried({path: "/UserViews"}), await carried({path: "/Items/f1/Images/Primary"}), await carried({path: "/UserViews", id: "not-this-one"})]
    const [part, whole] = [await carried({path: "/Videos/f3/stream", headers: {Range: "bytes=1000-9999"}}), await carried({path: "/Videos/f3/stream"})]
    if (!part.startsWith("206,") || !part.endsWith(",9000") || !whole.startsWith("413,")) throw Error(`a piece of a film: ${part}, a whole one: ${whole}`)
    note("carried for Mizly", [words1, picture1, other].join(" | ")); note("who", await js(`OWN.who("10.0.2.2:9001").then(w => JSON.stringify(w))`))
    if (!/^200,application\/json,\d\d/.test(words1) || !/^200,image\/jpeg,\d{4}/.test(picture1) || !other.startsWith("0,")) throw Error("the app can't ask the server at home for Mizly")
    await js(`setPref("stats", false)`)
    if (!tv) { await js("screen_()"); await page("sideways", "innerWidth > innerHeight"); await sleep(2) }
    await js(`box.classList.add("quiet")`); await sleep(1)
    const color = see("exo"), grey = run("ffmpeg", "-v", "error", "-i", `${pictures}${process.argv[2]}-exo.png`, "-vf", "crop=iw:ih*0.4:0:ih*0.6,format=gray", "-f", "rawvideo", "-"), words = grey.reduce((n: number, v: number) => n + Number(v > 230), 0)
    note("exo picture", `${color}, ${words} white dots of its subtitle`)
    if (!green(color)) throw Error(`the film isn't on the screen: ${color}`)
    if (words < 300) throw Error("ExoPlayer's subtitle isn't on the screen")
    const at = await js("video.currentTime")
    await js("skip(30)"); await page("a skip", `!video.seeking && video.currentTime > ${at + 30} && video.currentTime < ${at + 45}`)
    await js("toggle()"); await sleep(1); const held = await js("video.currentTime"); await sleep(1.5)
    if (await js("video.currentTime") !== held) throw Error("a pause doesn't hold")
    await js("toggle()"); await page("playing again", `video.currentTime > ${held + 1}`)
    // Without borders the picture reaches the edges of the phone, and whole again it doesn't.
    note("borderless", await js(`JSON.stringify([borderless, closer(), visible, seen, innerWidth, innerHeight])`))
    if (!tv) {
      const edge = (name: string) => see(name, "crop=8:8:12:ih/2")
      await js(`box.classList.add("quiet")`); await sleep(1); const filled = edge("borderless"); await js(`$("size").click()`); await sleep(1); await js(`box.classList.add("quiet")`); await sleep(4); const whole = edge("bordered")
      note("the edge, filled and whole", `${filled} | ${whole}`); if (!green(filled) || green(whole)) throw Error(`the edge of the screen is ${filled} without borders and ${whole} with`)
      await js(`$("size").click()`); await sleep(1); await js(`box.classList.add("quiet")`)
    }
    await press("home"); await sleep(6)
    if (!tv) {   // it goes on in a small window, with the film and without the page
      const small = () => /mode=pinned/.test(adb("shell", "dumpsys", "activity", "activities"))
      await until("the small window", small, 10); await sleep(1); shot("floating"); note("in the small window", await js(`JSON.stringify([document.visibilityState, video.paused, video.currentTime, innerWidth, innerHeight])`))
      const now = await js("video.currentTime"); await page("the film going on in it", `!video.paused && video.currentTime > ${now + 1}`, 10)
      const [, x1, y1, x2, y2] = adb("shell", "dumpsys", "activity", "activities").match(/mBounds=Rect\((\d+), (\d+) - (\d+), (\d+)\)[^}]*mode=pinned|mode=pinned[^]*?mBounds=Rect\((\d+), (\d+) - (\d+), (\d+)\)/)?.filter(n => n !== undefined).map(Number) ?? []
      note("small window", [x1, y1, x2, y2].join())
      adb("root"); await sleep(3)   // only the app itself may press its button
      adb("shell", "am", "broadcast", "-a", "org.mizly.floating", "-p", APP); await page("a pause from the window", "video.paused", 10); await sleep(1); const stopped = await js("video.currentTime"); await sleep(1.5)
      if (await js("video.currentTime") !== stopped) throw Error("the button of the window doesn't pause")
      adb("shell", "am", "broadcast", "-a", "org.mizly.floating", "-p", APP); await page("playing from the window", `!video.paused && video.currentTime > ${stopped + 1}`, 10)
      start(); await until("the whole app again", () => !small(), 10)
    } else start()
    await sleep(1.5)
    const after = await js("video.currentTime"); note("exo, away", `${held.toFixed(1)} to ${after.toFixed(1)}`)
    await page("playing after coming back", `!video.paused && video.currentTime > ${after + 1}`)
    await js(`box.classList.add("quiet")`); await sleep(1); const back = see("exo-back")
    if (!green(back)) throw Error(`no picture after coming back: ${back}`)
    if (!tv) { await press("back"); await page("out of full screen", "!document.fullscreenElement && !box.hidden", 8) }
    await js(`$("close").click()`); await sleep(1.5); see("exo-closed")
  })
  for (const [id, what] of [["f4", "dts"], ["f7", "truehd"], ["f6", "disc"], ["f5", "odd"]]) await part(what, async () => {
    await watch(id); await sleep(1); await js(`setPref("stats", true)`); await sleep(1.5)
    const byPage = id === "f5", about = await js(`$("stats").textContent`); note(what, (await js(`[own, $("how").textContent, video.error?.message].join(", ")`) + ", " + about).replaceAll("\n", ", "))
    await js(`setPref("stats", false)`)
    if (await js("own") === byPage) throw Error(byPage ? "ExoPlayer kept a film without sound" : "ExoPlayer didn't play it: " + playerSays())
    await js(`box.classList.add("quiet")`); await sleep(1); const color = see(what, tv ? undefined : "crop=8:8:iw/2:ih/2")
    if (!green(color)) throw Error(`the picture isn't there: ${color}`)
    if (id === "f6") {   // no emulator knows Dolby Vision, so here the pictures only lose the second layer, on their way to a normal decoder
      const [, before, after] = adb("logcat", "-d", "-s", "mizly").match(/disc picture (\d+) to (\d+)/) ?? []; note("disc pictures", `${before} to ${after} bytes`)
      if (!(+after < +before)) throw Error("the pictures of a disc weren't rewritten")
    }
    await js(`$("close").click()`); await sleep(1)
  })

  // A room, and links
  await part("a room", async () => {
  await js(`getItem(home.rows[0].items[0].server, "f1").then(i => together(i))`)
  await page("a lobby", `!!document.querySelector(".lobby")`); await sleep(2); shot("room")
  if (!tv) {
    await js(`navigator.share({url: "https://example.com/#/room/X"})`); await until("Android's share sheet", () => /hooser|esolver/.test(inFront())); await sleep(1); shot("share"); await press("back")
  }
  })
  await part("links", async () => {
  link(`mizly:http://${HOST}/#/settings`); await page("a link to our own Mizly", `location.hash === "#/settings" && document.body.textContent.includes("Change Mizly")`)
  link("mizly:http://10.0.2.2:9001/#/room/X"); await sees("Open another Mizly"); await sleep(.5); shot("other"); await press("back")
  await js(`document.querySelector("a[href='mizly:servers']").click()`); await sees("Where is your Mizly"); await press("back")
  await until("the page again", () => js("document.visibilityState === 'visible'"))
  })

  // Mizly is off, then on again, and the sign-in is still there
  adb("shell", "am", "force-stop", APP); mizly.kill(); await sleep(2)
  start(); await sees("reach http"); shot("lost")
  mizly = startMizly()
  await until("Mizly", async () => (await fetch("http://127.0.0.1:8000/api/auth/options")).ok)
  await press(tv ? "ok" : "enter"); await page("still signed in", `document.querySelectorAll(".card").length > 5`)

  // Back leaves from the first page
  await part("Back leaves the app", async () => { await press("back"); await until("the app closed", () => !inFront().includes(APP), 10) })
  if (problems.length) throw Error(problems.join("\n"))
  console.log("::notice::" + notes.join("%0A"))
  mizly.kill(); process.exit()
} catch (e) {
  shot("failed")
  const crash = adb("logcat", "-d").split("\n").filter(l => /FATAL EXCEPTION|ExoPlayerImplInternal|mizly   :|AndroidRuntime: (Caused|java|com\.facebook|at io)|ReactNativeJS|Fatal signal|Abort message|DEBUG *: +(#0\d|signal)|lowmemorykiller: Kill|chromium: .*FATAL|RNCWebViewClient|cr_ChildProc|Renderer process|webview_service|WebView.*(killed|crash|died)|(died|Killing|crash).*(mizly|webview)|mizly.*(died|crash)/i.test(l)).map(l => l.slice(19, 230)).slice(-30)
  const where = await js(`"page is " + Math.round((Date.now() - performance.timeOrigin) / 1000) + " s old, " + history.length + " back, box " + box.hidden + ", " + $("people").textContent + " | " + location.hash + " | " + ${FOCUS} + " | " + main.innerText.slice(0, 200)`).catch(() => inFront())
  console.log("::error::" + [said(e), ...notes, where, ...crash].join("%0A").replaceAll("\n", "%0A"))
  mizly.kill(); process.exit(1)
}
