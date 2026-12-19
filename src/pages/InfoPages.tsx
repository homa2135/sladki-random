import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { heroes, itemPools, patch, roles, slotLabels } from '../model'
import { Icon } from '../components/Icon'
import type { InfoMode } from '../routes'
import type { Settings } from '../preferences'
import { RevengeComposition } from './Revenge'
import './pages.css'

const descriptions: Record<InfoMode, string> = {
  faq: 'Ответы о честности рандома, совместимости предметов, пати, переподключении и приватности.',
  about: 'История Сладкого рандома, принципы проекта и разработчик Сладки — @Httrogl.',
  guide: 'Как работают герой, позиции, шесть предметов, совместная комната и переподключение.',
  updates: 'Хронология изменений Сладкого рандома и текущая версия проекта.',
  contacts: 'Контакты разработчика Сладки — @Httrogl и репозиторий проекта.',
}

function Hero({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: string }) {
  return <header className="info-hero reveal" style={{ '--i': 0 } as CSSProperties}>
    <span className="eyebrow">{eyebrow}</span>
    <h1>{title}</h1>
    <p>{lead}</p>
  </header>
}

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`info-section ${className}`}>
    <h2><span aria-hidden="true" />{title}</h2>
    {children}
  </section>
}

const faq = [
  ['Насколько честный рандом?', 'Герой и роль выбираются через crypto.getRandomValues с отбрасыванием смещённого остатка. Предметы подбираются из проверенных пулов с возвратом при тупике. В пати результат вычисляет сервер до начала общей анимации, поэтому участники видят один и тот же итог.'],
  ['Почему некоторые предметы никогда не выпадают?', 'В рандом не входят рецепты, расходники, базовые компоненты, нейтральные и временные предметы, а также экипировка вне белого списка. Шесть слотов имеют разные пулы: ботинки, урон, фарм и два предмета за 2 000–6 000 золота.'],
  ['Могут ли выпасть несовместимые предметы?', 'Нет. Перед показом результата проверяются все 15 пар: рецепты и улучшения, автосборка, общие перезарядки и пересекающиеся пассивные бонусы. Старая запись истории также повторно проверяется перед открытием.'],
  ['Нужен ли сервер для одиночного рандома?', 'Нет. Одиночный режим полностью работает в браузере. Сервер нужен только для общей комнаты и Sweet Client: он хранит состояние пати и синхронизирует участников.'],
  ['Как пригласить друга?', 'Создайте пати, скопируйте ссылку и отправьте её другу. Можно вместо ссылки передать шестизначный код и адрес HTTP-сервера. В комнате два места; после выхода место снова становится доступным.'],
  ['Что произойдёт после обрыва связи?', 'Браузер повторяет HTTP long-poll с нарастающей задержкой. Токен сессии хранится в хранилище вкладки, а курсор событий позволяет повторить прерванный ответ без двойного реролла. Откройте ту же вкладку или ссылку — актуальное состояние комнаты загрузится заново.'],
  ['Где хранятся история и настройки?', 'Только в localStorage вашего браузера. Токен пати находится в sessionStorage вкладки. Мы не добавляем аналитику и не отправляем историю одиночных матчей на сервер. Очистка данных сайта удалит локальные записи.'],
  ['Почему игра использует данные патча ' + patch + '?', 'Цены, доступность, рецепты и подсказки предметов сверяются с зафиксированными источниками. После крупного патча Dota пул и правила совместимости нужно обновить; сайт сообщает используемую версию в подвале.'],
  ['Безопасен ли Sweet Client?', 'Клиент запрашивает только явное согласие, локальные настройки и одноразовый код привязки. Получение эффекта выключено до отдельного включения, есть аварийная клавиша и перезарядка. Это неофициальный фан-проект; используйте его на свой риск и соблюдайте правила Valve.'],
]

function FaqPage() {
  return <article className="info-page">
    <Hero eyebrow="Коротко о главном" title="Вопросы и ответы" lead="Без мелкого шрифта: как устроен рандом, комната и хранение данных." />
    <div className="faq-list">
      {faq.map(([question, answer], index) => <details className="faq-item reveal" key={question} style={{ '--i': index + 1 } as CSSProperties}>
        <summary><span>{question}</span><Icon name="chevron" /></summary>
        <div className="faq-answer"><p>{answer}</p></div>
      </details>)}
    </div>
    <aside className="info-callout reveal"><Icon name="target" /><div><strong>Не нашли ответ?</strong><p>Посмотрите <a href="#guide">руководство</a> или опишите проблему в <a href="#contacts">контактах проекта</a>.</p></div></aside>
  </article>
}

