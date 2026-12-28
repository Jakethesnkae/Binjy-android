// Uses the real app on a running iPhone simulator, against a real Mizly and a made-up Jellyfin: node test/ios.ts
// Expects the simulator to be booted with the app installed, a built ./mizly/mizly, and ffmpeg.
import {createServer, request} from "node:http"
import {mkdirSync, writeFileSync} from "node:fs"
import {run, startMizly} from "./den.ts"

const APP = "io.github.jakethesnkae.mizly", pictures = new URL("pictures/", import.meta.url).pathname, notes: string[] = [], problems: string[] = []
mkdirSync(pictures, {recursive: true})
const sim = (...args: string[]) => run("xcrun", "simctl", ...args).toString()
const sleep = (s: number) => new Promise(ok => setTimeout(ok, s * 1000)), said = (e: unknown) => e instanceof Error ? e.message : String(e)
const note = (what: string, value: unknown) => { console.log(what, value); notes.push(`${what}: ${value}`) }
const shot = (name: string) => sim("io", "booted", "screenshot", `${pictures}iphone-${name}.png`)
async function until<T>(what: string, check: () => T | Promise<T>, seconds = 40): Promise<T> {
  let last: unknown
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(.5)) try { const got = await check(); if (got) return got; last = got } catch (e) { last = said(e) }
  throw Error(`Gave up waiting for: ${what} (${last})`)
}

// Apple has no way to look inside an app's page from a script. So the page comes through here, with a line in it that asks what to do.
type Wish = {code: string, ok(v: unknown): void, no(e: Error): void}
let wishes: Wish[] = [], asked: ((w: Wish) => void) | null = null, busy: Wish | null = null
const hands = `<script>(async () => { for (;;) { try {
  const code = await (await fetch("/test/next")).text(); if (!code) continue
  let out; try { out = {got: await (0, eval)(code)} } catch (e) { out = {error: String(e)} }
  await fetch("/test/did", {method: "POST", body: JSON.stringify(out)}) } catch { await new Promise(ok => setTimeout(ok, 500)) } } })()</script>`
createServer((req, res) => {
  if (req.url === "/test/next") {
    const give = (w: Wish) => { asked = null; clearTimeout(late); busy = w; res.end(w.code) }, late = setTimeout(() => { if (asked === give) asked = null; res.end() }, 10000)
    const next = wishes.shift()
    return next ? give(next) : void (asked = give)
  }
  if (req.url === "/test/did") { let text = ""; req.on("data", d => text += d).on("end", () => { const {got, error} = JSON.parse(text), w = busy; busy = null; res.end(); error ? w?.no(Error(error)) : w?.ok(got) }); return }
  const page = req.url === "/", to = request({port: 8010, path: req.url, method: req.method, headers: page ? {...req.headers, "accept-encoding": "identity", "if-none-match": ""} : req.headers}, from => {
    const headers = {...from.headers}; delete headers["content-security-policy"]
    if (!page) { res.writeHead(from.statusCode!, headers); return void from.pipe(res) }
    delete headers["content-length"]; delete headers.etag; let html = ""
    from.on("data", d => html += d).on("end", () => { res.writeHead(from.statusCode!, headers); res.end(html + hands) })
  })
  to.on("error", () => res.destroy()); req.pipe(to); res.on("close", () => to.destroy())
}).listen(8000)
const js = (code: string) => new Promise<any>((ok, no) => {
  const late = setTimeout(() => { wishes = wishes.filter(x => x !== w); no(Error("the page didn't answer")) }, 15000)
  const w: Wish = {code, ok: v => { clearTimeout(late); ok(v) }, no: e => { clearTimeout(late); no(e) }}
  asked ? asked(w) : wishes.push(w)
})
const page = (what: string, expression: string, seconds?: number) => until(what, () => js(expression), seconds)
const part = async (what: string, steps: () => Promise<void>) => { try { await steps() } catch (e) { shot("problem-" + problems.length); problems.push(`${what}: ${said(e)}`); note("PROBLEM", problems.at(-1)) } }
const pixels = (name: string, filter: string) => run("ffmpeg", "-v", "error", "-i", `${pictures}iphone-${name}.png`, "-vf", filter, "-f", "rawvideo", "-")
const white = (name: string, from: number) => pixels(name, `crop=iw:ih*0.3:0:ih*${from},format=gray`).reduce((n: number, v: number) => n + Number(v > 230), 0)
const green = (name: string) => { const [r, g, b] = pixels(name, "crop=8:8:iw/2:ih/2,scale=1:1,format=rgb24"); note(name, `${r},${g},${b}`); if (!(g > 110 && r < 90 && b < 110)) throw Error("the film isn't on the screen") }

