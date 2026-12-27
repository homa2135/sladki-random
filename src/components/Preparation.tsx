import type { Locks } from '../session'
import type { CSSProperties } from 'react'
import { attributes, gold, totalCost, type Hero, type Item, type Role } from '../model'
import { HeroArt } from './Art'
import { AttributeIcon, Icon } from './Icon'
import { Inventory, RoleRoulette, type ItemRoll, type RoleRoll } from './Roulette'

export function Preparation({
  locks, toggle, all, hero, role, build, roleRoll, itemRoll, final, reduced, onRole, onBuild, finishRole, finishItem, onReset, onCopy, onSave, onShare, saving,
}: {
  locks: Locks; toggle: (key:keyof Locks)=>void; all:()=>void; hero: Hero; role: Role | null; build: Item[] | null; roleRoll: RoleRoll | null; itemRoll: ItemRoll | null;
  final: boolean; reduced: boolean; onRole: () => void; onBuild: () => void; onReset: () => void;
  finishRole: (key: number) => void; finishItem: (key: number, slot: number) => void;
  onCopy: () => void; onSave: () => void; onShare?: () => void; saving: boolean
}) {
  const attribute = attributes[hero.attribute]
  const busy = !!roleRoll || !!itemRoll
  const fixed = locks.hero && locks.role && locks.build
  function pin(key:keyof Locks, label:string) {
    const title = (locks[key] ? 'Открепить ' : 'Закрепить ') + label
    return <button className="icon-button pin" aria-pressed={locks[key]} title={title} aria-label={title}
      disabled={busy} onClick={()=>toggle(key)}><Icon name={locks[key] ? 'lock' : 'unlock'}/></button>
  }
  return <section className="preparation">
    <div className="prep-controls">
      <button className="subtle-button" onClick={onReset}><Icon name="grid"/>Выбрать другого героя</button>
      <button className="primary-button" disabled={busy || fixed} onClick={all}><Icon name="dice"/>
        {fixed ? 'Всё закреплено' : 'Зарандомить всё'}</button>
    </div>
    <div className="prep-layout">
      <article className="hero-file" data-selected-hero={hero.id}>
        {pin('hero','героя')}
        <HeroArt key={hero.id} hero={hero} animated={!reduced} />
        <div className="hero-file-name">
          <h2>{hero.name}</h2>
          <span className="hero-attribute" style={{ '--attribute-color': attribute.color } as CSSProperties}>
            <AttributeIcon attribute={hero.attribute} />{attribute.name}
          </span>
        </div>
      </article>
      <div className="prep-panels">
        <section className="prep-panel role-panel" aria-label="Игровая позиция">
          {role && pin('role','позицию')}
          <RoleRoulette role={role} roll={roleRoll} onFinish={finishRole} />
          <button className={`prep-button ${role ? 'subtle-button' : 'primary-button'}`} disabled={!!roleRoll || locks.role} onClick={onRole}>
            <Icon name={role ? 'reset' : 'dice'} />
            {roleRoll ? 'Выбираем роль…' : role ? 'Переролл роли' : 'Зарандомить роль'}
          </button>
        </section>
        <section className="prep-panel build-panel" aria-labelledby="inventory-title">
          <div className="build-head">
            <h2 id="inventory-title">Инвентарь</h2>
            {build && pin('build','сборку')}
            <button className={`prep-button ${build ? 'subtle-button' : 'primary-button'}`} disabled={!!itemRoll || locks.build} onClick={onBuild}>
              <Icon name={build ? 'reset' : 'dice'} />
              {itemRoll ? 'Собираем билд…' : build ? 'Переролл билда' : 'Зарандомить билд'}
            </button>
          </div>
          <Inventory key={itemRoll?.key ?? build?.map(item => item.id).join('-') ?? 'empty'} build={build} roll={itemRoll} onFinish={finishItem} />
          {build && !itemRoll && <div className="build-total">
            <span>Общая стоимость</span>
            <strong className="gold"><Icon name="coin" />{gold(totalCost(build))}</strong>
          </div>}
        </section>
      </div>
    </div>
    {final && <div className="result-actions">
      <span className="action-note">Готовую сборку можно открыть в истории</span>
      <div>
        {onShare && <button className="icon-button" title="Поделиться" aria-label="Поделиться" onClick={onShare}><Icon name="share" /></button>}
        <button className="subtle-button" onClick={onCopy}><Icon name="copy" />Копировать результат</button>
        <button className="primary-button export-button" disabled={saving} onClick={onSave}>
          <Icon name="download" />{saving ? 'Создаём изображение…' : 'Сохранить билд'}
        </button>
      </div>
    </div>}
  </section>
}
