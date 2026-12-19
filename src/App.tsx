import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Background, Drawer, Footer, Header, Steps } from './components/Chrome'
import { Icon } from './components/Icon'
import { Roster } from './components/Roster'
import { Preparation } from './components/Preparation'
import { downloadBuild, makeBuildImage } from './export'
import { copyText } from './clipboard'
import { heroes, packResult, resultText, unpackResult, type Hero, type HistoryEntry, type Result } from './model'
import { defaultSettings, normalizeSettings, sound, useStored, useSystemReducedMotion } from './preferences'
import { useSession } from './session'
import { currentMode, isInfoMode, pageTitles, type Mode } from './routes'

const Party = lazy(() => import('./party/Party').then((module) => ({ default: module.Party })))
const InfoPage = lazy(() => import('./pages/InfoPages'))
const initialPreview = heroes.find((hero) => hero.key === 'axe') ?? heroes[0]
type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => {
    finished: Promise<void>
    ready: Promise<void>
    updateCallbackDone: Promise<void>
  }
}

export default function App() {
  const [mode, setMode] = useState<Mode>(currentMode)
  const [routeHash, setRouteHash] = useState(location.hash)
  const visitedParty = useRef(mode === 'party' || mode === 'challenges')
  const partyIdentity = useRef('')
  if (mode === 'party' || mode === 'challenges') visitedParty.current = true
  // A new invitation in the same tab remounts only the party connection. Plain
  // #party and #challenges navigation keep the existing room and session.
  if (mode === 'party' && routeHash.startsWith('#party/')) partyIdentity.current = routeHash
  const [settings, setSettings] = useStored('sweet-settings', defaultSettings, normalizeSettings)
  const [saved, setSaved] = useStored<HistoryEntry[]>('sweet-history', [])
  const systemReduced = useSystemReducedMotion()
  const reduced = settings.calm || systemReduced
  const [notice, setNotice] = useState('')
  const session = useSession(settings, reduced, setNotice)
  const { hero, role, build, spinning, roleRoll, itemRoll, revision } = session
  const final = !!hero && !!role && !!build && !roleRoll && !itemRoll
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState(initialPreview)
  const [drawer, setDrawer] = useState<'settings' | 'history' | null>(null)
  const [saving, setSaving] = useState(false)
  const lastRecorded = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const main = useRef<HTMLElement>(null)
  const previousMode = useRef(mode)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    const change = () => {
      const nextHash = location.hash
      const next = currentMode()
      const update = () => {
        setMode(next)
        setRouteHash(nextHash)
      }
      const doc = document as TransitionDocument
      if (doc.startViewTransition && !settingsRef.current.calm && !systemReduced) {
        const transition = doc.startViewTransition(() => flushSync(update))
        // Rapid hash navigation intentionally skips the previous animation. All three
        // promises reject in that case; handle each one to keep the console clean.
        void transition.finished.catch(() => undefined)
        void transition.ready.catch(() => undefined)
        void transition.updateCallbackDone.catch(() => undefined)
      } else update()
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [systemReduced])

  useEffect(() => {
    document.title = pageTitles[mode]
    if (previousMode.current !== mode) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      main.current?.focus({ preventScroll: true })
    }
    previousMode.current = mode
  }, [mode])

  const inspect = useCallback((candidate: Hero) => {
    setPreview(candidate)
    sound(settingsRef.current, 'hover')
  }, [])
  const history = (Array.isArray(saved) ? saved : []).slice(0, 10).flatMap((entry) => {
    const result = unpackResult(entry)
    return result ? [result] : []
  })

  useEffect(() => {
    if (!hero || !role || !build || roleRoll || itemRoll || lastRecorded.current === revision) return
    lastRecorded.current = revision
    const entry = packResult({ hero, role, build, date: Date.now() })
    setSaved((previous) => [entry, ...(Array.isArray(previous) ? previous : [])].slice(0, 10))
  }, [hero, role, build, roleRoll, itemRoll, revision, setSaved])

  useEffect(() => {
    if (hero && mode === 'solo') heading.current?.focus({ preventScroll: true })
  }, [hero, mode])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(id)
  }, [notice])

  function rollHero() {
    if (query) flushSync(() => setQuery(''))
    session.newHero()
  }

  function reset() {
    session.reset()
    setQuery('')
    setPreview(initialPreview)
  }

  function rollBuild() {
    try { session.newBuild() } catch (error) {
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
      await copyText(resultText({ hero, role, build, date: Date.now() }))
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

  const partyVisible = mode === 'party' || mode === 'challenges'
  return <div className={`app effects-${settings.effects} ${reduced ? 'reduce-motion' : ''} ${spinning ? 'is-rolling' : ''}`}>
    <a className="skip-link" href="#main-content" onClick={(event) => {
      event.preventDefault()
      main.current?.focus()
    }}>Перейти к содержанию</a>
    <Background intensity={reduced ? 'off' : settings.effects} />
    <Header mode={mode} settings={settings} onSound={toggleSound} onSettings={() => setDrawer('settings')}
      onHistory={() => setDrawer('history')} onReset={mode === 'solo' && ((hero && !final) || spinning) ? reset : undefined} />
    <main className="shell" id="main-content" ref={main} tabIndex={-1}>
      <div hidden={mode !== 'solo'} className="page-stage solo-stage">
        <div className={`intro ${hero ? 'intro-prep' : ''}`}>
          <div>
            <h1 ref={heading} tabIndex={-1}>{hero ? final ? 'Ты готов к матчу' : 'Герой выбран' : 'Сладкий рандом'}</h1>
            {!hero && <p>Случайный герой, позиция и шесть предметов для матча Dota 2.</p>}
          </div>
          <Steps stage={hero ? final ? 2 : 1 : 0} />
        </div>
        {hero ? <Preparation hero={hero} role={role} build={build} roleRoll={roleRoll} itemRoll={itemRoll} final={final}
          reduced={reduced} onRole={session.newRole} onBuild={rollBuild}
          finishRole={session.finishRole} finishItem={session.finishItem} onReset={reset} onCopy={copy} onSave={save}
          onShare={typeof navigator.share === 'function' ? share : undefined} saving={saving} /> :
          <section className="roster-section"><Roster query={query} setQuery={setQuery} preview={preview} onInspect={inspect} onRoll={rollHero} spinning={spinning} /></section>}
      </div>
      {visitedParty.current && <div hidden={!partyVisible} className="page-stage party-stage">
        <Suspense fallback={<p className="page-loading">Загрузка пати…</p>}><Party key={partyIdentity.current || 'party'} mode={mode} reduced={reduced} effects={settings.effects} navigate={(next) => { location.hash = next }} /></Suspense>
      </div>}
      {isInfoMode(mode) && <Suspense fallback={<p className="page-loading">Открываем раздел…</p>}>
        <InfoPage key={mode} page={mode} reduced={reduced} effects={settings.effects} />
      </Suspense>}
      <Footer />
    </main>
    <div aria-live="polite" className="notice-region">{notice && <div className="notice"><Icon name="target" />{notice}</div>}</div>
    {drawer && <Drawer type={drawer} settings={settings} update={setSettings} history={history} openResult={openResult}
      clear={() => { setSaved([]); setNotice('История очищена') }} close={() => setDrawer(null)} />}
  </div>
}
