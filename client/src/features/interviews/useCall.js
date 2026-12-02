import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken } from '@/app/token.js'

/*
 * One-to-one WebRTC call of an interview (§3.23, P11d-Q2, Q5, Q18): the camera and microphone, the signaling socket
 * (the server relays offer/answer/ICE between the two parties), the recruiter as the offerer, the connection timeout
 * that shows the phone fallback, and the audio recording made in the recruiter's browser: both voices mixed, uploaded
 * in 5-second chunks, only after the server says it runs (both agreed).
 */
const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
const CHUNK_MS = 5000

function signalUrl(ticket) {
  const base = new URL(import.meta.env.VITE_API_URL || window.location.origin)
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  base.pathname = '/api/v1/interviews/signal'
  base.search = `?ticket=${encodeURIComponent(ticket)}`
  return base.toString()
}

const CAMERA = { width: 1280, height: 720 }

/** Camera and microphone; audio only when there is no camera (busy in another app or browser, or none). */
async function localMedia() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true, video: CAMERA })
  } catch {
    // Without a microphone either, the person still joins to see and hear the other side.
    return navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => new MediaStream())
  }
}

/*
 * 2026-12-02: without a camera the call still sends a black video track, so a camera turned on later replaces it on
 * the same sender (no renegotiation) and the other side starts seeing it.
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
 * Same for the microphone: without one, a silent audio track keeps the call's audio channel. The recruiter's offer
 * builds the channels from its own tracks, so a recruiter without a microphone would otherwise hear nobody either.
 */
function silentAudioTrack() {
  const context = new AudioContext()
  const track = context.createMediaStreamDestination().stream.getAudioTracks()[0]
  track.silent = true
  track.addEventListener('ended', () => context.close())
  return track
}

/**
 * Whether sound is coming through `stream` right now (the tile's speaking ring, like Meet). For the other person it
 * is measured on what actually arrives, so a ring that never lights means their voice is not reaching this browser.
 */
export function useSpeaking(stream) {
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    const [track] = stream?.getAudioTracks() ?? []
    if (!track || track.silent) return undefined
    const context = new AudioContext()
    context.resume().catch(() => {})
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(new MediaStream([track])).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    let last = false
    const id = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128))
      const now = track.enabled && track.readyState === 'live' && peak > 6
      if (now !== last) setSpeaking((last = now))
    }, 150)
    return () => {
      window.clearInterval(id)
      setSpeaking(false)
      context.close().catch(() => {})
    }
  }, [stream])
  return speaking
}

