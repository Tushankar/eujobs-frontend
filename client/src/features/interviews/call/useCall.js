import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken } from '@/app/token.js'
import { readDevicePrefs, writeDevicePrefs } from './devicePrefs.js'

/*
 * One-to-one WebRTC call of an interview (§3.23, P11d-Q2, Q5, Q18): the camera and microphone, the signaling socket
 * (the server relays offer/answer/ICE between the two parties), the recruiter as the offerer, the connection timeout
 * that shows the phone fallback, and the audio recording made in the recruiter's browser: both voices mixed, uploaded
 * in 5-second chunks, only after the server says it runs (both agreed).
 *
 * 2026-12-02 (owner, "like Meet"): it runs in the app-wide CallProvider, so the call goes on while the person opens
 * other pages. It also tells the other side its mic/camera state and new chat messages over the same socket, measures
 * who is speaking from the connection's own statistics (no Web Audio on the voices: phones reroute or silence a call
 * whose audio a page processes), reconnects a dropped socket and reports a call taken over by another tab.
 */
const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
const CHUNK_MS = 5000
const LEVEL_MS = 300
// RTP audioLevel (0–1) above which a side counts as speaking.
const SPEAKING = 0.02

function signalUrl(ticket) {
  const base = new URL(import.meta.env.VITE_API_URL || window.location.origin)
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  base.pathname = '/api/v1/interviews/signal'
  base.search = `?ticket=${encodeURIComponent(ticket)}`
  return base.toString()
}

const CAMERA = { width: 1280, height: 720 }

/**
 * Microphone, and the camera when the person wants it on (a camera left off is not opened at all: its light stays
 * off). Audio only when the camera fails; nothing when there is neither (the person still joins).
 */
async function localMedia(withCamera) {
  if (withCamera) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: CAMERA })
    } catch {
      // Falls through to audio only; the call says the camera is unavailable.
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => new MediaStream())
}

/*
 * Without a camera the call still sends a black video track, so a camera turned on later replaces it on the same
 * sender (no renegotiation) and the other side starts seeing it.
 */
function blankVideoTrack() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 })
  const context = canvas.getContext('2d')
  context.fillStyle = '#000'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const track = canvas.captureStream(1).getVideoTracks()[0]
  track.blank = true
  return track
}

/*
 * Same for the microphone: a silent audio track keeps the call's audio channel. The recruiter's offer builds the
 * channels from its own tracks, so a recruiter without a microphone would otherwise hear nobody either.
 */
function silentAudioTrack() {
  const context = new AudioContext()
  // A suspended context sends nothing at all; running, it sends steady silence.
  context.resume().catch(() => {})
  const track = context.createMediaStreamDestination().stream.getAudioTracks()[0]
  track.silent = true
  track.addEventListener('ended', () => context.close())
  return track
}

