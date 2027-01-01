// Runs inside Mizly's page once it has loaded, and tells the app what the page can't do by itself.
export const PAGE = `(() => {
  if (window.inMizlyApp) return
  window.inMizlyApp = true
  const say = what => ReactNativeWebView.postMessage(what)
  navigator.share = async ({url}) => say("share?" + encodeURIComponent(url))
  addEventListener("click", e => { const a = e.target.closest?.("a[href^='mizly:']"); if (a) { e.preventDefault(); say(a.href.slice(6)) } }, true)
  document.addEventListener("fullscreenchange", () => say(document.fullscreenElement ? "wide" : "any"))
  // Around a film the screen is black, and it gets all of it when the device is held sideways.
  let film = false
  new MutationObserver(() => { const now = document.body.classList.contains("watching"); if (now !== film) { film = now; say(film ? "film" : "no film") } }).observe(document.body, {attributes: true, attributeFilter: ["class"]})
  // Leaving the app stops the video, and nothing in the page may start it again until someone is back.
  const play = HTMLMediaElement.prototype.play
  let going = null
  HTMLMediaElement.prototype.play = function () { return document.hidden ? Promise.reject(new DOMException("The app is in the background", "AbortError")) : play.call(this) }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { const v = document.querySelector("video"); going = v && !v.paused ? v : null; going?.pause() }
    else going?.play().catch(() => {})
  })
})(); true`

// The Back key: closes an open menu, then out of full screen, then whatever Mizly has open, and only then the page before or out of the app.
export const BACK = `(document.fullscreenElement && !document.querySelector("dialog[open]") ? document.exitFullscreen() : typeof appBack === "function" && appBack()) || ReactNativeWebView.postMessage("back"); true`