function AboutPage({ reduced, effects }: { reduced: boolean; effects: Settings['effects'] }) {
  return <article className="info-page about-page">
    <Hero eyebrow="О проекте" title="Сделано из упрямства" lead="Один проигранный матч стал причиной создать инструмент, в котором хаос хотя бы честный." />
    <RevengeComposition reduced={reduced} effects={effects} />
    <Section title="Как это начиналось" className="story-grid">
      <div className="story-copy reveal">
        <p>Сладкий рандом начался не с большого плана, а с раздражения после низкой приоритетной очереди. Хотелось не просто пожаловаться, а превратить случайность в общий ритуал: герой, роль и сборка решаются один раз — и можно наконец играть.</p>
        <p>Первая версия умела выбирать героя. Затем появились позиции, шестислотовые билды и строгая проверка совместимости. Позже проект оброс совместными комнатами, переподключением и атмосферой тёмной кузницы.</p>
      </div>
      <ol className="story-timeline">
        {[
          ['08.12.2026', 'Первый рандом', 'Локальный выбор героя и базовый интерфейс.'],
          ['09.12.2026', 'Общая игра', 'Пати, проверка билдов и Sweet Client.'],
          ['18.12.2026', 'Новая глава', 'HTTP-синхронизация, разделы и живая визуальная сцена.'],
        ].map(([date, title, text], index) => <li className="reveal" key={date} style={{ '--i': index + 1 } as CSSProperties}>
          <time>{date}</time><div><strong>{title}</strong><p>{text}</p></div>
        </li>)}
      </ol>
    </Section>
    <Section title="Принципы, которые не меняются">
      <div className="principle-grid">
        {[
          ['check', 'Честность важнее эффекта', 'Красивая рулетка не должна скрывать предвзятость или несовместимый предмет.'],
          ['shield', 'Локальное остаётся локальным', 'Одиночная история и настройки не покидают браузер без вашего действия.'],
          ['flame', 'Характер без визуального шума', 'Тёмный металл, красные угли и выразительная типографика вместо беспрерывного свечения.'],
        ].map(([icon, title, text], index) => <article className="principle-card reveal" key={title} style={{ '--i': index + 1 } as CSSProperties}>
          <Icon name={icon as 'check' | 'shield' | 'flame'} /><h3>{title}</h3><p>{text}</p>
        </article>)}
      </div>
    </Section>
    <aside className="developer-strip reveal"><span>Разработчик</span><strong>Сладки — @Httrogl</strong><a href="#contacts">Контакты <Icon name="arrow" /></a></aside>
  </article>
}

const slotHelp = [
  'Только разрешённые ботинки.',
  'Оружие и предметы урона.',
  'Второй независимый слот урона.',
  'Предметы для фарма и темпа.',
  'Экипировка за 2 000–6 000 золота.',
  'Ещё один предмет в том же диапазоне.',
]