try {
  let mizly = startMizly("8010")
  await until("Mizly", async () => (await fetch("http://127.0.0.1:8010/api/auth/options")).ok)
  // The address someone would have typed the first time
  const settings = `${sim("get_app_container", "booted", APP, "data").trim()}/Library/Application Support/${APP}/RCTAsyncLocalStorage_V1`
  mkdirSync(settings, {recursive: true}); writeFileSync(settings + "/manifest.json", JSON.stringify({server: "http://127.0.0.1:8000"}))
  const began = Date.now(); sim("launch", "booted", APP)
  await page("the first page", `document.querySelector(".gate h1")?.textContent === "Set up Mizly"`, 120)
  note("first page after", (Date.now() - began) / 1000 + " s"); note("agent", await js("navigator.userAgent")); await sleep(1); shot("setup")
  await js(`document.querySelectorAll(".gate input").forEach((i, n) => i.value = ["jake", "jake@example.com", "correct-horse-9"][n]); document.querySelector(".gate form").requestSubmit()`)
  await page("an empty home page", `document.body.textContent.includes("Add your first server")`)
  await js(`api("/api/connect", {type: "jellyfin", address: "http://127.0.0.1:9001", username: "jake", password: "x"}).then(() => void setTimeout(() => location.reload(), 300))`)
  await page("titles", `document.querySelectorAll(".card").length > 5 && !!document.querySelector(".scene")`); await sleep(3); shot("home")

  const watch = async (id: string) => {
    await js(`location.hash = "#/item/" + home.rows[0].items[0].server + "/${id}"; 0`); await page("its page", `location.hash.endsWith("/${id}") && !!document.querySelector(".acts .main")`); await sleep(1)
    if (id === "f3") shot("title")
    await js(`document.querySelector(".acts .main").click()`)
    await page("the film", "video.currentTime > 3").catch(async e => { throw Error(said(e) + "\n" + await js(`JSON.stringify([own, spare, video.currentTime, video.readyState, video.error?.message, $("how").textContent, $("people").textContent, logs.slice(-4)])`)) })
  }
  const close = async () => { await js(`$("close").click()`); await sleep(1.5) }
  await part("AetherEngine", async () => {
    await watch("f3")
    if (!await js("own")) throw Error("the page played it by itself, " + await js("spare"))
    await js(`setPref("stats", true); box.classList.add("quiet")`); await sleep(2.5); note("stats", (await js(`$("stats").textContent`)).replaceAll("\n", ", ")); await js(`setPref("stats", false)`)
    await js("wake()"); await sleep(.5); shot("player")
    await js("screen_()"); await page("sideways", "innerWidth > innerHeight"); await sleep(2); await js("wake()"); await sleep(.5); shot("full")
    await js(`box.classList.add("quiet")`); await sleep(1); shot("film"); green("film")
    const words = Math.max(white("film", .6), white("film", .7)); note("subtitle", words + " white dots"); if (words < 300) throw Error("its subtitle isn't on the screen")
    const at = await js("video.currentTime")
    await js("skip(30)"); await page("a skip", `!video.seeking && video.currentTime > ${at + 30} && video.currentTime < ${at + 45}`)
    await js("toggle()"); await sleep(1.5); const held = await js("video.currentTime"); await sleep(1.5)
    if (await js("video.currentTime") !== held) throw Error("a pause doesn't hold")
    await js("toggle()"); await page("playing again", `video.currentTime > ${held + 1}`)
    sim("launch", "booted", "com.apple.Preferences"); await sleep(6); sim("launch", "booted", APP); await sleep(2)
    const after = await js("video.currentTime"); note("6 s away", `${held.toFixed(1)} to ${after.toFixed(1)}`)
    await page("playing after coming back", `!video.paused && video.currentTime > ${after + 1}`)
    await js(`box.classList.add("quiet")`); await sleep(1); shot("back"); green("back")
    await js("seekTo(video.duration - 2)"); await page("the end", "video.ended"); await js("seekTo(5); video.play(); 0"); await page("playing it again", "!video.ended && video.currentTime > 6")
    await close()
  })
  for (const [id, what] of [["f4", "dts"], ["f7", "truehd"], ["f5", "odd"], ["f6", "disc"]]) await part(what, async () => {
    try {
      await watch(id); await js(`setPref("stats", true)`); await sleep(2.5); note(what, (await js(`[own, $("how").textContent, video.error?.message].join(", ") + ", " + $("stats").textContent`)).replaceAll("\n", ", ")); await js(`setPref("stats", false)`)
      if (!await js("own")) throw Error("AetherEngine didn't play it")
      await js(`box.classList.add("quiet")`); await sleep(1); shot(what); green(what)
    } finally { await close() }
  })
  await part("the page's own subtitles", async () => {
    await watch("f1"); await js(`box.classList.add("quiet")`); await sleep(4); shot("subtitles")
    const words = white("subtitles", .35); note("page subtitle", words + " white dots"); if (words < 300) throw Error("no subtitles on screen")
    await close()
  })
  // Mizly is off, then on again, and the sign-in is still there
  await part("without Mizly", async () => {
    sim("terminate", "booted", APP); mizly.kill(); await sleep(2)
    sim("launch", "booted", APP); await sleep(6); shot("lost")
    sim("terminate", "booted", APP); mizly = startMizly("8010"); await until("Mizly", async () => (await fetch("http://127.0.0.1:8010/api/auth/options")).ok)
    sim("launch", "booted", APP); await page("still signed in", `document.querySelectorAll(".card").length > 5`, 60)
  })
  mizly.kill()
  console.log("::notice::" + notes.join("%0A"))
  if (problems.length) throw Error(problems.join("\n"))
  process.exit()
} catch (e) {
  try { shot("end") } catch {}
  console.log("::error::" + said(e).replaceAll("\n", "%0A")); console.log("::notice::" + notes.join("%0A")); process.exit(1)
}
