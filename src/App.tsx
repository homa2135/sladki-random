import { lazy, Suspense, useCallback, useMemo, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Background, Drawer, Footer, Header, Steps } from './components/Chrome'
import { Icon } from './components/Icon'
import { Roster } from './components/Roster'
import { Preparation } from './components/Preparation'
import { copyBuild, downloadBuild, makeBuildImage } from './export'
import { heroes, packResult, resultText, unpackResult, type Hero, type HistoryEntry, type Result } from './model'
import { defaultSettings, silence, sound, useStored, useSystemReducedMotion } from './preferences'
import { useSession } from './session'

const About = lazy(() => import('./components/About').then(module => ({ default: module.About })))
const Party = lazy(() => import('./party/Party').then(module => ({ default: module.Party })))
function currentMode() {
  const mode = location.hash.slice(1).split(/[/?]/)[0]
  return mode === 'about' || mode === 'party' || mode === 'challenges' ? mode : 'solo'
}
const initialPreview = heroes.find(hero => hero.key === 'axe') ?? heroes[0]

export default function App() {
  const [mode,setMode] = useState(currentMode)
  const visitedParty = useRef(mode === 'party' || mode === 'challenges')
  if(mode === 'party' || mode === 'challenges') visitedParty.current = true
  useEffect(() => {
    const change = () => setMode(currentMode())
    window.addEventListener('hashchange',change)
    return () => window.removeEventListener('hashchange',change)
  },[])
  const [settings, setSettings] = useStored('sweet-settings', defaultSettings)
  const [saved, setSaved] = useStored<HistoryEntry[]>('sweet-history', [])
  const systemReduced = useSystemReducedMotion()
  const reduced = settings.calm || systemReduced
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState(initialPreview)
  const session = useSession(settings, reduced, setNotice, setPreview)
  const { hero, role, build, spinning, roleRoll, itemRoll, revision } = session
  useEffect(() => { if (!settings.sound || !settings.volume) silence() }, [settings.sound,settings.volume])
  useEffect(() => {
    if (mode !== 'solo') session.skip()
    window.scrollTo(0,0)
  }, [mode])
  const final = !!hero && !!role && !!build && !roleRoll && !itemRoll
  const [query, setQuery] = useState('')
  const [drawer, setDrawer] = useState<'settings' | 'history' | null>(null)
  const [saving, setSaving] = useState(false)
  const lastRecorded = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const inspect = useCallback((candidate: Hero) => {
    setPreview(candidate)
    sound(settingsRef.current, 'hover')
  }, [])
  const history = useMemo(() => (Array.isArray(saved) ? saved : []).flatMap(entry => {
    const result = unpackResult(entry)
    return result ? [result] : []
  }).slice(0,30),[saved])

  useEffect(() => {
    if (!hero || !role || !build || roleRoll || itemRoll || lastRecorded.current === revision) return
    lastRecorded.current = revision
    const entry = packResult({ hero, role, build, date: Date.now() })
    setSaved(previous => [entry, ...(Array.isArray(previous) ? previous : []).filter(old =>
      unpackResult(old) && (old.hero !== entry.hero || old.role !== entry.role || old.items.join() !== entry.items.join()))].slice(0, 30))
  }, [hero, role, build, roleRoll, itemRoll, revision, setSaved])

  useEffect(() => {
    if (hero) heading.current?.focus({ preventScroll: true })
  }, [hero])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(id)
  }, [notice])

  function rollHero(all=false) {
    if (query) flushSync(() => setQuery(''))
    if (all) session.all()
    else session.newHero()
  }

  function reset() {
    session.reset()
    setQuery('')
    setPreview(initialPreview)
  }

  function rollBuild() {
    try {
      session.newBuild()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Не удалось собрать билд.')
    }
  }

  function openResult(result: Result) {
    location.hash = 'solo'
    setDrawer(null)
    lastRecorded.current = revision
    session.restore(result)
  }

  async function copy() {
    if (!hero || !role || !build) return
    try {
      await copyBuild({ hero, role, build, date: Date.now() })
      setNotice('Результат скопирован')
    } catch {
      setNotice('Браузер заблокировал доступ к буферу обмена')
    }
  }

  async function save() {
    if (!hero || !role || !build || saving) return
    setSaving(true)
    try {
      downloadBuild(await makeBuildImage({ hero, role, build, date: Date.now() }))
      setNotice('Билд сохранён в PNG')
    } catch {
      setNotice('Не удалось сохранить изображение')
    } finally {
      setSaving(false)
    }
  }

  async function share() {
    if (!hero || !role || !build) return
    try {
      await navigator.share({ title: 'Сладкий рандом', text: resultText({ hero, role, build, date: Date.now() }) })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setNotice('Не удалось поделиться результатом')
    }
  }

  function toggleSound() {
    const next = { ...settings, sound: !settings.sound }
    setSettings(next)
    sound(next, 'lock')
  }

  return <div className={`app ${reduced ? 'reduce-motion' : ''} ${spinning ? 'is-rolling' : ''}`}>
    <Background intensity={reduced ? 'off' : settings.effects} />
    <Header mode={mode} settings={settings} onSound={toggleSound} onSettings={() => setDrawer('settings')}
      onHistory={() => setDrawer('history')} onReset={mode === 'solo' && ((hero && !final) || spinning) ? reset : undefined} />
    <main className="shell">
      {mode === 'solo' && <div><div className={`intro ${hero ? 'intro-prep' : ''}`}>
        <div>

          <h1 ref={heading} tabIndex={-1}>{hero ? final ? 'Ты готов к матчу' : 'Герой выбран' : 'Сладкий рандом'}</h1>
          {!hero && <p>Случайный герой, позиция и шесть предметов для матча Dota 2.</p>}
        </div>
        <Steps stage={hero ? final ? 2 : 1 : 0} />
      </div>
      {session.busy && <button className="skip subtle-button" onClick={session.skip}>Пропустить <Icon name="arrow"/></button>}
      {hero ? <Preparation locks={session.locks} toggle={session.toggle} all={session.all} hero={hero} role={role} build={build} roleRoll={roleRoll} itemRoll={itemRoll} final={final}
        reduced={reduced || !settings.video || mode !== "solo"} onRole={session.newRole} onBuild={rollBuild}
        finishRole={session.finishRole} finishItem={session.finishItem} onReset={reset} onCopy={copy} onSave={save}
        onShare={typeof navigator.share === 'function' ? share : undefined} saving={saving} /> :
        <section className="roster-section"><Roster query={query} setQuery={setQuery} preview={preview} onInspect={inspect} onRoll={()=>rollHero()} onAll={()=>rollHero(true)} onSelect={session.newHero} spinning={spinning} /></section>}
      </div>}
      {mode==='about' && <Suspense fallback={<p>Загрузка истории…</p>}><About reduced={reduced} settings={settings}/></Suspense>}
      {visitedParty.current && <div hidden={mode==='solo'|| mode==='about'}><Suspense fallback={<p>Загрузка пати…</p>}><Party reduced={reduced} settingsAudio={settings} mode={mode} navigate={next=>{location.hash=next}}/></Suspense></div>}
      <Footer />
    </main>
    <div aria-live="polite" className="notice-region">{notice && <div className="notice"><Icon name="target" />{notice}</div>}</div>
    {drawer && <Drawer type={drawer} settings={settings} update={setSettings} history={history} openResult={openResult}
      remove={result=>setSaved(history.filter(x=>x!==result).map(packResult))}
      clear={() => { if(!confirm('Очистить всю историю?')) return; setSaved([]); setNotice('История очищена') }} close={() => setDrawer(null)} />}
  </div>
}
