import AetherEngine
import AVFoundation
import Combine
import ExpoModulesCore
import UIKit

/// The only part of the iPhone app that isn't TypeScript: it puts AetherEngine on the screen, does what Mizly's page asks, and tells it
/// what happens. Android's PlayerModule.kt does the same with ExoPlayer, in the same words.
public final class MizlyPlayer: Module {
  public func definition() -> ModuleDefinition {
    Name("MizlyPlayer")

    AsyncFunction("full") { (_: Bool) in }   // React Native hides the status bar by itself here
    AsyncFunction("door") { "" }             // no Mizly inside this app
    // shortcut: finds nothing, because Apple only lets apps ask a whole network with a permission it gives out on request. Typed addresses work.
    AsyncFunction("near") { [[String: String]]() }

    View(FilmView.self) {
      Events("onHeard")
      AsyncFunction("load") { (view: FilmView, url: String, start: Double, audio: Int, sub: Int) in view.load(url, start, audio, sub) }
      AsyncFunction("stop") { (view: FilmView) in view.stop() }
      AsyncFunction("set") { (view: FilmView, name: String, value: Double) in view.set(name, value) }
    }
  }
}

final class FilmView: ExpoView {
  let onHeard = EventDispatcher()
  private let screen = AetherPlayerView(frame: .zero)
  private let words = UILabel()
  private let picture = UIImageView()   // subtitles of discs are pictures
  private var engine: AetherEngine?     // one for as long as the app runs
  private var ears = Set<AnyCancellable>()
  private var clock: Timer?
  private var film: (url: String, audio: Int, sub: Int)?
  private var turn = 0                  // goes up with every film, so an older one's news is ignored
  private var skips = 0
  private var ticks = 0
  private var paused = true
  private var speed: Float = 1
  private var volume: Float = 1
  private var muted = false
  private var settled = false           // the engine has the right tracks
  private var opened = false            // the page has heard that the film is there
  private var skipping = false
  private var waiting = false
  private var going = false             // it really runs, so a pause that nobody asked for comes from elsewhere

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    words.numberOfLines = 0
    words.textAlignment = .center
    for view in [screen, picture, words] as [UIView] { view.isHidden = true; addSubview(view) }
  }

  private func tell(_ name: String, _ data: Any? = nil) { onHeard(data.map { ["name": name, "data": $0] } ?? ["name": name]) }

  private func fail(_ why: String) { stop(); tell("failed", why) }

  private func fail(_ error: PlaybackErrorInfo?, _ otherwise: String) {
    let kind = error?.kind
    let unreachable = kind == .sourceRefused || kind == .sourceRateLimited || kind == .sourceCertificateRejected || error?.underlyingDomain == NSURLErrorDomain
    fail((unreachable ? "network " : "") + (kind?.rawValue ?? otherwise))
  }

  func stop() {
    turn += 1
    clock?.invalidate(); clock = nil
    ears.removeAll()
    if film != nil { engine?.stop() }
    film = nil
    settled = false; opened = false; skipping = false; waiting = false; going = false
    for view in [screen, picture, words] as [UIView] { view.isHidden = true }
    UIApplication.shared.isIdleTimerDisabled = false
  }

  /// Tracks count from 1 within their kind, as they are in the file. 0 is none.
  func load(_ url: String, _ start: Double, _ audio: Int, _ sub: Int) {
    stop()
    guard let from = URL(string: url) else { return fail("address") }
    let mine = turn
    film = (url, audio, sub)
    screen.isHidden = false
    Task {
      do {
        let engine = try self.engine ?? AetherEngine()
        self.engine = engine
        engine.nativeAudioSessionActivationEnabled = true
        engine.deactivatesAudioSessionOnStop = true
        engine.backgroundPlaybackEnabled = false
        engine.automaticallyRestoresForegroundVideo = true
        engine.bind(view: screen)
        var options = LoadOptions()
        options.autoplay = false
        try await engine.load(url: from, startPosition: start > 0 ? start : nil, options: options)
        guard mine == turn else { return }
        try choose(engine, audio, sub)
        listen(engine)
      } catch is CancellationError {
      } catch let e as Missing {
        if mine == turn { fail("\(e.what) missing") }
      } catch {
        if mine == turn { fail(engine?.errorInfo, "\(error)") }
      }
    }
  }

  private struct Missing: Error { let what: String }

  private func choose(_ engine: AetherEngine, _ audio: Int, _ sub: Int) throws {
    func nth(_ tracks: [TrackInfo], _ n: Int, _ what: String) throws -> Int {
      let own = tracks.filter { !$0.isExternal }.sorted { $0.id < $1.id }
      guard own.indices.contains(n - 1) else { throw Missing(what: what) }
      return own[n - 1].id
    }
    if audio > 0 {
      let id = try nth(engine.audioTracks, audio, "sound")
      // shortcut: a language that isn't the file's first choice opens the film twice. Asking the file first would slow down every other film.
      if engine.activeAudioTrackIndex != id { engine.selectAudioTrack(index: id) }
    }
    if sub > 0 { engine.selectSubtitleTrack(index: try nth(engine.subtitleTracks, sub, "subtitles")) } else { engine.clearSubtitle() }
  }

  private func listen(_ engine: AetherEngine) {
    settled = true
    engine.setRate(speed)
    engine.volume = muted ? 0 : volume
    // Later in the same turn, because the engine tells before its own values have changed.
    engine.$playbackPhase.receive(on: DispatchQueue.main).sink { [weak self] in self?.changed($0) }.store(in: &ears)
    engine.clock.$sourceTime.combineLatest(engine.$subtitleCues).receive(on: DispatchQueue.main).sink { [weak self] in self?.subtitle($0, $1) }.store(in: &ears)
    clock = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.tick() } }
    if !paused { engine.play() }
  }

  func set(_ name: String, _ value: Double) {
    switch name {
    case "pause":
      paused = value != 0
      going = false
      if settled { paused ? engine?.pause() : engine?.play() }
    case "speed":
      speed = min(max(Float(value), 0.1), 3)
      if settled { engine?.setRate(speed) }
    case "volume": volume = min(max(Float(value), 0), 1)
    case "mute": muted = value != 0
    case "time": skip(value)
    default: break
    }
    if settled { engine?.volume = muted ? 0 : volume }
  }

  private func skip(_ to: Double) {
    guard let engine, let film, settled else { return }
    // At the end the engine lets go of the film, so going back opens it again.
    if engine.playbackPhase == .ended { return load(film.url, to, film.audio, film.sub) }
    skips += 1
    let mine = (turn, skips)
    skipping = true; waiting = false
    Task {
      await engine.seek(to: to)
      guard mine == (turn, skips) else { return }
      skipping = false
      tell("time-pos", engine.currentTime)
      tell("ready")
    }
  }

  private func changed(_ phase: PlaybackPhase) {
    guard let engine, settled else { return }
    UIApplication.shared.isIdleTimerDisabled = phase == .playing
    switch phase {
    case .playing, .paused:
      if !opened {
        opened = true
        about(engine)
        if engine.duration > 0 { tell("duration", engine.duration) }
        tell("loaded"); tell("ready")
      } else if waiting { waiting = false; tell("paused-for-cache", false) }
      if phase == .playing { going = true }
      // Another app took the sound, or the headphones came out.
      else if going && !paused && !skipping { going = false; paused = true; tell("pause", true) }
    case .rebuffering, .stalled:
      if opened && !skipping && !waiting { waiting = true; tell("paused-for-cache", true) }
    case .ended: going = false; tell("eof-reached", true)
    case .error(let why): fail(engine.errorInfo, why)
    default: break
    }
  }

  /// The page runs its own clock in between, so rooms stay in step.
  private func tick() {
    guard let engine, opened else { return }
    if !skipping && engine.playbackPhase == .playing { tell("time-pos", engine.currentTime) }
    tell("demuxer-cache-time", engine.bufferedPosition)
    if ticks % 8 == 0 {
      tell("frame-drop-count", engine.liveTelemetry?.droppedFrameCount ?? 0)
      tell("hwdec-current", engine.activeVideoDecoder)
      tell("audio-decoder", engine.activeAudioDecoder)
    }
    ticks += 1
  }

  /// For the page's playback stats.
  private func about(_ engine: AetherEngine) {
    let kind = engine.sourceVideoFormat, dolby = kind == .dolbyVision, hdr = kind != .sdr
    tell("video-params", ["w": Int(engine.sourceVideoWidth), "h": Int(engine.sourceVideoHeight), "gamma": kind == .hlg ? "hlg" : hdr ? "pq" : "bt.1886", "colormatrix": dolby ? "dolbyvision" : ""])
    tell("video-target-params", ["gamma": hdr && engine.videoFormat != .sdr && AetherEngine.displayCapabilities.supportsHDR ? "pq" : "bt.1886"])
    tell("current-tracks/video/dolby-vision-profile", engine.sourceDVProfile)
    tell("container-fps", engine.sourceVideoFrameRate)
    tell("video-codec", engine.sourceVideoCodecName)
    tell("video-bitrate", engine.sourceVideoBitrate > 0 ? Int(engine.sourceVideoBitrate) : nil)
    tell("screen-hz", window?.screen.maximumFramesPerSecond)
    let sound = engine.audioTracks.first { $0.id == engine.activeAudioTrackIndex }
    tell("audio-codec-name", sound?.codec)
    tell("audio-bitrate", sound.flatMap { $0.bitrate > 0 ? Int($0.bitrate) : nil })
    tell("audio-params", sound.map { ["samplerate": $0.sampleRate, "channel-count": $0.channels] })
  }

  // ---------- subtitles from inside the file. White with a black edge, like everywhere else in Mizly
  private var shown: [Int] = []

  private func subtitle(_ time: Double, _ cues: [SubtitleCue]) {
    let now = cues.filter { $0.startTime <= time && time < $0.endTime }, ids = now.map(\.id)
    if ids == shown { return }
    shown = ids
    let text = now.compactMap(\.text).joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    words.isHidden = text.isEmpty
    words.text = text
    top = now.contains { ($0.placement?.alignment ?? 2) >= 7 }
    drawing = now.lazy.compactMap { cue -> SubtitleImage? in if case .image(let image) = cue.body { return image } else { return nil } }.first
    picture.isHidden = drawing == nil
    picture.image = drawing.map { UIImage(cgImage: $0.cgImage) }
    setNeedsLayout()
  }
  private var top = false
  private var drawing: SubtitleImage?

  override func layoutSubviews() {
    super.layoutSubviews()
    screen.frame = bounds
    let size = CGSize(width: Double(engine?.sourceVideoWidth ?? 16) * (engine?.sourceVideoPixelAspectRatio ?? 1), height: Double(engine?.sourceVideoHeight ?? 9))
    let film = size.width > 0 && size.height > 0 ? AVMakeRect(aspectRatio: size, insideRect: bounds) : bounds
    if let drawing {   // a disc's canvas can be taller than a film whose bars were cut off
      let canvas = drawing.canvasSize, tall = canvas.width > 0 && size.width > 0 ? film.width * canvas.height / canvas.width : film.height
      let on = CGRect(x: film.minX, y: film.midY - tall / 2, width: film.width, height: tall), at = drawing.position
      picture.frame = CGRect(x: on.minX + at.minX * on.width, y: on.minY + at.minY * on.height, width: at.width * on.width, height: at.height * on.height)
    }
    if !words.isHidden {
      let font = UIFont.systemFont(ofSize: max(17, film.height * 0.052), weight: .semibold)
      words.attributedText = NSAttributedString(string: words.text ?? "", attributes: [.font: font, .foregroundColor: UIColor.white, .strokeColor: UIColor.black, .strokeWidth: -3.5])
      words.textAlignment = .center
      let fits = words.sizeThatFits(CGSize(width: film.width * 0.9, height: film.height)), edge = film.height * 0.05
      words.frame = CGRect(x: film.midX - film.width * 0.45, y: top ? film.minY + edge : film.maxY - edge - fits.height, width: film.width * 0.9, height: fits.height)
    }
  }
}
