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

export function HeroArt({ hero, animated }: { hero: Hero; animated: boolean }) {
  const [active, setActive] = useState(!document.hidden)
  const [available, setAvailable] = useState('')
  useEffect(() => {
    const update = () => setActive(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return <div className="hero-art">
    <Art src={hero.portrait ?? hero.image} alt={hero.name} eager />
    {animated && active && <video src={hero.large} muted autoPlay loop playsInline aria-hidden="true"
      className={available === hero.large ? 'is-visible' : ''} onCanPlay={() => setAvailable(hero.large)}
      onError={() => setAvailable('')} />}
  </div>
}
