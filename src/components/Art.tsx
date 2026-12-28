import { useEffect, useState } from 'react'
import { asset, type Hero } from '../model'
import { Icon } from './Icon'

export function Art({ src, alt = '', eager = false, className = '' }: {
  src: string; alt?: string; eager?: boolean; className?: string
}) {
  const [failedSrc, setFailedSrc] = useState('')
  if (failedSrc === src) return <span className={`art-fallback ${className}`} aria-label={alt || undefined}>
    <Icon name="universal" />
  </span>
  return <img className={className} src={asset(src)} alt={alt} loading={eager ? 'eager' : 'lazy'}
    decoding="async" draggable={false} onError={() => setFailedSrc(src)} />
}

function HeroMotion({ src }: { src: string }) {
  const [playing, setPlaying] = useState(false)
  return <video src={src} muted autoPlay loop playsInline aria-hidden="true" className={playing ? 'is-playing' : ''}
    onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)} />
}

export function HeroArt({ hero, animated }: { hero: Hero; animated: boolean }) {
  const [active, setActive] = useState(!document.hidden)
  useEffect(() => {
    const update = () => setActive(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return <div className="hero-art">
    <div className="hero-still"><Art src={hero.portrait ?? hero.image} alt={hero.name} eager /></div>
    {animated && active && <HeroMotion src={hero.large} />}
  </div>
}

// Hold the last decoded frame until the replacement is ready. Only two
// images can be mounted even when the pointer crosses the whole roster.
export function BlendedArt({ src, alt = '' }: { src: string; alt?: string }) {
  const [images, setImages] = useState({ current: src, previous: '' })
  useEffect(() => {
    if (images.current === src) return
    let cancelled = false
    const next = new Image()
    next.src = asset(src)
    const display = () => {
      if (!cancelled) setImages({ current: src, previous: images.current })
    }
    void next.decode().then(display, display)
    return () => { cancelled = true }
  }, [src, images.current])

  return <span className="art-blend">
    <Art src={images.current} alt={alt} eager />
    {images.previous && <Art key={images.previous} src={images.previous} className="art-out" eager />}
  </span>
}