export function useCall({ session, onState }) {
  const [local, setLocal] = useState(null)
  const [remote, setRemote] = useState(null)
  const [status, setStatus] = useState('waiting')
  const [mediaError, setMediaError] = useState(false)
  const [cameraError, setCameraError] = useState(0)
  // What each side sends: `media` mine, `remoteMedia` the other's (told over the signaling socket, so their tile can
  // show their photo when their camera is off and a muted mark).
  const [media, setMedia] = useState({ audio: true, video: false })
  const [remoteMedia, setRemoteMedia] = useState({ audio: true, video: true })
  const mediaRef = useRef(media)
  const pc = useRef(null)
  const ws = useRef(null)
  const timer = useRef(null)
  const retry = useRef(null)
  const stream = useRef(null)
  const recorder = useRef(null)
  const onStateRef = useRef(onState)
  useEffect(() => {
    onStateRef.current = onState
  }, [onState])

  const send = (message) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(message))
  const shareMedia = useCallback((next) => {
    mediaRef.current = next
    setMedia(next)
    send({ type: 'signal', data: { media: next } })
  }, [])

  /** Stops the recording; its onstop closes the AudioContext and the last chunk still goes up. */
  const stopRecorder = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
    recorder.current = null
  }, [])

  // 2026-11-24: leaving the page any other way (a link, Back, signing out) used to leave the recorder and its
  // AudioContext running. Declared before the call's own cleanup, so it stops while the tracks are still live.
  useEffect(() => stopRecorder, [stopRecorder])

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

    async function onSignal({ sdp, candidate, media: theirs }) {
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

    localMedia()
      .then((media) => {
        if (closed) return media.getTracks().forEach((track) => track.stop())
        const camera = media.getVideoTracks().length > 0
        if (!camera) {
          media.addTrack(blankVideoTrack())
          setCameraError(1)
        }
        const microphone = media.getAudioTracks().length > 0
        if (!microphone) {
          media.addTrack(silentAudioTrack())
          setMediaError(true)
        }
        mediaRef.current = { audio: microphone, video: camera }
        setMedia(mediaRef.current)
        stream.current = media
        setLocal(media)
        // Signals are applied one at a time, so a candidate never arrives before its offer is set.
        let chain = Promise.resolve()
        const then = (work) => {
          chain = chain.then(work).catch(() => {})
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
              setStatus('waiting')
            }
            if (message.type === 'state') onStateRef.current(message)
          }
          // 2026-12-02: a dropped signaling socket (network blip, API restart, sleep) left this side "waiting" for
          // good. It reconnects with a fresh ticket; 4000 is this person opening the call in another tab.
          socket.onclose = (event) => {
            if (closed || event.code === 4000 || ws.current !== socket) return
            attempts += 1
            retry.current = window.setTimeout(reconnect, Math.min(1000 * 2 ** attempts, 10_000))
          }
        }
        let attempts = 0
        const reconnect = () =>
          fetch(`${API}/interviews/${session.interview.id}/join`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } })
            .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
            .then((next) => !closed && openSocket(next.ticket))
            .catch((code) => {
              // 409: the join window closed; anything else is tried again.
              if (closed || code === 409) return
              attempts += 1
              retry.current = window.setTimeout(reconnect, Math.min(1000 * 2 ** attempts, 10_000))
            })
        openSocket(session.ticket)
      })
      .catch(() => setMediaError(true))

    return () => {
      closed = true
      window.clearTimeout(retry.current)
      window.clearTimeout(timer.current)
      ws.current?.close()
      pc.current?.close()
      stream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [session, newPeer])

  /** The recruiter's browser records both voices (audio only, P11d-Q5) and uploads each chunk in order. */
  const startRecorder = useCallback(() => {
    if (recorder.current || !stream.current || !remote) return
    const context = new AudioContext()
    // Chrome may create it suspended; both voices must reach the recording.
    context.resume().catch(() => {})
    const destination = context.createMediaStreamDestination()
    for (const source of [stream.current, remote]) {
      if (source.getAudioTracks().length) context.createMediaStreamSource(new MediaStream(source.getAudioTracks())).connect(destination)
    }
    const media = new MediaRecorder(destination.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24_000 })
    let seq = 0
    let queue = Promise.resolve()
    media.ondataavailable = ({ data }) => {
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
    media.onstop = () => context.close()
    media.start(CHUNK_MS)
    recorder.current = media
  }, [remote, session])

  /** Turns the camera on: a real camera replaces the blank track in the stream and on the call's video sender. */
  const startCamera = useCallback(async () => {
    let track
    try {
      ;[track] = (await navigator.mediaDevices.getUserMedia({ video: CAMERA })).getVideoTracks()
    } catch {
      setCameraError((tries) => tries + 1)
      return
    }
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

  const toggle = useCallback(
    (kind) => {
      if (!stream.current) return
      const [track] = kind === 'audio' ? stream.current.getAudioTracks() : stream.current.getVideoTracks()
      if (kind === 'video' && (!track || track.blank)) return startCamera()
      if (!track || track.silent) return
      track.enabled = !track.enabled
      shareMedia({ ...mediaRef.current, [kind]: track.enabled })
    },
    [shareMedia, startCamera],
  )

  return { local, remote, status, media, remoteMedia, mediaError, cameraError, startRecorder, stopRecorder, toggle }
}
