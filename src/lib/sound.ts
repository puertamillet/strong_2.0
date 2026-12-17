import { haptic } from './haptics'
import { isNativeApp, StrongNative } from './native'
import { FADED, NOTES, PING_DEFAULTS, PING_LENGTH, type PingOptions } from './ping'

/**
 * The sound at the end of a rest, the ping (lib/ping). The web app synthesises it with Web Audio,
 * so there is no sound file to download or cache; the iPhone app plays it natively (lib/native).
 */

/** Schedules the ping on `ctx` in `delay` seconds and returns how long until it is over, in seconds. */
export function playPing(
  ctx: BaseAudioContext,
  options: PingOptions = {},
  destination: AudioNode = ctx.destination,
  delay = 0.03,
): number {
  const { volume } = { ...PING_DEFAULTS, ...options }
  const out = ctx.createGain()
  out.gain.value = volume
  out.connect(destination)
  const t = ctx.currentTime + delay
  for (const { frequency, start, peak, attack, end } of NOTES) {
    const osc = ctx.createOscillator()
    osc.frequency.value = frequency
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, t + start)
    env.gain.linearRampToValueAtTime(peak, t + attack)
    env.gain.exponentialRampToValueAtTime(FADED, t + end)
    osc.connect(env).connect(out)
    osc.start(t + start)
    osc.stop(t + end + 0.01)
  }
  return delay + PING_LENGTH
}

let audio: AudioContext | null = null

/**
 * The ping plays over whatever the iPhone is playing (a podcast, music) and never pauses it: that
 * is iOS's "ambient" audio, which Safari uses for Web Audio and which is asked for here anyway where
 * the Audio Session API exists (Safari 17+). The price is that with the iPhone in silent mode the
 * ping doesn't sound, and then the notification's vibration is the warning. Sounding in silent
 * mode takes "playback" audio, which pauses the podcast, and iOS doesn't give it back afterwards.
 */
function mixWithOtherAudio(): void {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session && session.type !== 'ambient') session.type = 'ambient'
  } catch {
    // No Audio Session API: Web Audio is ambient anyway.
  }
}

/**
 * Gets the shared audio context running. iOS only lets a page play sound from a context started
 * during a tap, so this runs when a rest starts (the tap on ✓) and the ping uses the same context
 * when the rest is over; after the ping it is closed (see signalRestOver). The iPhone app has no
 * audio context at all: it plays the ping natively.
 */
export function primeAudio(): AudioContext | null {
  if (isNativeApp) return null
  try {
    mixWithOtherAudio()
    if (!audio) {
      const Ctx =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return null
      audio = new Ctx()
    }
    clearTimeout(release)
    if (audio.state !== 'running') void audio.resume().catch(() => {})
    return audio
  } catch {
    return null
  }
}

let release: ReturnType<typeof setTimeout> | undefined

/**
 * The ping, plus a vibration where the browser can, when the rest is over. On iPhone a web app can't
 * vibrate on its own (see haptics): the notification, which also comes with the app open, does. When
 * the ping has sounded the audio context is closed, so the page holds no audio while you rest; the
 * next rest opens a new one (see primeAudio).
 *
 * The iPhone app vibrates, and its ping also sounds with the iPhone in silent mode, over the podcast
 * or the music, which only get lower for a moment.
 */
export function signalRestOver(): void {
  haptic([200, 100, 200])
  if (isNativeApp) {
    void StrongNative.ping().catch(() => {})
    return
  }
  try {
    const ctx = primeAudio()
    if (!ctx) return
    const seconds = playPing(ctx)
    clearTimeout(release)
    release = setTimeout(() => {
      if (audio === ctx) audio = null
      void ctx.close().catch(() => {})
    }, (seconds + 0.3) * 1000)
  } catch {
    // Audio not available.
  }
}

/**
 * The ping and the vibration at each change of step of a cardio session (lib/cardioRun); with
 * `sound` false, only the vibration. Unlike the end of a rest, the web app keeps its audio open
 * afterwards, ready for the next step: the session's taps opened it (primeAudio), and nothing else
 * would until the next tap. It is let go when the session ends (releaseAudio).
 */
export function signalStep(sound = true): void {
  haptic([200, 100, 200])
  if (!sound) return
  if (isNativeApp) {
    void StrongNative.ping().catch(() => {})
    return
  }
  try {
    const ctx = audio
    if (!ctx) return
    clearTimeout(release)
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    playPing(ctx)
  } catch {
    // Audio not available.
  }
}

/** The cardio session is over: the web app lets go of the audio it kept open (see signalStep). */
export function releaseAudio(): void {
  if (isNativeApp || !audio) return
  clearTimeout(release)
  const ctx = audio
  audio = null
  void ctx.close().catch(() => {})
}
