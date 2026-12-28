// What both tests watch: made-up films, a made-up Jellyfin with them on port 9001, a made-up Emby on 9002, and a real Mizly.
// Expects a built ./mizly/mizly and ffmpeg. HERE is what the device calls this computer.
import {execFileSync, spawn} from "node:child_process"
import {createServer} from "node:http"
import {mkdtempSync, readFileSync} from "node:fs"
import {writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"

export const HERE = process.env.HERE ?? "10.0.2.2", work = mkdtempSync(tmpdir() + "/media-")
export const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, {maxBuffer: 1 << 28, timeout: 120000, stdio: ["ignore", "pipe", "pipe"]})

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
createServer((req, res) => {
  const {pathname: p, searchParams: q} = new URL(req.url!, "http://x"), json = (d: object) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)) }
  const picture = p.match(/^\/Items\/f(\d)\/Images\/(\w+)/)
  if (p === "/System/Info/Public") return json({ServerName: "Den", Version: "10.11", Id: "den-12345", LocalAddress: `http://${HERE}:9001`})
  if (p.endsWith("AuthenticateByName")) return json({AccessToken: "token", User: {Id: "u", Name: "jake"}})
  if (p === "/UserViews") return json({Items: [{Name: "Movies", Id: "m", CollectionType: "movies"}]})
  if (p === "/Items") return json({Items: q.has("Ids") ? [film(+q.get("Ids")![1])] : names.map((_, n) => film(n))})
  if (p.endsWith("/PlaybackInfo")) return json({PlaySessionId: "s", MediaSources: [{Id: "m", Container: p.split("/")[2] in FILES ? "mkv" : "mp4", SupportsDirectPlay: true, MediaStreams: inside(p.split("/")[2]) || [{Type: "Subtitle", Index: 2, Codec: "ass", DeliveryMethod: "External", DeliveryUrl: "/subtitles.ass"}]}]})
  if (p === "/subtitles.ass") return res.end(subtitles)
  if (picture && picture[2] !== "Logo") return res.setHeader("Content-Type", "image/jpeg").end(readFileSync(`${work}/${picture[2] === "Primary" ? "p" : "w"}${picture[1]}.jpg`))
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
const data = mkdtempSync(tmpdir() + "/data-")
export const startMizly = (port = "8000") => spawn("./mizly", {cwd: "mizly", env: {...process.env, DATA_DIR: data, PORT: port}, stdio: "inherit"})
