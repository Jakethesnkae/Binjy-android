import AsyncStorage from "@react-native-async-storage/async-storage"
import * as ScreenOrientation from "expo-screen-orientation"
import {useEffect, useRef, useState} from "react"
import {Alert, AppState, BackHandler, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View} from "react-native"
import {SafeAreaProvider, SafeAreaView, useSafeAreaInsets, type EdgeInsets} from "react-native-safe-area-context"
import {WebView} from "react-native-webview"
import {device, door, emulated, Film, full, near, dotsWide, type FilmPlayer} from "../modules/player"
import {version} from "../package.json"
import {addressOf, findMizly, roomIn} from "./address"
import {carry, heard as heardLately, home, who} from "./home"
import {BACK, PAGE} from "./page"

const USUAL = "https://app.mizly.org"   // what the app opens, until someone changes it to a Mizly of their own

/** Tells how much room the phone's clock and buttons take. Only something inside the provider can know that. */
function Room({tell}: {tell: (room: EdgeInsets) => void}) {
  const room = useSafeAreaInsets()
  useEffect(() => tell(room), [room.top, room.bottom])
  return null
}

/** Shows a Mizly full screen. Apart from asking for its address, everything on screen is Mizly's own page. */
export default function App() {
  const [saved, setSaved] = useState<string>()   // undefined until it has been read
  const [at, setAt] = useState<{server: string, url: string, turn: number}>()   // what the page shows; a new turn starts it afresh
  const [asking, setAsking] = useState(false)
  const [lost, setLost] = useState("")
  const [wide, setWide] = useState(false)   // the player fills the screen, bars and all
  const [filming, setFilming] = useState(false)   // the player is open
  const {width, height} = useWindowDimensions(), whole = wide || filming && width > height   // a film on a device held sideways gets all of it, the camera's corner too
  useEffect(() => { full(whole).catch(() => {}) }, [whole])
  const [edge, setEdge] = useState(false)   // the page leaves that room itself, so its pictures may go behind the clock
  const around = useRef({top: 0, bottom: 0})
  const [floating, setFloating] = useState(false)   // the film is in a small window over another app
  const alone = useRef("")   // the address of the Mizly inside this app, if there is one
  const web = useRef<WebView<object>>(null), film = useRef<FilmPlayer>(null), page = useRef({url: "", canGoBack: false}), focused = useRef(0)
  const room = useRef(""), there = useRef(false)   // a room somebody was invited to, and whether the page is there to show it

  const open = (server: string, url = server + "/") => {
    setAsking(false); setLost("")
    if (at?.server === server && !lost) web.current?.injectJavaScript(`location.href = ${JSON.stringify(url)}; true`)
    else { page.current = {url: "", canGoBack: false}; setAt({server, url, turn: (at?.turn ?? 0) + 1}) }
  }
  /** Goes to the room once the page is there. It asks for a name first, so nobody joins by just opening a link. */
  const join = () => { if (room.current && there.current) { web.current?.injectJavaScript(`location.hash = "#/party/${room.current}"; true`); room.current = "" } }
  /** Opens mizly:https://address/#/room/… and says whether it was one of those. */
  const follow = (link: string | null | undefined) => {
    if (roomIn(link)) { room.current = roomIn(link); join(); return false }
    if (alone.current) return false
    const url = link?.match(/^mizly:(https?:\/\/.*)/i)?.[1], server = addressOf(url)
    if (!url || !server) return false
    if (server === saved) open(server, url)
    // Any web page can make such a link, so nobody lands on a stranger's sign-in page without noticing.
    else Alert.alert("Open another Mizly?", `This link goes to ${server}. Only continue if you know who sent it.`, [{text: "Cancel", style: "cancel"}, {text: "Open", onPress: () => open(server, url)}], {cancelable: true})
    return server === saved
  }
  useEffect(() => { void heardLately() }, [])
  useEffect(() => { void Linking.getInitialURL().catch(() => null).then(link => { if (roomIn(link)) follow(link) }) }, [])   // with Mizly inside the app, the other place that asks isn't reached
  /** Opens the Mizly inside this app. It gets another address when Android stopped it in the background. */
  const enter = () => door().then(to => {
    if (to && to !== alone.current) { const server = addressOf(to)!; alone.current = to; page.current = {url: "", canGoBack: false}; setLost(""); setAt(at => ({server, url: to, turn: (at?.turn ?? 0) + 1})) }
    return !!to
  })
  useEffect(() => {
    enter().catch(e => { setLost(String(e)); return true }).then(inside => { if (!inside) AsyncStorage.getItem("server").catch(() => null).then(s => setSaved(s ?? USUAL)) })
    const s = AppState.addEventListener("change", now => { if (now === "active" && alone.current) enter().catch(() => {}) })
    return () => s.remove()
  }, [])
  useEffect(() => {
    if (saved === undefined) return
    Linking.getInitialURL().catch(() => null).then(link => { if (!follow(link) && saved) open(saved) })
  }, [saved === undefined])
  // These two are renewed on every render, so they always see the current state.
  useEffect(() => { const s = Linking.addEventListener("url", e => { follow(e.url) }); return () => s.remove() })
  useEffect(() => {
    const s = BackHandler.addEventListener("hardwareBackPress", () => {
      if (asking && at && !lost) setAsking(false)
      else if (panel) return false
      else web.current?.injectJavaScript(BACK)
      return true
    })
    return () => s.remove()
  })

  const makeRoom = (room = around.current) => { around.current = room; web.current?.injectJavaScript(`(s => { s.setProperty("--high", "${whole ? 0 : Math.round(room.top)}px"); s.setProperty("--low", "${whole ? 0 : Math.round(room.bottom)}px") })(document.documentElement.style); true`) }
  useEffect(() => { if (edge) makeRoom() }, [edge, whole])
  /** What the page may ask of the app. */
  const command = (what: string) => {
    if (what === "servers") setAsking(true)
    else if (what === "back") page.current.canGoBack ? web.current?.goBack() : BackHandler.exitApp()
    else if (what === "wide" || what === "any") {
      setWide(what === "wide")
      void (what === "wide" ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE) : ScreenOrientation.unlockAsync()).catch(() => {})
    }
    else if (what === "film" || what === "no film") setFilming(what === "film")
    else if (what === "edge") { setEdge(true); makeRoom() }
    else if (what.startsWith("own?")) own(JSON.parse(what.slice(4)))
    else if (what.startsWith("share?")) Share.share({message: decodeURIComponent(what.slice(6))}).catch(() => {})
  }
  /** What the page asks of ExoPlayer, and what it hears back. */
  const own = (o: {do: string, url?: unknown, start?: unknown, pick?: {audio?: unknown, sub?: unknown}, name?: unknown, value?: unknown, type?: unknown, id?: unknown, tried?: unknown, ask?: unknown, address?: unknown, method?: unknown, path?: unknown, headers?: unknown, body?: unknown}) => {
    const n = (v: unknown) => Number(v) || 0, answer = (got: Promise<unknown>, none: unknown) => void got.catch(() => none).then(got => heard({name: "answer", data: {ask: n(o.ask), got}}))
    if (o.do === "load" && /^https?:\/\//.test(String(o.url))) film.current?.load(String(o.url), n(o.start), n(o.pick?.audio), n(o.pick?.sub)).catch(() => {})
    else if (o.do === "near") near().then(all => Promise.all(all.map(async n => ({...n, ...await who(n.address)})))).catch(() => []).then(data => heard({name: "near", data}))
    else if (o.do === "home") answer(home(o), "")
    else if (o.do === "who") answer(who(o.address), null)
    else if (o.do === "carry") answer(carry(o), {status: 0})
    else if (o.do === "stop") film.current?.stop().catch(() => {})
    else if (o.do === "set") film.current?.set(String(o.name), n(o.value)).catch(() => {})
  }
  const heard = (what: object) => { if (addressOf(page.current.url) === at?.server) web.current?.injectJavaScript(`window.mizlyHear?.(${JSON.stringify(what)}); true`) }
  const mayOpen = (url: string) => {
    if (url.startsWith("mizly:")) { if (addressOf(page.current.url) === at?.server) command(url.slice(6)); return false }
    if (addressOf(url) === at?.server) return true
    if (addressOf(url)) Linking.openURL(url).catch(() => {})   // the browser someone chose on this device, also for Plex. TVs often have none
    return false
  }

  const panel = asking || !!lost
  useEffect(() => { if (at && !panel) web.current?.requestFocus() }, [at, panel])   // so a remote's keys reach the page
  return <SafeAreaProvider style={[look.ground, filming && look.black]}><SafeAreaView style={look.fill} edges={whole || floating ? [] : edge && !panel ? ["right", "left"] : ["top", "right", "bottom", "left"]}><Room tell={room => { around.current = room; if (edge) makeRoom(room) }} /><KeyboardAvoidingView style={look.fill} behavior="padding">
    <StatusBar barStyle="light-content" />
    {at && <View style={[look.fill, panel && look.hidden]}>
      {/* The page is see-through while a film plays, and the film is behind it. */}
      <Film ref={film} style={StyleSheet.absoluteFill} pointerEvents="none" onHeard={e => e.nativeEvent.name === "floating" ? setFloating(!!e.nativeEvent.data) : heard({name: e.nativeEvent.name, data: e.nativeEvent.data})} />
      <WebView<object> key={at.turn} ref={web} source={{uri: at.url}} style={look.clear} containerStyle={[look.clear, floating && look.unseen]}
        applicationNameForUserAgent={`MizlyApp/${version}+exo+home+zoom+words+night+late+out${Platform.isTV ? "+rate TV" : ""}`} originWhitelist={["*"]} setSupportMultipleWindows={false}
        allowsFullscreenVideo mediaPlaybackRequiresUserAction={false}   // a room starts everyone's video by itself
        injectedJavaScriptBeforeContentLoaded={`window.mizlyDevice = ${JSON.stringify(device())};${Platform.isTV ? ` window.mizlyPanel = ${dotsWide()};` : ""} true`} injectedJavaScript={PAGE} onShouldStartLoadWithRequest={r => mayOpen(r.url)}
        onMessage={e => { if (addressOf(e.nativeEvent.url) === at.server || e.nativeEvent.data === "back") command(e.nativeEvent.data) }}
        onNavigationStateChange={n => { page.current = {url: n.url, canGoBack: n.canGoBack} }}
        // Once per start, and before the page has anything on it: Android then picks the first link, and that would take the remote away from where it was.
        onLoad={e => { there.current = addressOf(e.nativeEvent.url) === at.server; join() }}
        onLoadStart={() => { there.current = false; setFilming(false); setEdge(false); film.current?.stop().catch(() => {}); if (!panel && focused.current !== at.turn) { focused.current = at.turn; web.current?.requestFocus() } }}
        onError={e => alone.current ? void setTimeout(() => { alone.current = ""; enter().catch(() => {}) }, 1000) : setLost(e.nativeEvent.description.startsWith("SSL") ? "This device doesn't trust its security certificate." : "Check that it's running and that this device is connected.")}
        onRenderProcessGone={() => setAt({...at, url: alone.current || at.server + "/", turn: at.turn + 1})} renderError={() => <View style={look.ground} />}
        webviewDebuggingEnabled={emulated} />{/* lets the test look inside the page */}
    </View>}
    {panel && (lost && !at ? <Panel title="Mizly couldn't start" text={lost}><Choice text="Try again" main onPress={() => { enter().catch(e => setLost(String(e))) }} /></Panel> : lost && !asking ? <Panel title={`Can't reach ${at!.server}`} text={lost}>
      <Choice text="Try again" main onPress={() => open(at!.server)} />
      <Choice text="Change address" onPress={() => setAsking(true)} />
    </Panel> : <Ask saved={saved && saved !== USUAL ? saved : ""} done={server => { AsyncStorage.setItem("server", server).catch(() => {}); setSaved(server); open(server) }} />)}
  </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider>
}

