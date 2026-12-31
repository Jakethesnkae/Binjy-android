import assert from "node:assert/strict"
import {test} from "node:test"
import {addressOf, names, roomIn} from "./address.ts"

test("addresses", () => {
  const cases: [string | null, string | null][] = [
    [" 192.168.1.20:8000 ", "http://192.168.1.20:8000"], ["nas:8000", "http://nas:8000"], ["Nas.local/", "http://nas.local"], ["[fd00::1]:8000", "http://[fd00::1]:8000"],
    ["watch.example.com", "https://watch.example.com"], ["watch.example.com:8443/#/lib", "https://watch.example.com:8443"],
    ["HTTP://watch.example.com:80", "http://watch.example.com"], ["https://a.b/#/room/X|Y", "https://a.b"], ["https://a.b:443?x", "https://a.b"],
    ["", null], ["my server", null], ["ftp://a.b", null], ["javascript://a.b", null], ["https://", null], ["https://a.b:99999", null],
    ["https://good.com@evil.com", null], ["https://good.com\\.evil.com", null], [null, null],
  ]
  for (const [text, want] of cases) assert.equal(addressOf(text), want, String(text))
})

test("links to a room", () => {
  const cases: [string | null, string][] = [["mizly:join/39A-7M3", "39A7M3"], ["mizly://join/k7mq2x/", "K7MQ2X"], ["mizly:join/39A-7M3\"; alert(1)", ""], ["mizly:join/39A", ""], ["https://mizly.org/join#39A-7M3", ""], ["mizly:https://a.b/#/room/X", ""], [null, ""]]
  for (const [link, want] of cases) assert.equal(roomIn(link), want, String(link))
})

test("the right server at home", () => {
  for (const yes of [`{"ServerName":"Den","Id":"abc-1234"}`, `{"MediaContainer":{"machineIdentifier":"abc-1234"}}`, `<MediaContainer size="0" machineIdentifier="abc-1234" version="1.43">`]) assert.ok(names(yes, "abc-1234"), yes)
  for (const no of [`<meta name="abc-1234">`, `{"Id":"abc-12345"}`, `{"Name":"abc-1234"}`, ""]) assert.ok(!names(no, "abc-1234"), no)
})
