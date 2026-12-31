// A made-up Chromecast, which takes any film and lets the clock run: enough to see whether the app keeps steering it.
import {execFileSync} from "node:child_process"
import {readFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {createServer, type TLSSocket} from "node:tls"

const number = (n: number) => { const out: number[] = []; for (; n > 127; n >>>= 7) out.push(n & 127 | 128); return Buffer.from([...out, n]) }
const words = (field: number, text: string) => { const b = Buffer.from(text); return Buffer.concat([Buffer.from([field << 3 | 2]), number(b.length), b]) }
function read(b: Buffer) {
  const out: Record<number, string> = {}
  for (let at = 0; at < b.length;) {
    const next = () => { let n = 0; for (let by = 0; ; by += 7) { const c = b[at++]; n |= (c & 127) << by; if (c < 128) return n } }
    const key = next(), value = next()
    if ((key & 7) === 2) { out[key >> 3] = b.subarray(at, at + value).toString(); at += value }
  }
  return {from: out[2], to: out[3], space: out[4], said: JSON.parse(out[6])}
}

export function chromecast(port: number) {
  const key = `${tmpdir()}/cast.key`, cert = `${tmpdir()}/cast.crt`
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=cast"], {stdio: "ignore"})
  const box = {film: "", asked: 0, on: false, close: () => { server.close(); lines.forEach(l => l.destroy()) }}, lines = new Set<TLSSocket>()
  let at = 0, since = Date.now(), state = "IDLE", loud = .5
  const place = () => at + (state === "PLAYING" ? (Date.now() - since) / 1000 : 0), put = (to: number, now: string) => { at = to; state = now; since = Date.now() }
  const server = createServer({key: readFileSync(key), cert: readFileSync(cert)}, line => {
    lines.add(line); line.on("error", () => {}); line.on("close", () => lines.delete(line))
    let got = Buffer.alloc(0)
    line.on("data", (more: Buffer) => {
      for (got = Buffer.concat([got, more]); got.length > 4 && got.length >= 4 + got.readUInt32BE();) {
        const m = read(got.subarray(4, 4 + got.readUInt32BE())), s = m.said; got = got.subarray(4 + got.readUInt32BE())
        const say = (type: string, status: unknown) => { const body = Buffer.concat([Buffer.from([8, 0]), words(2, m.to), words(3, m.from), words(4, m.space), Buffer.from([40, 0]), words(6, JSON.stringify({type, requestId: s.requestId, status}))]), size = Buffer.alloc(4); size.writeUInt32BE(body.length); line.write(Buffer.concat([size, body])) }
        if (s.type === "LAUNCH") box.on = true
        if (s.type === "STOP") { box.on = false; state = "IDLE" }
        if (s.type === "SET_VOLUME") loud = s.volume.level
        if (s.type === "LOAD") { box.film = s.media.contentId; put(s.currentTime, "PLAYING") }
        if (s.type === "SEEK") put(s.currentTime, state)
        if (s.type === "PAUSE") put(place(), "PAUSED")
        if (s.type === "PLAY") put(place(), "PLAYING")
        if (m.space.endsWith(".media")) { box.asked++; say("MEDIA_STATUS", [{mediaSessionId: 1, playerState: state, currentTime: place(), media: {duration: 90}}]) }
        else if (m.space.endsWith(".receiver")) say("RECEIVER_STATUS", {volume: {level: loud}, applications: box.on ? [{appId: "CC1AD845", sessionId: "s", transportId: "t"}] : []})
      }
    })
  }).listen(port, "0.0.0.0")
  return box
}
