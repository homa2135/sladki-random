import { useEffect, useState } from 'react'

export type Settings = { video: boolean; protect: boolean; sound: boolean; volume: number; effects: 'off' | 'low' | 'full'; speed: 'normal' | 'fast'; calm: boolean }
export const defaultSettings: Settings = { video: false, protect: true, sound: false, volume: 35, effects: 'full', speed: 'normal', calm: false }

export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const cached = localStorage.getItem(key)
      const value = cached ? JSON.parse(cached) : initial
      if (key !== 'sweet-settings') return value as T
      const valid = { ...defaultSettings }
      for (const k of ['sound','calm','protect','video'] as const) if (typeof value?.[k] === 'boolean') valid[k] = value[k]
      if (['off','low','full'].includes(value?.effects)) valid.effects = value.effects
      if (value?.speed === 'fast') valid.speed = 'fast'
      if (Number.isFinite(value?.volume)) valid.volume = Math.min(100, Math.max(0,value.volume))
      return valid as T
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // The application can still run when browser storage is unavailable.
    }
  }, [key, value])
  return [value, setValue] as const
}

export function useSystemReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduced
}

type Cue = 'hover' | 'tick' | 'start' | 'lock' | 'finish' | 'revenge'
let audio: AudioContext | undefined
let lastClick = 0
const voices = new Set<OscillatorNode>()
export function silence() {
  voices.forEach(node => node.stop())
  voices.clear()
}

export function sound(settings: Settings, cue: Cue) {
  if (document.hidden || !settings.sound || !settings.volume || typeof AudioContext === 'undefined') return
  const quiet = cue === 'hover' || cue === 'tick'
  if (performance.now() - lastClick < (quiet ? 48 : 25)) return
  lastClick = performance.now()

  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined)
    if (audio.state !== 'running') return
    const start = audio.currentTime
    const oscillator = audio.createOscillator()
    const envelope = audio.createGain()
    const [frequency, end, length] = {
      hover: [350, 190, .035], tick: [230, 120, .043], start: [135, 47, .24],
      lock: [255, 54, .23], finish: [310, 80, .38], revenge: [105, 34, 1.15],
    }[cue]
    oscillator.type = quiet ? 'triangle' : 'sine'
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.exponentialRampToValueAtTime(end, start + length)
    envelope.gain.setValueAtTime(Math.max(.001, settings.volume / 100 * (quiet ? .07 : .27)), start)
    envelope.gain.exponentialRampToValueAtTime(.001, start + length)
    oscillator.connect(envelope).connect(audio.destination)
    voices.add(oscillator)
    oscillator.onended = () => voices.delete(oscillator)
    oscillator.start(start)
    oscillator.stop(start + length)
  } catch {
    // Sound is optional if Web Audio is unavailable.
  }
}