function GuidePage() {
  return <article className="info-page">
    <Hero eyebrow="Руководство" title="От хаоса к матчу" lead="Три выбора в одиночном режиме и один общий результат в пати." />
    <Section title="Одиночный рандом">
      <div className="guide-steps">
        {[
          ['01', 'Выберите героя', `Все ${heroes.length} героя имеют равный шанс. Поиск только фильтрует пул на экране и не меняет вероятности.`],
          ['02', 'Определите роль', 'Позиции от керри до полной поддержки можно крутить независимо от героя и билда.'],
          ['03', 'Соберите инвентарь', 'Шесть предметов проходят проверку категорий, цены и всех парных конфликтов. Нажмите на предмет, чтобы узнать подробности.'],
        ].map(([number, title, text], index) => <article className="guide-step reveal" key={number} style={{ '--i': index + 1 } as CSSProperties}>
          <span>{number}</span><h3>{title}</h3><p>{text}</p>
        </article>)}
      </div>
    </Section>
    <Section title="Что означает каждый слот">
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Таблица слотов предметов">
        <table className="mechanics-table"><thead><tr><th>Слот</th><th>Категория</th><th>Кандидатов</th><th>Правило</th></tr></thead>
          <tbody>{slotLabels.map((label, index) => <tr key={index}><td>0{index + 1}</td><td>{label}</td><td>{itemPools[index].length}</td><td>{slotHelp[index]}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="section-note">Категории пересекаются, но один и тот же предмет не может занять два слота. Итоговая стоимость показана под инвентарём.</p>
    </Section>
    <Section title="Пять позиций">
      <div className="role-guide">{roles.map((role, index) => <article className="reveal" key={role.id} style={{ '--i': index + 1 } as CSSProperties}>
        <Icon name={role.icon} /><span>0{role.id}</span><h3>{role.name}</h3><p>{role.short}</p>
      </article>)}</div>
    </Section>
    <Section title="Система пати">
      <div className="party-guide-grid">
        <ol className="party-guide-list">
          <li><strong>Создайте комнату.</strong><span>Введите ник и название. Сервер можно выбрать вручную; на настроенном сайте адрес подставится автоматически.</span></li>
          <li><strong>Пригласите друга.</strong><span>Ссылка содержит код комнаты и адрес сервера. Запасной вариант — передать код и адрес отдельно.</span></li>
          <li><strong>Подтвердите готовность.</strong><span>Создатель запускает общий выбор героя, ролей или билдов. Настройки «разные герои» и «разные позиции» исключают повторы.</span></li>
          <li><strong>Переролльте личный результат.</strong><span>Личный реролл не меняет героя, роль и предметы друга. Общий сброс требует подтверждения обоих участников.</span></li>
        </ol>
        <aside className="connection-card reveal"><Icon name="bolt" /><h3>HTTP long-poll</h3><p>Сервер удерживает запрос до изменения комнаты, затем браузер сразу открывает следующий. Это работает через обычный HTTPS-прокси и не требует WebSocket.</p><ul><li>Повтор запроса с тем же ID не запускает реролл дважды.</li><li>Снимок состояния восстанавливается после перезагрузки.</li><li>Неактивные комнаты удаляются через сутки.</li></ul></aside>
      </div>
      <a className="inline-action" href="#party">Открыть пати <Icon name="arrow" /></a>
    </Section>
  </article>
}

const updates = [
  {
    date: '2026-12-18', label: '18 декабря 2026', version: '2.1.0', title: 'Новая глава', current: true,
    items: ['WebSocket заменён на отказоустойчивый HTTP long-poll с идемпотентными командами и курсором событий.', 'Добавлены FAQ, история проекта, руководство, обновления и контакты.', 'Новый реролл получил собственную анимацию; сцена мести — пламя, дым, искры и демоническую улыбку.', 'Улучшены мобильная навигация, переходы между разделами и режим уменьшенного движения.', 'Docker-конфигурация по умолчанию слушает только loopback, чтобы не занимать порты существующих сервисов VPS.'],
  },
  {
    date: '2026-12-09', label: '9 декабря 2026', version: '2.0.0', title: 'Совместная игра',
    items: ['Появились комнаты, приглашения, готовность и совместные рероллы.', 'Добавлены проверка всех 15 пар предметов, экспорт результатов и Sweet Client для Windows.', 'Реализованы сохранение комнат, права создателя и журнал испытаний.'],
  },
  {
    date: '2026-12-08', label: '8 декабря 2026', version: '1.0.0', title: 'Первый рандом',
    items: ['Локальный выбор героя из полного пула.', 'Случайная позиция и шестислотовый инвентарь.', 'Тёмный красно-чёрный интерфейс, история и настройки.'],
  },
]

function UpdatesPage() {
  return <article className="info-page">
    <Hero eyebrow="Журнал изменений" title="Проект продолжает гореть" lead="Не список обещаний, а только то, что уже появилось в проекте." />
    <div className="updates-list">{updates.map((entry, index) => <article className="update-entry reveal" key={entry.version} style={{ '--i': index + 1 } as CSSProperties}>
      <div className="update-marker"><span />{entry.current && <small>Сейчас</small>}</div>
      <div className="update-content"><time dateTime={entry.date}>{entry.label}</time><span className="version-tag">v{entry.version}</span><h2>{entry.title}</h2><ul>{entry.items.map((item) => <li key={item}>{item}</li>)}</ul></div>
    </article>)}</div>
  </article>
}

function ContactsPage() {
  return <article className="info-page contacts-page">
    <Hero eyebrow="Контакты" title="Связаться с кузнецом" lead="Баг-репорты, идеи и вопросы по коду — через репозиторий проекта." />
    <section className="contact-card reveal">
      <div className="contact-monogram" aria-hidden="true">С</div>
      <div><span>Разработчик</span><h2>Сладки — <span className="developer-handle">@Httrogl</span></h2><p>Автор идеи, интерфейса и игровых механик Сладкого рандома.</p></div>
    </section>
    <Section title="Куда писать">
      <div className="contact-links">
        <a className="reveal" href="https://github.com/homa2135/sladki-random/issues" target="_blank" rel="noreferrer">
          <Icon name="target" /><div><strong>Issues на GitHub</strong><span>Ошибки, предложения и вопросы по проекту</span></div><Icon name="arrow" />
        </a>
        <a className="reveal" href="https://github.com/homa2135/sladki-random" target="_blank" rel="noreferrer">
          <Icon name="grid" /><div><strong>Исходный код</strong><span>Репозиторий homa2135/sladki-random</span></div><Icon name="arrow" />
        </a>
        <a className="reveal" href="https://github.com/odota/dotaconstants" target="_blank" rel="noreferrer">
          <Icon name="coin" /><div><strong>Игровые данные</strong><span>OpenDota Constants и источники патча {patch}</span></div><Icon name="arrow" />
        </a>
      </div>
    </Section>
    <aside className="info-callout reveal"><Icon name="shield" /><div><strong>Как помочь воспроизвести ошибку</strong><p>Укажите браузер и устройство, адрес раздела, шаги до проблемы и текст сообщения. Не публикуйте токен сессии или содержимое локального хранилища.</p></div></aside>
  </article>
}

export default function InfoPage({ page, reduced, effects }: {
  page: InfoMode
  reduced: boolean
  effects: Settings['effects']
}) {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previous = meta?.content
    if (meta) meta.content = descriptions[page]
    return () => { if (meta && previous) meta.content = previous }
  }, [page])
  if (page === 'faq') return <FaqPage />
  if (page === 'about') return <AboutPage reduced={reduced} effects={effects} />
  if (page === 'guide') return <GuidePage />
  if (page === 'updates') return <UpdatesPage />
  return <ContactsPage />
}
