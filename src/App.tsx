import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Background, Drawer, Footer, Header, Steps } from './components/Chrome'
import { Icon } from './components/Icon'
import { Roster } from './components/Roster'
import { Preparation } from './components/Preparation'
import { copyBuild, downloadBuild, makeBuildImage } from './export'
import { heroes, packResult, resultText, unpackResult, type Hero, type HistoryEntry, type Result } from './model'
import { defaultSettings, sound, useStored, useSystemReducedMotion } from './preferences'
import { useSession } from './session'

const initialPreview = heroes.find(hero => hero.key === 'axe') ?? heroes[0]

export default function App() {
  const [settings, setSettings] = useStored('sweet-settings', defaultSettings)
  const [saved, setSaved] = useStored<HistoryEntry[]>('sweet-history', [])
  const systemReduced = useSystemReducedMotion()
  const reduced = settings.calm || systemReduced
  const session = useSession(settings, reduced)
  const { hero, role, build, spinning, roleRoll, itemRoll, revision } = session
  const final = !!hero && !!role && !!build && !roleRoll && !itemRoll
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState(initialPreview)
  const [drawer, setDrawer] = useState<'settings' | 'history' | null>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const lastRecorded = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const inspect = useCallback((candidate: Hero) => {
    setPreview(candidate)
    sound(settingsRef.current, 'hover')
  }, [])
  const history = (Array.isArray(saved) ? saved : []).slice(0, 10).flatMap(entry => {
    const result = unpackResult(entry)
    return result ? [result] : []
  })

  useEffect(() => {
    if (!hero || !role || !build || roleRoll || itemRoll || lastRecorded.current === revision) return
    lastRecorded.current = revision
    const entry = packResult({ hero, role, build, date: Date.now() })
    setSaved(previous => [entry, ...(Array.isArray(previous) ? previous : [])].slice(0, 10))
  }, [hero, role, build, roleRoll, itemRoll, revision, setSaved])

  useEffect(() => {
    if (hero) heading.current?.focus({ preventScroll: true })
  }, [hero])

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
    try {
      session.newBuild()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Не удалось собрать билд.')
    }
  }

  function openResult(result: Result) {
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
    <Header settings={settings} onSound={toggleSound} onSettings={() => setDrawer('settings')}
      onHistory={() => setDrawer('history')} onReset={hero || spinning ? reset : undefined} />
    <main className="shell">
      <div className={`intro ${hero ? 'intro-prep' : ''} ${final ? 'intro-final' : ''}`}>
        <div>
          <div className="intro-kicker"><span />{hero ? final ? 'Подготовка завершена' : 'Подготовка к матчу' : 'DOTA 2 / РАНДОМАЙЗЕР'}</div>
          <h1 ref={heading} tabIndex={-1}>{hero ? final ? <>Ты готов <em>к матчу</em></> : <>Герой <em>выбран</em></> : <>Сладкий <em>рандом</em></>}</h1>
          <p>{hero ? final ? 'Судьба уже всё решила.' : 'Роль и сборку можно выбить в любом порядке.' : 'Случайный герой, позиция и шесть предметов для твоего следующего матча.'}</p>
        </div>
        <Steps stage={hero ? final ? 2 : 1 : 0} />
      </div>
      {hero ? <Preparation hero={hero} role={role} build={build} roleRoll={roleRoll} itemRoll={itemRoll} final={final}
        reduced={reduced} onRole={session.newRole} onBuild={rollBuild}
        finishRole={session.finishRole} finishItem={session.finishItem} onReset={reset} onCopy={copy} onSave={save}
        onShare={typeof navigator.share === 'function' ? share : undefined} saving={saving} /> :
        <section className="roster-section"><Roster query={query} setQuery={setQuery} preview={preview} onInspect={inspect} onRoll={rollHero} spinning={spinning} /></section>}
      <Footer />
    </main>
    <div aria-live="polite" className="notice-region">{notice && <div className="notice"><Icon name="target" />{notice}</div>}</div>
    {drawer && <Drawer type={drawer} settings={settings} update={setSettings} history={history} openResult={openResult}
      clear={() => { setSaved([]); setNotice('История очищена') }} close={() => setDrawer(null)} />}
  </div>
}
