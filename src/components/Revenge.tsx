import { useLayoutEffect, useRef, useState } from 'react'
import { asset } from '../model'
import { sound, type Settings } from '../preferences'
import { paintScene } from './embers'
import { Icon } from './Icon'
import './revenge.css'

export function RevengeComposition({ reduced, settings }: { reduced:boolean; settings:Settings }) {
  const { effects } = settings
  const audio = useRef(settings)
  audio.current = settings
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [paused,setPaused] = useState(false)
  const [replay,setReplay] = useState(0)
  const [ready,setReady] = useState(false)
  const [failed,setFailed] = useState(false)
  const still = reduced || effects==='off' || failed
  const pause = useRef<(value:boolean)=>void>(()=>{})

  useLayoutEffect(()=>{
    const root = section.current
    const surface = canvas.current
    if(!root || !surface || still || !ready) return
    const low = effects==='low'
    const draw = paintScene(surface,low)
    if(!draw) { setFailed(true); return }
    let visible = false, stopped = false, frame = 0
    let time = 0, last = 0, due = 0
    const pointer = { x:.71, y:.48, targetX:.71, targetY:.48, active:false, strength:0 }
    const follow = (event:PointerEvent)=>{
      const bounds = surface.getBoundingClientRect()
      pointer.targetX = (event.clientX-bounds.left)/bounds.width
      pointer.targetY = (event.clientY-bounds.top)/bounds.height
      pointer.active = pointer.targetX>.45 && pointer.targetY>.12 && pointer.targetY<.85
    }
    const leave = ()=>{ pointer.active = false }
    const lines = root.querySelectorAll<HTMLElement>('.revenge-quote span, .revenge-caption')
    function paint(){
      draw!(time,pointer)
      if(time<5.4) lines.forEach((line,i)=>{
        const t = Math.max(0,Math.min(1,(time-[0,.82,1.95,3.2][i])/1.45))
        const eased = t*t*(3-2*t)
        line.style.opacity = String(eased)
        line.style.transform = 'translateY('+7*(1-eased)+'px)'
      })
    }
    function animate(now:number){
      frame = requestAnimationFrame(animate)
      if(now<due) return
      const interval = 1000/(low?18:30)
      const before = time
      time += Math.max(0,Math.min(.1,(now-last)/1000))
      if(before < .9 && time>=.9) sound(audio.current,'start')
      if(before < 2.6 && time>=2.6) sound(audio.current,'revenge')
      const blend = 1-Math.exp(-4*(time-before))
      pointer.x += (pointer.targetX-pointer.x)*blend
      pointer.y += (pointer.targetY-pointer.y)*blend
      pointer.strength += ((pointer.active ? 1 : 0)-pointer.strength)*blend
      last = now
      due = now+interval-((now-due)%interval)
      paint()
    }
    function sync(){
      const running = visible && !document.hidden && !stopped
      root!.classList.toggle('is-active',running)
      if(running && !frame){
        last = due = performance.now()
        frame = requestAnimationFrame(animate)
      } else if(!running && frame){
        cancelAnimationFrame(frame)
        frame = 0
      }
    }
    pause.current = value=>{ stopped=value; sync() }
    setPaused(false)
    function resize(){
      const ratio = Math.min(devicePixelRatio,low?1:1.5)
      const width = Math.min(low?900:1859,Math.ceil(surface!.clientWidth*ratio))
      surface!.width = width
      surface!.height = Math.round(width*846/1859)
      paint()
    }
    const observer = new IntersectionObserver(([entry])=>{
      visible = entry.isIntersecting
      sync()
    })
    const sizing = new ResizeObserver(resize)
    resize()
    root.addEventListener('pointermove',follow)
    root.addEventListener('pointerleave',leave)
    observer.observe(root)
    sizing.observe(surface)
    document.addEventListener('visibilitychange',sync)
    return ()=>{
      cancelAnimationFrame(frame)
      root.classList.remove('is-active')
      root.removeEventListener('pointermove',follow)
      root.removeEventListener('pointerleave',leave)
      observer.disconnect()
      sizing.disconnect()
      document.removeEventListener('visibilitychange',sync)
      pause.current = ()=>{}
      lines.forEach(line=>line.removeAttribute('style'))
    }
  },[still,ready,effects,replay])

  return <section className={'revenge'+(still?' still':ready?' playing':' loading')} ref={section} aria-labelledby="revenge-title">
    <div className="revenge-smile" aria-hidden="true">
      <img src={asset('assets/revenge.webp')} alt="" onLoad={()=>setReady(true)} onError={()=>setFailed(true)}/>
      {!still && <canvas ref={canvas}/>}
    </div>
    <div className="revenge-copy">
      <h2 id="revenge-title">История одного проигрыша</h2>
      <blockquote className="revenge-quote">
        <span>Однажды я попал в ЛП</span>{' '}
        <span>и решил отомстить Габену,</span>{' '}
        <span>создав этот сайт</span>
      </blockquote>
      <p className="revenge-caption">МЕСТЬ <i/> ХАОС <i/> БЕЗУМИЕ</p>
    </div>
    {!still && ready && <div className="revenge-controls">
      <button title={paused?'Продолжить сцену':'Приостановить сцену'} onClick={()=>{
        pause.current(!paused)
        setPaused(!paused)
      }}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={paused?'M6 4L20 12 6 20Z':'M5 4H10V20H5ZM14 4H19V20H14Z'}/>
      </svg></button>
      <button title="Повторить сцену" onClick={()=>setReplay(value=>value+1)}><Icon name="reset"/></button>
    </div>}
  </section>
}
