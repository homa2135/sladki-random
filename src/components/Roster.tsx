import aliases from '../data/aliases.json'
import { memo, useCallback, useMemo, useRef, type CSSProperties } from 'react'
import { attributes, heroes, type Attribute, type Hero } from '../model'
import { Icon, AttributeIcon } from './Icon'
import { Art } from './Art'

const groups = Object.entries(attributes) as [Attribute, typeof attributes[Attribute]][]
const normalize = (text:string) => text.toLowerCase().replaceAll('ё','е').replace(/[^a-zа-я0-9]/g,'')
const searchText = (hero: Hero) => [hero.name, hero.key.replaceAll('_', ' '), ...hero.aliases, aliases[hero.key as keyof typeof aliases] ?? ''].map(normalize)

const HeroGroup = memo(function HeroGroup({ attribute, list, onSelect, onInspect }: {
  attribute: Attribute; list: Hero[]; onSelect:(hero:Hero)=>void; onInspect: (hero: Hero) => void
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
        onClick={() => onSelect(hero)} >
        <Art src={hero.image} eager={index < 21} />
        <span className="portrait-name">{hero.name}</span>
      </button>)}
    </div>
  </section>
})

export function Roster({ query, setQuery, preview, onInspect, onRoll, onSelect, onAll, spinning }: {
  query: string; setQuery: (value: string) => void; preview: Hero; onInspect: (hero: Hero) => void;
  onRoll: () => void; onSelect:(hero:Hero)=>void; onAll:()=>void; spinning: boolean
}) {
  const selectRef = useRef(onSelect)
  selectRef.current = onSelect
  const select = useCallback((hero:Hero)=>selectRef.current(hero),[])
  const matches = useMemo(() => {
    const term = normalize(query)
    const result = heroes.filter(hero => searchText(hero).some(text=>text.includes(term)))
    const byAttribute = Object.fromEntries(groups.map(([key]) => [key, result.filter(hero => hero.attribute === key)]))
    return { result, byAttribute }
  }, [query])

  return <>
    <div className="roster-toolbar">
      <div className="roster-title"><Icon name="grid" /><h2>Пул героев</h2><span className="roster-count">{query.trim() ? `${matches.result.length} из ${heroes.length}` : heroes.length}</span></div>
      <label className="search"><Icon name="search" /><input value={query} disabled={spinning} onChange={event => setQuery(event.target.value)} placeholder="Найти героя" aria-label="Найти героя" />
        {query && <button className="search-clear" type="button" aria-label="Очистить поиск" onClick={() => setQuery('')}><Icon name="close" /></button>}
      </label>
    </div>
    <div className="roster-body">
      <div className="hero-groups" id="hero-roster" aria-label="Герои Dota 2">
        {groups.map(([attribute]) => <HeroGroup key={attribute} attribute={attribute} list={matches.byAttribute[attribute]} onSelect={select} onInspect={onInspect} />)}
        {!matches.result.length && <div className="no-match"><Icon name="search" /><p>Герои не найдены</p><button className="text-button" onClick={() => setQuery('')}>Очистить поиск</button></div>}
      </div>
      <aside className="roster-aside">
        <div className="scan-preview">
          <div className="scan-image">
            <Art key={preview.id} src={spinning ? preview.image : preview.portrait ?? preview.image} alt={preview.name} eager />
          </div>
          <div className="scan-name"><strong>{preview.name}</strong><span style={{ color: attributes[preview.attribute].color }}>
            <AttributeIcon attribute={preview.attribute} />{attributes[preview.attribute].name}</span></div>
        </div>
      </aside>
    </div>
    <div className="roster-action">
      <p className="action-note">Выберите портрет или доверьтесь случаю.</p>
      <button className="subtle-button roll-all" disabled={spinning} onClick={onAll}><Icon name="dice"/>Зарандомить всё</button>
      <button className="primary-button hero-roll" disabled={spinning} onClick={onRoll}>
        <Icon name="dice" /><span>{spinning ? 'Выбираем героя…' : 'Зарандомить героя'}</span><Icon name="arrow" />
      </button>
    </div>
  </>
}