function Ask({saved, done}: {saved: string, done: (server: string) => void}) {
  const [text, setText] = useState(saved), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [on, setOn] = useState(false)
  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const connect = async () => {
    const address = addressOf(text.trim() || USUAL)
    if (busy) return
    if (!address) return setNote("That doesn't look like an address.")
    setBusy(true); setNote("Looking…")
    let sorry = `Something answered at ${address}, but it isn't Mizly.`
    const found = await findMizly(address).catch(() => { sorry = `No answer from ${address}. Check the address, and that this device is on the same network.`; return null })
    if (!here.current) return
    setBusy(false)
    if (found) done(found); else setNote(sorry)
  }
  return <Panel title="Where is your Mizly?" text={`Press Connect for ${USUAL.slice(8)}, or type another address.`} note={note}>
    <TextInput style={[look.field, on && look.on]} value={text} onChangeText={setText} onSubmitEditing={connect} autoFocus onFocus={() => setOn(true)} onBlur={() => setOn(false)}
      placeholder={USUAL.slice(8)} placeholderTextColor="#8c8c8c" inputMode="url" returnKeyType="go" submitBehavior="submit" autoCapitalize="none" autoCorrect={false} autoComplete="off" accessibilityLabel="Address" />
    <Choice text="Connect" main onPress={connect} />
  </Panel>
}

