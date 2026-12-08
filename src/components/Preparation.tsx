import type { CSSProperties } from 'react'
import { attributes, gold, totalCost, type Hero, type Item, type Role } from '../model'
import { HeroArt } from './Art'
import { AttributeIcon, Icon } from './Icon'
import { Inventory, RoleRoulette, type ItemRoll, type RoleRoll } from './Roulette'

export function Preparation({ hero, role, build, roleRoll, itemRoll, final, reduced, onRole, onBuild, finishRole, finishItem, onReset, onCopy, onSave, onShare, saving }: {
  hero: Hero; role: Role | null; build: Item[] | null; roleRoll: RoleRoll | null; itemRoll: ItemRoll | null;
  final: boolean; reduced: boolean; onRole: () => void; onBuild: () => void; onReset: () => void;
  finishRole: (key: number) => void; finishItem: (key: number, slot: number) => void;
  onCopy: () => void; onSave: () => void; onShare?: () => void; saving: boolean
}) {
  const attribute = attributes[hero.attribute]
  return <section className={`preparation ${final ? 'preparation-ready' : ''}`}>
    <div className="prep-layout">
      <article className="hero-file" data-selected-hero={hero.id}>
        <div className="panel-caption"><span><Icon name="target" /> Выбранный герой</span><strong>01</strong></div>
        <HeroArt hero={hero} animated={!reduced} />
        <div className="hero-file-name">
          <span className="hero-attribute" style={{ '--attribute-color': attribute.color } as CSSProperties}><AttributeIcon attribute={hero.attribute} />{attribute.name}</span>
          <h2>{hero.name}</h2>
        </div>
      </article>
      <div className="prep-panels">
        <section className="prep-panel role-panel">
          <div className="panel-caption"><span><Icon name="target" /> Игровая позиция</span><strong>{role && !roleRoll ? 'Выбрана' : '02'}</strong></div>
          <RoleRoulette role={role} roll={roleRoll} onFinish={finishRole} />
          <button className="primary-button prep-button" disabled={!!roleRoll} onClick={onRole}><Icon name={role ? 'reset' : 'dice'} />
            {roleRoll ? 'Выбираем роль…' : role ? 'Переролл роли' : 'Зарандомить роль'}</button>
        </section>
        <section className="prep-panel build-panel">
          <div className="panel-caption"><span><Icon name="grid" /> Инвентарь</span><strong>{build && !itemRoll ? 'Билд собран' : '03'}</strong></div>
          <Inventory key={itemRoll?.key ?? build?.map(item => item.id).join('-') ?? 'empty'} build={build} roll={itemRoll} onFinish={finishItem} />
          <div className="build-footer">
            {build && !itemRoll && <div className="build-total"><span>Общая стоимость</span><strong className="gold"><Icon name="coin" />{gold(totalCost(build))}</strong></div>}
            <button className="primary-button prep-button" disabled={!!itemRoll} onClick={onBuild}><Icon name={build ? 'reset' : 'dice'} />
              {itemRoll ? 'Собираем билд…' : build ? 'Переролл билда' : 'Зарандомить билд'}</button>
          </div>
        </section>
      </div>
    </div>
    {final && <div className="result-actions">
      <button className="subtle-button" onClick={onReset}><Icon name="reset" />Зарандомить всё заново</button>
      <div>
        {onShare && <button className="icon-button" title="Поделиться" aria-label="Поделиться" onClick={onShare}><Icon name="share" /></button>}
        <button className="subtle-button" onClick={onCopy}><Icon name="copy" />Копировать результат</button>
        <button className="primary-button export-button" disabled={saving} onClick={onSave}><Icon name="download" />{saving ? 'Создаём изображение…' : 'Сохранить билд'}</button>
      </div>
    </div>}
  </section>
}
