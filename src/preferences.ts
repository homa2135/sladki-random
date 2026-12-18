import { useEffect, useState } from 'react'

export type Settings = { sound: boolean; volume: number; effects: 'off' | 'low' | 'full'; speed: 'normal' | 'fast'; calm: boolean }
export const defaultSettings: Settings = { sound: false, volume: 35, effects: 'full', speed: 'normal', calm: false }

export function normalizeSettings(value: unknown): Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...defaultSettings }
  const candidate = value as Partial<Settings>
  return {
    sound: typeof candidate.sound === 'boolean' ? candidate.sound : defaultSettings.sound,
    volume: typeof candidate.volume === 'number' && Number.isFinite(candidate.volume)
      ? Math.min(100, Math.max(0, candidate.volume)) : defaultSettings.volume,
    effects: candidate.effects === 'off' || candidate.effects === 'low' || candidate.effects === 'full'
      ? candidate.effects : defaultSettings.effects,
    speed: candidate.speed === 'fast' || candidate.speed === 'normal' ? candidate.speed : defaultSettings.speed,
    calm: typeof candidate.calm === 'boolean' ? candidate.calm : defaultSettings.calm,
  }
}

export function useStored<T>(key: string, initial: T, normalize: (value: unknown) => T = value => value as T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const cached = localStorage.getItem(key)
      return cached ? normalize(JSON.parse(cached)) : initial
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

type Cue = 'hover' | 'tick' | 'start' | 'lock' | 'finish'
let audio: AudioContext | undefined
let lastClick = 0

export function sound(settings: Settings, cue: Cue) {
  if (!settings.sound || !settings.volume || typeof AudioContext === 'undefined') return
  const quiet = cue === 'hover' || cue === 'tick'
  if (quiet && performance.now() - lastClick < 48) return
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
      lock: [255, 54, .23], finish: [310, 80, .38],
    }[cue]
    oscillator.type = quiet ? 'triangle' : 'sine'
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.exponentialRampToValueAtTime(end, start + length)
    envelope.gain.setValueAtTime(Math.max(.001, settings.volume / 100 * (quiet ? .07 : .27)), start)
    envelope.gain.exponentialRampToValueAtTime(.001, start + length)
    oscillator.connect(envelope).connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + length)
  } catch {
    // Sound is optional if Web Audio is unavailable.
  }
}