function Panel({title, text, note, children}: {title: string, text: string, note?: string, children: React.ReactNode}) {
  return <ScrollView contentContainerStyle={look.panel} keyboardShouldPersistTaps="handled"><View style={look.inside}>
    <Image source={require("../assets/logo.png")} style={look.logo} />
    <Text style={look.title} accessibilityRole="header">{title}</Text>
    <Text style={look.text}>{text}</Text>
    {children}
    <Text style={look.note} accessibilityLiveRegion="polite">{note}</Text>
  </View></ScrollView>
}

function Choice({text, main, onPress}: {text: string, main?: boolean, onPress: () => void}) {
  const [on, setOn] = useState(false)   // the ring shows where the TV remote is
  return <Pressable style={[look.ring, on && look.on]} accessibilityRole="button" onPress={onPress} onFocus={() => setOn(true)} onBlur={() => setOn(false)} hasTVPreferredFocus={main && text !== "Connect"}>
    <View style={[look.choice, main && look.main]}><Text style={[look.word, main && look.mainWord]}>{text}</Text></View>
  </Pressable>
}

const look = StyleSheet.create({
  ground: {flex: 1, backgroundColor: "#101012"}, black: {backgroundColor: "#000"}, clear: {flex: 1, backgroundColor: "transparent"}, fill: {flex: 1}, hidden: {display: "none"}, unseen: {opacity: 0},   // not hidden: its page has to go on
  panel: {flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 24}, inside: {width: "100%", maxWidth: 400},
  logo: {width: 60, height: 60}, title: {marginTop: 20, color: "#fff", fontSize: 30, fontWeight: "700"}, text: {marginTop: 8, marginBottom: 20, color: "#cfcfcf", fontSize: 16},
  field: {height: 56, paddingHorizontal: 18, marginBottom: 10, borderRadius: 16, borderWidth: 2, borderColor: "transparent", backgroundColor: "#2d2d2f", color: "#fff", fontSize: 17},
  ring: {marginHorizontal: -6, padding: 3, borderRadius: 34, borderWidth: 3, borderColor: "transparent"}, on: {borderColor: "#fff"},
  choice: {minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: 28, backgroundColor: "#333336"}, main: {backgroundColor: "#fff"},
  word: {color: "#fff", fontSize: 16, fontWeight: "500"}, mainWord: {color: "#000"}, note: {marginTop: 10, minHeight: 40, color: "#ffb38a", fontSize: 15},
})
