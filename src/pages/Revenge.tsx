import { useEffect, useRef, type CSSProperties } from 'react'
import type { Settings } from '../preferences'

type Particle = {
  x: number; y: number; vx: number; vy: number; size: number;
  life: number; maxLife: number; kind: 'spark' | 'ember' | 'smoke'; phase: number
}

const quote = 'Однажды я попал в ЛП и решил отомстить Габену, создав этот сайт'

/** A pausable, low-DPR canvas scene: CSS handles typography and flame silhouettes. */
export function RevengeComposition({ reduced: calm, effects }: {
  reduced: boolean
  effects: Settings['effects']
}) {
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const root = section.current
    const surface = canvas.current
    const context = surface?.getContext('2d', { alpha: true })
    if (!root || !surface || !context) return
    const element = root
    const canvasElement = surface
    const ctx = context
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const low = effects === 'low' && !calm
    let reduced = calm || effects === 'off' || motion.matches
    let visible = false
    let width = 1
    let height = 1
    let frame = 0
    let previous = 0
    let particles: Particle[] = []

    const smoke = document.createElement('canvas')
    smoke.width = 64
    smoke.height = 64
    const smokeContext = smoke.getContext('2d')!
    const haze = smokeContext.createRadialGradient(32, 32, 2, 32, 32, 32)
    haze.addColorStop(0, 'rgba(113, 55, 48, .32)')
    haze.addColorStop(.45, 'rgba(70, 43, 42, .14)')
    haze.addColorStop(1, 'rgba(20, 15, 18, 0)')
    smokeContext.fillStyle = haze
    smokeContext.fillRect(0, 0, 64, 64)

    function reset(particle: Particle, initial = false) {
      particle.x = Math.random() * width
      particle.y = initial ? Math.random() * height : height + Math.random() * 45
      particle.vx = (Math.random() - .5) * (particle.kind === 'spark' ? 24 : 10)
      particle.vy = particle.kind === 'spark' ? -55 - Math.random() * 85
        : particle.kind === 'ember' ? -14 - Math.random() * 34 : -7 - Math.random() * 15
      particle.size = particle.kind === 'spark' ? .7 + Math.random() * 1.5
        : particle.kind === 'ember' ? 1.2 + Math.random() * 2.2 : 45 + Math.random() * 75
      particle.maxLife = particle.kind === 'smoke' ? 8 + Math.random() * 7 : 3 + Math.random() * 6
      particle.life = initial ? Math.random() * particle.maxLife : particle.maxLife
      particle.phase = Math.random() * Math.PI * 2
    }

    function seed() {
      const count = Math.round(low
        ? Math.min(28, Math.max(12, width / 28))
        : Math.min(52, Math.max(20, width / 22)))
      particles = Array.from({ length: count }, (_, index) => {
        const particle: Particle = {
          x: 0, y: 0, vx: 0, vy: 0, size: 1, life: 1, maxLife: 1,
          kind: index % 7 === 0 ? 'smoke' : index % 3 === 0 ? 'spark' : 'ember', phase: 0,
        }
        reset(particle, true)
        return particle
      })
    }

    function draw(dt: number) {
      ctx.clearRect(0, 0, width, height)
      for (const particle of particles) {
        particle.life -= dt
        if (particle.life <= 0 || particle.y < -100) reset(particle)
        const drift = Math.sin(particle.phase + particle.life * 1.7) * (particle.kind === 'smoke' ? 5 : 11)
        particle.x += (particle.vx + drift) * dt
        particle.y += particle.vy * dt
        const envelope = Math.max(0, Math.sin(Math.PI * particle.life / particle.maxLife))
        if (particle.kind === 'smoke') {
          ctx.globalAlpha = envelope * .32
          ctx.drawImage(smoke, particle.x - particle.size / 2, particle.y - particle.size / 2,
            particle.size, particle.size)
        } else if (particle.kind === 'spark') {
          ctx.globalAlpha = envelope * .95
          ctx.strokeStyle = '#f07b4f'
          ctx.lineWidth = particle.size
          ctx.beginPath()
          ctx.moveTo(particle.x, particle.y)
          ctx.lineTo(particle.x - particle.vx * .09, particle.y - particle.vy * .09)
          ctx.stroke()
        } else {
          ctx.globalAlpha = envelope * (.45 + .3 * Math.sin(particle.phase + particle.life * 5) ** 2)
          ctx.fillStyle = '#b83b27'
          ctx.beginPath()
          ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }

    function resize() {
      const bounds = element.getBoundingClientRect()
      width = Math.max(1, bounds.width)
      height = Math.max(1, bounds.height)
      const ratio = Math.min(window.devicePixelRatio || 1, low ? 1.25 : 1.5)
      canvasElement.width = Math.round(width * ratio)
      canvasElement.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      seed()
      if (reduced) draw(0)
    }

    function sync() {
      const shouldRun = visible && !document.hidden && !reduced
      element.classList.toggle('is-active', shouldRun)
      if (shouldRun && !frame) {
        previous = performance.now()
        frame = requestAnimationFrame(animate)
      } else if (!shouldRun && frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      if (reduced) draw(0)
    }

    function animate(time: number) {
      frame = 0
      if (!visible || document.hidden || reduced) return
      // Slow particles do not need a full-rate canvas, especially in low-effects mode.
      // Keep the remainder instead of resetting the clock: on a 60 Hz display a
      // plain 33.33 ms threshold can otherwise collapse 30 fps to 20 fps.
      const elapsed = time - previous
      const fps = low ? (width < 600 ? 18 : 24) : (width < 600 ? 24 : 30)
      const interval = 1000 / fps
      if (elapsed < interval) {
        frame = requestAnimationFrame(animate)
        return
      }
      const dt = Math.min(.05, Math.max(0, elapsed / 1000))
      previous = time - (elapsed % interval)
      draw(dt)
      frame = requestAnimationFrame(animate)
    }

    const intersection = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) element.classList.add('is-seen')
      visible = entry.isIntersecting
      sync()
    }, { rootMargin: '120px' })
    const resizeObserver = new ResizeObserver(resize)
    const visibility = () => sync()
    const preference = () => { reduced = calm || effects === 'off' || motion.matches; sync() }
    intersection.observe(element)
    resizeObserver.observe(element)
    document.addEventListener('visibilitychange', visibility)
    motion.addEventListener('change', preference)
    resize()
    sync()
    return () => {
      intersection.disconnect()
      resizeObserver.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      motion.removeEventListener('change', preference)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [calm, effects])

  return <section className="revenge" ref={section} aria-labelledby="revenge-title">
    <canvas className="revenge-canvas" ref={canvas} aria-hidden="true" />
    <div className="revenge-smile" aria-hidden="true">
      <svg viewBox="0 0 800 420" preserveAspectRatio="xMidYMid meet">
        <path className="smile-aura" d="M72 48Q400 362 728 48Q690 392 400 404Q110 392 72 48Z" />
        <path className="smile-mouth" d="M92 68Q400 338 708 68Q662 356 400 374Q138 356 92 68Z" />
        <path className="smile-teeth" d="M126 102l42 17-27 59Z M184 142l43 14-28 63Z M246 178l43 11-27 65Z M312 202l44 8-25 67Z M382 214h44l-23 69Z M452 208l44-8-20 67Z M522 184l43-11-17 65Z M590 158l43-14-16 63Z M654 121l42-17-15 59Z" />
        <path className="smile-lower-teeth" d="M205 302l30-42 24 34Z M302 340l28-51 27 45Z M400 356l25-54 25 54Z M498 340l27-45 28 51Z M595 302l24-34 30 42Z" />
        <path className="smile-cut" d="M92 68Q400 338 708 68" />
      </svg>
    </div>
    <div className="revenge-flames" aria-hidden="true">
      {Array.from({ length: 16 }, (_, index) => <i key={index} style={{
        '--x': `${3 + index * 6.25}%`,
        '--delay': `${-index * .37}s`,
        '--duration': `${2.1 + index % 4 * .43}s`,
      } as CSSProperties} />)}
    </div>
    <div className="revenge-copy">
      <span className="revenge-kicker" id="revenge-title">История одного проигрыша</span>
      <blockquote>
        <p className="sr-only">{quote}</p>
        <div className="revenge-quote" aria-hidden="true">
          <span>Однажды я попал в ЛП</span>
          <span>и решил отомстить Габену,</span>
          <span className="revenge-last">создав этот сайт</span>
        </div>
      </blockquote>
      <p className="revenge-caption" aria-hidden="true">МЕСТЬ <i /> ХАОС <i /> БЕЗУМИЕ</p>
    </div>
  </section>
}
