import { useEffect, useRef } from 'react'
import { asset, gold, totalCost, type Result } from '../model'
import { defaultSettings, type Settings } from '../preferences'
import { Icon } from './Icon'
import { Art } from './Art'

export function Header({ mode, settings, onSound, onSettings, onHistory, onReset }: {
  mode: string; settings: Settings; onSound: () => void; onSettings: () => void; onHistory: () => void; onReset?: () => void
}) {
  return <header className="top-bar">
    <div className="header-inner">
      <div className="brand">
        <span className="brand-mark"><img src={asset('assets/dota.svg')} alt="Dota 2" /></span>
        <strong>Сладкий рандом</strong>
      </div>
      <nav className="mode-nav" aria-label="Режим">{[['solo','Одиночный рандом'],['party','Пати'],['challenges','Испытания'],['about','О нас']].map(([key,title])=><a key={key} href={'#'+key} aria-current={mode===key?'page':undefined}>{title}</a>)}</nav>
      <div className="top-actions">
        {onReset && <button className="subtle-button top-reset" aria-label="Новый рандом" onClick={onReset}><Icon name="reset" /><span>Новый рандом</span></button>}
        <button className="icon-button" aria-label="История" title="История" onClick={onHistory}><Icon name="history" /></button>
        <button className="icon-button" title={settings.sound ? 'Выключить звук' : 'Включить звук'}
          aria-label="Звук" aria-pressed={settings.sound} onClick={onSound}><Icon name={settings.sound ? 'volume' : 'mute'} /></button>
        <button className="icon-button" title="Настройки" aria-label="Настройки" onClick={onSettings}><Icon name="settings" /></button>
      </div>
    </div>
  </header>
}

const stages = ['Выбор героя', 'Роль и сборка', 'Готовность']

export function Steps({ stage }: { stage: number }) {
  return <ol className="steps" aria-label="Этапы рандома">
    {stages.map((label, index) => <li key={label} aria-current={index === stage ? 'step' : undefined}
      className={index === stage ? 'step-current' : index < stage ? 'step-done' : ''}>
      <small>{label}</small>
    </li>)}
  </ol>
}

export function Footer() {
  return <footer className="footer">
    <span><img src={asset('assets/dota.svg')} alt="" /> Неофициальный фан-проект. Dota 2 и игровые материалы принадлежат Valve.</span>
    <a href="https://github.com/odota/dotaconstants" target="_blank" rel="noreferrer">Данные OpenDota</a>
  </footer>
}

export function Background({ intensity }: { intensity: Settings['effects'] }) {
  const count = intensity === 'off' ? 0 : intensity === 'low' ? 4 : 10
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sync = () => ref.current?.classList.toggle('is-hidden', document.hidden)
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  return <div ref={ref} className={`background ${count ? 'background-live' : ''} ${intensity === 'low' ? 'background-low' : ''}`} aria-hidden="true">
    {Array.from({ length: count }, (_, index) => <i key={index} style={{
      left: `${(index * 37 + 9) % 98}%`, animationDelay: `-${index * 1.77}s`, animationDuration: `${10 + index % 5 * 2}s`,
    }} />)}
  </div>
}

export function Drawer({ type, settings, update, history, openResult, remove, clear, close }: {
  type: 'settings' | 'history'; settings: Settings; update: (settings: Settings) => void; history: Result[];
  remove:(result:Result)=>void; openResult: (result: Result) => void; clear: () => void; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  const toggle = (key: 'sound' | 'calm' | 'protect' | 'video') => update({ ...settings, [key]: !settings[key] })
  return <dialog ref={dialog} className="drawer" aria-labelledby="drawer-title" onCancel={close}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="drawer-content">
      <div className="drawer-head"><h2 id="drawer-title">{type === 'settings' ? 'Настройки' : 'История матчей'}</h2>
        <button className="icon-button" aria-label="Закрыть" onClick={close}><Icon name="close" /></button>
      </div>
      {type === 'settings' ? <div className="settings-fields">
        <label><span>Звуки интерфейса</span><input type="checkbox" checked={settings.sound} onChange={() => toggle('sound')} /></label>
        <label className="range-field"><span>Громкость <output>{settings.volume}%</output></span>
          <input type="range" min="0" max="100" value={settings.volume} onChange={event => update({ ...settings, volume: +event.target.value })} /></label>
        <label><span>Интенсивность фона</span><select value={settings.effects} onChange={event => {
          const value = event.target.value
          update({ ...settings, effects: value === 'off' || value === 'low' ? value : 'full' })
        }}><option value="full">Полная</option><option value="low">Низкая</option><option value="off">Выключен</option></select></label>
        <label><span>Скорость рулеток</span><select value={settings.speed} onChange={event => update({ ...settings, speed: event.target.value === 'fast' ? 'fast' : 'normal' })}>
          <option value="normal">Обычная</option><option value="fast">Быстрая</option></select></label>
        <label><span>Видео героев с CDN Valve</span><input type="checkbox" checked={settings.video} onChange={()=>toggle('video')}/></label>
        <label><span>Отключить анимации</span><input type="checkbox" checked={settings.calm} onChange={() => toggle('calm')} /></label>
        <label><span>Меньше повторов</span><input type="checkbox" checked={settings.protect} onChange={()=>toggle('protect')}/></label>
        <button className="subtle-button" onClick={()=>update(defaultSettings)}>Сбросить настройки</button>
      </div> : <div className="history-list">
        {history.length ? history.map((entry, index) => <article key={`${entry.date}-${index}`} className="history-row"><button className="history-entry" onClick={() => openResult(entry)}>
          <Art src={entry.hero.image} /><div><strong>{entry.hero.name}</strong><small>{entry.role.name} · {gold(totalCost(entry.build))} золота</small>
            <time dateTime={new Date(entry.date).toISOString()}>{new Date(entry.date).toLocaleString('ru-RU')}</time></div><Icon name="chevron" />
        </button>
        <div className="mini-build">{entry.build.map(item=><Art key={item.id} src={item.image} alt={item.name}/>)}
          <button className="icon-button" aria-label="Удалить запись" onClick={()=>remove(entry)}><Icon name="trash"/></button>
        </div></article>) : <p className="empty-history">Здесь появятся последние 30 результатов с героем, ролью и сборкой.</p>}
      </div>}
      {type === "history" && <button className="subtle-button danger" disabled={!history.length} onClick={clear}><Icon name="trash" />Очистить историю</button>}
    </div>
  </dialog>
}
