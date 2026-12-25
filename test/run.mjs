// Uses the real app on a running emulator, against a real Watchcloud and a made-up Jellyfin: node test/run.mjs phone|tv
// Expects ./watchcloud.apk, a built ./watchcloud/watchcloud, ffmpeg and adb.
import {execFileSync, spawn} from "node:child_process"
import {createServer} from "node:http"
import {mkdirSync, mkdtempSync, readFileSync} from "node:fs"
import {tmpdir} from "node:os"

const tv = process.argv[2] === "tv", APP = "io.github.jakethesnkae.watchcloud", HOST = "10.0.2.2:8000"
const work = mkdtempSync(tmpdir() + "/media-"), pictures = new URL("pictures/", import.meta.url).pathname, notes = []
mkdirSync(pictures, {recursive: true})
const run = (cmd, ...args) => execFileSync(cmd, args, {maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"]})
const adb = (...args) => run("adb", ...args).toString()
const sleep = s => new Promise(ok => setTimeout(ok, s * 1000))
const note = (what, value) => { console.log(what, value); notes.push(`${what}: ${value}`) }

// ---------- something to watch
const colors = [["1b2a5c", "f2a65a"], ["3a1c4d", "f7c8c8"], ["0f3d3e", "d8e59a"], ["40120f", "ffd166"], ["12263a", "9ad1d4"], ["2d1e4f", "e0aaff"]]
const names = ["Harbor Lights", "Paper Moons", "The Long Orchard", "Night Ferry", "Copper Sky", "Glass Garden"]
const ff = (...args) => run("ffmpeg", "-v", "error", "-y", ...args)
colors.forEach(([a, b], n) => { for (const [kind, size] of [["p", "400x600"], ["w", "1280x720"]]) ff("-f", "lavfi", "-i", `gradients=s=${size}:c0=0x${a}:c1=0x${b}:x0=0:y0=${size.split("x")[1]}:x1=0:y1=0`, "-frames:v", "1", `${work}/${kind}${n}.jpg`) })
ff("-f", "lavfi", "-i", "gradients=s=1280x720:r=24:speed=0.02:c0=0x1b2a5c:c1=0x7a3b2e", "-f", "lavfi", "-i", "sine=440", "-t", "90", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", `${work}/film.mp4`)
const subtitles = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,20,20,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:01:30.00,Default,,0,0,0,,I kept the light on for you.\n`
const film = n => ({Id: "f" + n, Type: "Movie", Name: names[n], ProductionYear: 2020 + n, OfficialRating: "PG-13", RunTimeTicks: 9e8, Overview: "Two old friends reopen the harbor light and find that someone has kept it burning every winter since they left.",
  MediaSources: [{Id: "m", DefaultAudioStreamIndex: 1, DefaultSubtitleStreamIndex: 2, MediaStreams: [{Type: "Audio", Index: 1, DisplayTitle: "English AAC"}, {Type: "Subtitle", Index: 2, DisplayTitle: "English ASS"}]}]})
createServer((req, res) => {
  const {pathname: p, searchParams: q} = new URL(req.url, "http://x"), json = d => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)) }
  const picture = p.match(/^\/Items\/f(\d)\/Images\/(\w+)/)
  if (p === "/System/Info/Public") return json({ServerName: "Den", Version: "10.11"})
  if (p.endsWith("AuthenticateByName")) return json({AccessToken: "token", User: {Id: "u", Name: "jake"}})
  if (p === "/UserViews") return json({Items: [{Name: "Movies", Id: "m", CollectionType: "movies"}]})
  if (p === "/Items") return json({Items: q.has("Ids") ? [film(+q.get("Ids")[1])] : names.map((_, n) => film(n))})
  if (p.endsWith("/PlaybackInfo")) return json({PlaySessionId: "s", MediaSources: [{Id: "m", SupportsDirectPlay: true, MediaStreams: [{Type: "Subtitle", Index: 2, Codec: "ass", DeliveryMethod: "External", DeliveryUrl: "/subtitles.ass"}]}]})
  if (p === "/subtitles.ass") return res.end(subtitles)
  if (picture && picture[2] !== "Logo") return res.setHeader("Content-Type", "image/jpeg").end(readFileSync(`${work}/${picture[2] === "Primary" ? "p" : "w"}${picture[1]}.jpg`))
  if (p.endsWith("/stream")) {
    const all = readFileSync(work + "/film.mp4"), [, from, to] = req.headers.range?.match(/bytes=(\d+)-(\d*)/) ?? [], end = to ? +to : all.length - 1
    res.setHeader("Content-Type", "video/mp4"); res.setHeader("Accept-Ranges", "bytes")
    if (from) { res.statusCode = 206; res.setHeader("Content-Range", `bytes ${from}-${end}/${all.length}`) }
    return res.end(all.subarray(+(from ?? 0), end + 1))
  }
  if (picture) { res.statusCode = 404; return res.end() }
  json({Items: []})
}).listen(9001)
const data = mkdtempSync(tmpdir() + "/data-"), startWatchcloud = () => spawn("./watchcloud", {cwd: "watchcloud", env: {...process.env, DATA_DIR: data, PORT: "8000"}, stdio: "inherit"})
let watchcloud = startWatchcloud()

// ---------- hands and eyes
const KEYS = {home: 3, back: 4, up: 19, down: 20, left: 21, right: 22, ok: 23, enter: 66, delete: 67}
const press = async (...keys) => { for (const k of keys) { adb("shell", "input", "keyevent", String(KEYS[k])); await sleep(.7) } }
const type = async text => { adb("shell", "input", "text", text); await sleep(.7) }
const shot = (name) => run("sh", "-c", `adb exec-out screencap -p > ${pictures}${process.argv[2]}-${name}.png`)
async function until(what, check, seconds = 40) {
  let last
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(.5)) try { if (last = await check()) return last } catch (e) { last = e.message }
  throw Error(`Gave up waiting for: ${what} (${last})`)
}
// The words in the app's own screens, which aren't a web page.
const sees = text => until(`"${text}" on screen`, () => { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); return adb("shell", "cat", "/sdcard/ui.xml").includes(text) })
const keyboard = () => adb("shell", "dumpsys", "input_method").includes("mInputShown=true")
const inFront = () => adb("shell", "dumpsys", "activity", "activities").match(/ResumedActivity.*/)?.[0] ?? ""
// Runs something in the page, as if a finger had asked for it.
async function js(expression) {
  adb("forward", "tcp:9333", "localabstract:webview_devtools_remote_" + adb("shell", "pidof", APP).trim())
  const page = (await (await fetch("http://127.0.0.1:9333/json")).json()).find(t => t.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl)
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
const problems = []
const part = async (what, steps) => { try { await steps() } catch (e) { shot("problem-" + problems.length); problems.push(`${what}: ${e.message}`); note("PROBLEM", problems.at(-1)) } }
const page = (what, expression, seconds) => until(what, () => js(expression), seconds)
const start = () => adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity")
const link = url => adb("shell", `am start -W -a android.intent.action.VIEW -d '${url}'`)
const FOCUS = "(a => a.ariaLabel || a.innerText || a.placeholder || a.tagName)(document.activeElement)"

try {
  await until("Watchcloud", async () => (await fetch("http://127.0.0.1:8000/api/auth/options")).ok)
  // A new emulator restarts Google's own services for a while, and Android then closes every app that uses them.
  await sleep(tv ? 120 : 30)
  adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed")  // Android's one-time tip about full screen, which takes the first Back
  adb("install", "-r", "watchcloud.apk")
  start()

  // The address
  await sees("Where is your Watchcloud")
  await type("10.0.2.2:9999"); await press("enter")
  await sees("No answer from")
  shot("address")
  await press(...Array(4).fill("delete")); await type("8000"); await press("enter")
  await page("the first page", `document.querySelector(".gate h1")?.textContent === "Set up Watchcloud"`)
  note("agent", await js("navigator.userAgent"))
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
  await sleep(3); shot("home")

  // Watching
  if (tv) {
    note("home starts on", await js(FOCUS))
    for (let n = 0; n < 4 && !await js(`document.activeElement.matches(".card")`); n++) await press("down")
    await press("right", "right"); await sleep(1); shot("rows")
    note("card", await js(FOCUS)); await press("ok")
  } else await js(`document.querySelectorAll(".card")[2].click()`)
  await page("the title's page", `location.hash.includes("/item/") && !!document.querySelector(".pick")`)
  await sleep(2); shot("title")
  await (tv ? press("ok") : js(`document.querySelector(".acts .main").click()`))
  await page("the video", "video.currentTime > 3")
  note("video", await js(`$("how").textContent + ", " + video.videoWidth + "x" + video.videoHeight`))
  await part("subtitles", async () => {
    // The film is dark, so whatever is white on screen while the controls are hidden is the subtitle.
    const white = async () => {
      await js(`box.classList.add("quiet")`); await sleep(1); shot("subtitles")
      const grey = run("ffmpeg", "-v", "error", "-i", `${pictures}${process.argv[2]}-subtitles.png`, "-vf", tv ? "format=gray" : "crop=iw:ih*0.4:0:ih*0.3,format=gray", "-f", "rawvideo", "-")
      return grey.reduce((n, v) => n + (v > 230), 0)
    }
    await sleep(4)
    const seen = await white(); note("subtitles, white dots", seen)
    if (seen > 300) return
    note("frames told", await js(`new Promise(ok => { let n = 0; const f = () => { n++; video.requestVideoFrameCallback(f) }; f(); setTimeout(() => ok(n), 2000) })`))
    note("canvas", await js(`(c => [c.width, c.height, c.getBoundingClientRect().top, c.getBoundingClientRect().height, getComputedStyle(c).display].join())(document.querySelector("canvas.JASSUB"))`))
    note("webgl2", await js(`(g => g ? g.getParameter(g.VERSION) : "none")(document.createElement("canvas").getContext("webgl2"))`))
    for (const [name, change] of [["same again", "s"], ["not desynchronized", `s.replaceAll("desynchronized:!0", "desynchronized:!1")`], ["keeps its picture", `s.replaceAll("desynchronized:!0", "desynchronized:!1").replaceAll("preserveDrawingBuffer:!1", "preserveDrawingBuffer:!0")`], ["2d", `s.replaceAll('"webgl2"', '"none"').replaceAll("desynchronized:!0", "desynchronized:!1")`]]) try {
      await js(`(async () => {
        await drawing.pen?.destroy(); const s = await (await fetch(LIB + "worker.js")).text(), at = f => new URL(LIB + f, location).href
        const workerUrl = URL.createObjectURL(new Blob([${change}], {type: "text/javascript"})), {default: Pen} = await import(LIB + "jassub.js")
        const subContent = await (await fetch("/play/" + play.play + "/-/subs")).text()
        drawing.pen = new Pen({video, subContent, fonts: [], queryFonts: false, defaultFont: "liberation sans", availableFonts: {"liberation sans": at("default.woff2")}, workerUrl,
          wasmUrl: at("jassub-worker.wasm"), modernWasmUrl: at("jassub-worker-modern.wasm"), wasmWorkerUrl: at("jassub-worker.js"), modernWasmWorkerUrl: at("jassub-worker-modern.js")})
        await Promise.race([drawing.pen.ready, new Promise((_, no) => setTimeout(() => no(Error("never ready")), 12000))])
      })()`)
      await sleep(3); note(name, await white())
    } catch (e) { note(name, e.message) }
    throw Error("no subtitles on screen")
  })
  note("screen stays on", (adb("shell", "dumpsys", "power").match(/.*SCREEN_BRIGHT_WAKE_LOCK.*/g) ?? ["no"]).join().trim())
  await js("wake()"); await sleep(.5); shot("player")
  if (tv) await part("remote in the player", async () => {
    const at = await js("video.currentTime")
    await press("right"); await page("a 10 second skip", `video.currentTime > ${at + 9}`)
    await press("ok"); await page("a pause", "video.paused")
    await press("ok"); await page("playing again", "!video.paused")
  })
  else await part("full screen", async () => {
    await js(`$("full").click()`); await page("full screen", "!!document.fullscreenElement && innerWidth > innerHeight")
    await sleep(2); await js("wake()"); await sleep(.5); shot("full")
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

  // A room, and links
  await part("a room", async () => {
  await js(`getItem(home.rows[0].items[0].server, "f1").then(i => together(i))`)
  await page("a lobby", `!!document.querySelector(".lobby")`); await sleep(2); shot("room")
  if (!tv) {
    await js(`navigator.share({url: "https://example.com/#/room/X"})`); await until("Android's share sheet", () => /hooser|esolver/.test(inFront())); await sleep(1); shot("share"); await press("back")
  }
  })
  await part("links", async () => {
  link(`watchcloud:http://${HOST}/#/settings`); await page("a link to our own Watchcloud", `location.hash === "#/settings" && document.body.textContent.includes("Change Watchcloud")`)
  link("watchcloud:http://10.0.2.2:9001/#/room/X"); await sees("Open another Watchcloud"); await sleep(.5); shot("other"); await press("back")
  await js(`document.querySelector("a[href='watchcloud:servers']").click()`); await sees("Where is your Watchcloud"); await press("back")
  await until("the page again", () => js("document.visibilityState === 'visible'"))
  })

  // Watchcloud is off, then on again, and the sign-in is still there
  adb("shell", "am", "force-stop", APP); watchcloud.kill(); await sleep(2)
  start(); await sees("reach http"); shot("lost")
  watchcloud = startWatchcloud()
  await until("Watchcloud", async () => (await fetch("http://127.0.0.1:8000/api/auth/options")).ok)
  await press(tv ? "ok" : "enter"); await page("still signed in", `document.querySelectorAll(".card").length > 5`)

  // Back leaves from the first page
  await part("Back leaves the app", async () => { await press("back"); await until("the app closed", () => !inFront().includes(APP), 10) })
  if (problems.length) throw Error(problems.join("\n"))
  console.log("::notice::" + notes.join("%0A"))
  watchcloud.kill(); process.exit()
} catch (e) {
  shot("failed")
  const crash = adb("logcat", "-d").split("\n").filter(l => /FATAL EXCEPTION|AndroidRuntime: (Caused|java|at io)|Fatal signal|Abort message|DEBUG *: +(#0\d|signal)|lowmemorykiller: Kill|chromium: .*FATAL|(died|Killing|crash).*watchcloud|watchcloud.*(died|crash)/i.test(l)).map(l => l.slice(19, 230)).slice(-25)
  const where = await js(`location.hash + " | " + ${FOCUS} + " | " + main.innerText.slice(0, 200)`).catch(() => inFront())
  console.log("::error::" + [e.message, where, ...crash, ...notes].join("%0A").replaceAll("\n", "%0A"))
  watchcloud.kill(); process.exit(1)
}
