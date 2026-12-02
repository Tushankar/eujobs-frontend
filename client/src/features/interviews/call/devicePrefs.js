/*
 * The person's own mic and camera choice for calls on this device (2026-12-02, owner: "if the mic or camera was off,
 * a reload must keep it off"). Set by the lobby and the call's own buttons; read when a call starts. Browser storage
 * may be unavailable (private windows): both on is the default then.
 */
const KEY = 'eujobs.call.devices'

export function readDevicePrefs() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null')
    return { audio: saved?.audio !== false, video: saved?.video !== false }
  } catch {
    return { audio: true, video: true }
  }
}

export function writeDevicePrefs(next) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ audio: Boolean(next.audio), video: Boolean(next.video) }))
  } catch {
    // Not remembered; the call still works.
  }
}