export function useCall({ session, onState, onChat, onReplaced, onEnded }) {
  const [local, setLocal] = useState(null)
  const [remote, setRemote] = useState(null)
  const [status, setStatus] = useState('waiting')
  const [mediaError, setMediaError] = useState(0)
  const [cameraError, setCameraError] = useState(0)
  // What each side sends: `media` mine, `remoteMedia` the other's (shown as their picture and a muted mark).
  const [media, setMedia] = useState({ audio: true, video: false })
  const [remoteMedia, setRemoteMedia] = useState({ audio: true, video: true })
  const [speaking, setSpeaking] = useState({ local: false, remote: false })
  // The other person was in the call and left (their tile says so instead of "waiting to join").
  const [peerLeft, setPeerLeft] = useState(false)
  const mediaRef = useRef(media)
  const pc = useRef(null)
  const ws = useRef(null)
  const timer = useRef(null)
  const retry = useRef(null)
  const stream = useRef(null)
  const recorder = useRef(null)
  const handlers = useRef({ onState, onChat, onReplaced, onEnded })
  useEffect(() => {
    handlers.current = { onState, onChat, onReplaced, onEnded }
  })

  const send = (message) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(message))
  /** Sends `data` to the other side (relayed as a signal; the server does not read it). */
  const signal = useCallback((data) => send({ type: 'signal', data }), [])
  const shareMedia = useCallback(
    (next) => {
      mediaRef.current = next
      setMedia(next)
      signal({ media: next })
      // Only the person's own changes come here: remembered for the next call or reload on this device.
      writeDevicePrefs(next)
    },
    [signal],
  )

  /** Stops the recording; its onstop closes the AudioContext and the last chunk still goes up. */
  // The recording's mixer: both voices into one track; rewired when a voice's stream changes.
  const mix = useRef(null)
  const remoteRef = useRef(null)
  remoteRef.current = remote
  const wire = useCallback(() => {
    const current = mix.current
    if (!current) return
    current.sources.forEach((node) => node.disconnect())
    current.sources = [stream.current, remoteRef.current]
      .map((source) => source?.getAudioTracks().filter((track) => track.readyState === 'live' && !track.silent) ?? [])
      .filter((tracks) => tracks.length)
      .map((tracks) => {
        const node = current.context.createMediaStreamSource(new MediaStream(tracks))
        node.connect(current.destination)
        return node
      })
  }, [])

  const stopRecorder = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
    recorder.current = null
  }, [])

  // A fresh peer connection for each pairing (a reconnect of either side starts over).
  const newPeer = useCallback(() => {
    pc.current?.close()
    const peer = new RTCPeerConnection({ iceServers: session.iceServers })
    stream.current.getTracks().forEach((track) => peer.addTrack(track, stream.current))
    peer.onicecandidate = (event) => event.candidate && send({ type: 'signal', data: { candidate: event.candidate } })
    peer.ontrack = (event) => setRemote(event.streams[0])
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') {
        window.clearTimeout(timer.current)
        setStatus('connected')
        setPeerLeft(false)
        send({ type: 'signal', data: { media: mediaRef.current } })
      }
      if (peer.connectionState === 'failed') setStatus('failed')
    }
    pc.current = peer
    // P11d-Q2: no connection in time → the phone fallback shows (the call keeps trying).
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => peer.connectionState !== 'connected' && setStatus('failed'), session.connectTimeoutMs)
    setStatus('connecting')
    return peer
  }, [session])

  useEffect(() => {
    if (!session) return undefined
    let closed = false
    const recruiter = session.side === 'recruiter'

    async function offer() {
      const peer = newPeer()
      await peer.setLocalDescription(await peer.createOffer())
      send({ type: 'signal', data: { sdp: peer.localDescription } })
    }

    async function onSignal({ sdp, candidate, media: theirs, chat }) {
      if (chat) handlers.current.onChat?.()
      if (theirs) setRemoteMedia({ audio: theirs.audio !== false, video: theirs.video !== false })
      else if (sdp?.type === 'offer') {
        const peer = newPeer()
        await peer.setRemoteDescription(sdp)
        await peer.setLocalDescription(await peer.createAnswer())
        send({ type: 'signal', data: { sdp: peer.localDescription } })
      } else if (sdp?.type === 'answer') {
        await pc.current?.setRemoteDescription(sdp)
      } else if (candidate) {
        await pc.current?.addIceCandidate(candidate).catch(() => {})
      }
    }

    // The person's last choice on this device (the lobby's or the call's buttons): off stays off after a reload.
    const wanted = readDevicePrefs()
    localMedia(wanted.video)
      .then((media) => {
        if (closed) return media.getTracks().forEach((track) => track.stop())
        const camera = media.getVideoTracks().length > 0
        if (!camera) {
          media.addTrack(blankVideoTrack())
          if (wanted.video) setCameraError(1)
        }
        const microphone = media.getAudioTracks().length > 0
        if (!microphone) {
          media.addTrack(silentAudioTrack())
          setMediaError(1)
        } else if (!wanted.audio) {
          media.getAudioTracks()[0].enabled = false
        }
        mediaRef.current = { audio: microphone && wanted.audio, video: camera }
        setMedia(mediaRef.current)
        stream.current = media
        setLocal(media)
        // Signals are applied one at a time, so a candidate never arrives before its offer is set.
        let chain = Promise.resolve()
        const then = (work) => {
          chain = chain.then(work).catch(() => {})
        }
        let attempts = 0
        const later = () => {
          attempts += 1
          retry.current = window.setTimeout(reconnect, Math.min(1000 * 2 ** attempts, 10_000))
        }
        const openSocket = (ticket) => {
          const socket = new WebSocket(signalUrl(ticket))
          ws.current = socket
          socket.onopen = () => {
            attempts = 0
          }
          socket.onmessage = ({ data }) => {
            const message = JSON.parse(data)
            if ((message.type === 'ready' && message.peer && recruiter) || (message.type === 'peer-joined' && recruiter)) then(offer)
            if (message.type === 'signal') then(() => onSignal(message.data))
            if (message.type === 'peer-left') {
              pc.current?.close()
              window.clearTimeout(timer.current)
              setRemote(null)
              setRemoteMedia({ audio: true, video: true })
              setPeerLeft(true)
              setStatus('waiting')
            }
            if (message.type === 'state') handlers.current.onState?.(message)
            // 2026-12-02: the interviewer ended the call for both.
            if (message.type === 'ended') handlers.current.onEnded?.()
          }
          // A dropped socket (network blip, API restart, sleep) reconnects with a fresh ticket. 4000: this person
          // opened the call in another tab or device, which now has it.
          socket.onclose = (event) => {
            if (closed || ws.current !== socket) return
            if (event.code === 4000) return handlers.current.onReplaced?.()
            later()
          }
        }
        const reconnect = () =>
          fetch(`${API}/interviews/${session.interview.id}/join`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } })
            .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
            .then((next) => !closed && openSocket(next.ticket))
            .catch((code) => {
              // 409: the join window closed; anything else is tried again.
              if (!closed && code !== 409) later()
            })
        openSocket(session.ticket)
      })
      .catch(() => setMediaError(1))

    return () => {
      closed = true
      stopRecorder()
      window.clearTimeout(retry.current)
      window.clearTimeout(timer.current)
      ws.current?.close()
      ws.current = null
      pc.current?.close()
      pc.current = null
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null
      setLocal(null)
      setRemote(null)
      setStatus('waiting')
      setPeerLeft(false)
      setCameraError(0)
      setMediaError(0)
      setRemoteMedia({ audio: true, video: true })
    }
  }, [session, newPeer, stopRecorder])

  // Who is speaking: the audio level of what this side sends and of what actually arrives from the other side.
  useEffect(() => {
    if (status !== 'connected') return undefined
    let last = { local: false, remote: false }
    const id = window.setInterval(async () => {
      let mine = 0
      let theirs = 0
      try {
        ;(await pc.current?.getStats())?.forEach((stat) => {
          if (stat.kind !== 'audio' || typeof stat.audioLevel !== 'number') return
          if (stat.type === 'inbound-rtp') theirs = Math.max(theirs, stat.audioLevel)
          if (stat.type === 'media-source') mine = Math.max(mine, stat.audioLevel)
        })
      } catch {
        return
      }
      const next = { local: mediaRef.current.audio && mine > SPEAKING, remote: theirs > SPEAKING }
      if (next.local !== last.local || next.remote !== last.remote) setSpeaking((last = next))
    }, LEVEL_MS)
    return () => {
      window.clearInterval(id)
      setSpeaking({ local: false, remote: false })
    }
  }, [status])

  /** The recruiter's browser records both voices (audio only, P11d-Q5) and uploads each chunk in order. */
  const startRecorder = useCallback(() => {
    if (recorder.current || !stream.current || !remote) return
    const context = new AudioContext()
    // Chrome may create it suspended; both voices must reach the recording.
    context.resume().catch(() => {})
    const destination = context.createMediaStreamDestination()
    mix.current = { context, destination, sources: [] }
    wire()
    const recording = new MediaRecorder(destination.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24_000 })
    let seq = 0
    let queue = Promise.resolve()
    recording.ondataavailable = ({ data }) => {
      if (!data.size) return
      const current = seq
      seq += 1
      queue = queue.then(() =>
        fetch(`${API}/interviews/${session.interview.id}/recording/chunks?seq=${current}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/octet-stream' },
          body: data,
        }).catch(() => {}),
      )
    }
    recording.onstop = () => {
      mix.current = null
      context.close()
    }
    recording.start(CHUNK_MS)
    recorder.current = recording
  }, [remote, session, wire])

  // The other side reconnected (a new stream) or a microphone was turned on: the running recording takes the new voice
  // without breaking its file (2026-12-02: after a reconnect it kept recording the dead connection).
  useEffect(() => {
    wire()
  }, [local, remote, wire])

  /** Turns the camera on: a real camera replaces the blank track in the stream and on the call's video sender. */
  const startCamera = useCallback(async () => {
    let track
    try {
      ;[track] = (await navigator.mediaDevices.getUserMedia({ video: CAMERA })).getVideoTracks()
    } catch {
      setCameraError((tries) => tries + 1)
      return
    }
    if (!stream.current) return track.stop()
    const blank = stream.current.getVideoTracks()[0]
    if (blank) stream.current.removeTrack(blank)
    stream.current.addTrack(track)
    await pc.current
      ?.getSenders()
      .find((sender) => sender.track === blank || sender.track?.kind === 'video')
      ?.replaceTrack(track)
      .catch(() => {})
    blank?.stop()
    setCameraError(0)
    setLocal(new MediaStream(stream.current.getTracks()))
    shareMedia({ ...mediaRef.current, video: true })
  }, [shareMedia])

  /*
   * Unmute without a working microphone (blocked, busy, unplugged when the call started): asks for it again; a real
   * microphone replaces the silent track on the same sender, so the other side starts hearing this person.
   */
  const startMic = useCallback(async () => {
    let track
    try {
      ;[track] = (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()
    } catch {
      setMediaError((tries) => tries + 1)
      return
    }
    if (!stream.current) return track.stop()
    const silent = stream.current.getAudioTracks()[0]
    if (silent) stream.current.removeTrack(silent)
    stream.current.addTrack(track)
    await pc.current
      ?.getSenders()
      .find((sender) => sender.track === silent || sender.track?.kind === 'audio')
      ?.replaceTrack(track)
      .catch(() => {})
    silent?.stop()
    setMediaError(0)
    setLocal(new MediaStream(stream.current.getTracks()))
    shareMedia({ ...mediaRef.current, audio: true })
  }, [shareMedia])

  /** Turns the camera off like Meet: the camera is released (its light goes off) and the call sends black again. */
  const stopCamera = useCallback(
    async (track) => {
      const blank = blankVideoTrack()
      stream.current.removeTrack(track)
      stream.current.addTrack(blank)
      await pc.current
        ?.getSenders()
        .find((sender) => sender.track === track || sender.track?.kind === 'video')
        ?.replaceTrack(blank)
        .catch(() => {})
      track.stop()
      setLocal(new MediaStream(stream.current.getTracks()))
      shareMedia({ ...mediaRef.current, video: false })
    },
    [shareMedia],
  )

  const toggle = useCallback(
    (kind) => {
      if (!stream.current) return
      const [track] = kind === 'audio' ? stream.current.getAudioTracks() : stream.current.getVideoTracks()
      if (kind === 'video') return !track || track.blank ? startCamera() : stopCamera(track)
      if (!track || track.silent) return startMic()
      track.enabled = !track.enabled
      shareMedia({ ...mediaRef.current, audio: track.enabled })
    },
    [shareMedia, startCamera, stopCamera, startMic],
  )

  return { local, remote, status, media, remoteMedia, speaking, peerLeft, mediaError, cameraError, startRecorder, stopRecorder, toggle, signal }
}
