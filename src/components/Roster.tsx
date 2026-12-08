import { memo, useMemo, type CSSProperties } from 'react'
import { attributes, heroes, type Attribute, type Hero } from '../model'
import { Icon, AttributeIcon } from './Icon'
import { Art } from './Art'

const groups = Object.entries(attributes) as [Attribute, typeof attributes[Attribute]][]
const searchText = (hero: Hero) => [hero.name, hero.key.replaceAll('_', ' '), ...hero.aliases].join(' ').toLowerCase()

const HeroGroup = memo(function HeroGroup({ attribute, list, onInspect }: {
  attribute: Attribute; list: Hero[]; onInspect: (hero: Hero) => void
}) {
  const { name, color } = attributes[attribute]
  if (!list.length) return null
  return <section className="hero-group" aria-labelledby={`group-${attribute}`}
    style={{ '--attribute-color': color } as CSSProperties}>
    <h3 id={`group-${attribute}`}><AttributeIcon attribute={attribute} />{name}<span>{list.length}</span></h3>
    <div className="portraits">
      {list.map((hero, index) => <button type="button" className="portrait" data-hero={hero.id}
        key={hero.id} aria-label={hero.name} title={hero.name} onFocus={() => onInspect(hero)}
        onPointerEnter={event => event.pointerType !== 'touch' && onInspect(hero)}
        onClick={() => onInspect(hero)} >
        <Art src={hero.image} eager={index < 21} />
        <span className="portrait-tag"><AttributeIcon attribute={attribute} /></span>
        <span className="portrait-name">{hero.name}</span>
      </button>)}
    </div>
  </section>
})

export function Roster({ query, setQuery, preview, onInspect, onRoll, spinning }: {
  query: string; setQuery: (value: string) => void; preview: Hero; onInspect: (hero: Hero) => void;
  onRoll: () => void; spinning: boolean
}) {
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    const result = heroes.filter(hero => searchText(hero).includes(term))
    const byAttribute = Object.fromEntries(groups.map(([key]) => [key, result.filter(hero => hero.attribute === key)]))
    return { result, byAttribute }
  }, [query])

  return <>
    <div className="roster-toolbar">
      <div className="roster-title"><Icon name="grid" /><h2>Пул героев</h2><span className="roster-count">{matches.result.length} / {heroes.length}</span></div>
      <label className="search"><Icon name="search" /><input value={query} disabled={spinning} onChange={event => setQuery(event.target.value)} placeholder="Найти героя" aria-label="Найти героя" />
        {query && <button className="search-clear" type="button" aria-label="Очистить поиск" onClick={() => setQuery('')}><Icon name="close" /></button>}
      </label>
    </div>
    <div className="roster-body">
      <div className="hero-groups" id="hero-roster" aria-label="Герои Dota 2">
        {groups.map(([attribute]) => <HeroGroup key={attribute} attribute={attribute} list={matches.byAttribute[attribute]} onInspect={onInspect} />)}
        {!matches.result.length && <div className="no-match"><Icon name="search" /><p>Герои не найдены</p><button className="text-button" onClick={() => setQuery('')}>Очистить поиск</button></div>}
      </div>
      <aside className="roster-aside">
        <div className="scan-preview">
          <div className="scan-label"><span className="live-dot" /> Просмотр героя <Icon name="target" /></div>
          <div className="scan-image">
            <Art key={preview.id} src={preview.portrait ?? preview.image} alt={preview.name} eager />
            <i className="crop-marker marker-tl" /><i className="crop-marker marker-tr" />
            <i className="crop-marker marker-bl" /><i className="crop-marker marker-br" />
          </div>
          <div className="scan-name"><strong>{preview.name}</strong><span style={{ color: attributes[preview.attribute].color }}>
            <AttributeIcon attribute={preview.attribute} />{attributes[preview.attribute].name}</span></div>
        </div>
        <div className="pool-info"><Icon name="dice" /><div><strong>У всех героев равный шанс</strong><p>Поиск помогает найти героя в сетке. В рандоме участвуют все {heroes.length}.</p></div></div>
      </aside>
    </div>
    <div className="roster-action">
      <div className="action-note"><span className="vertical-line" /><div><strong>Судьба решит за тебя</strong><small>Шанс для каждого героя — 1 из {heroes.length}</small></div></div>
      <button className="primary-button hero-roll" disabled={spinning} onClick={onRoll}>
        <Icon name="dice" /><span>{spinning ? 'Выбираем героя…' : 'Зарандомить героя'}</span><Icon name="arrow" />
      </button>
    </div>
  </>
}
