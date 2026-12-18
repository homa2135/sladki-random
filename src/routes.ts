export const infoModes = ['faq', 'about', 'guide', 'updates', 'contacts'] as const
export type InfoMode = typeof infoModes[number]
export type Mode = 'solo' | 'party' | 'challenges' | InfoMode

export function currentMode(): Mode {
  const candidate = location.hash.slice(1).split(/[/?]/)[0]
  return candidate === 'party' || candidate === 'challenges' ||
    (infoModes as readonly string[]).includes(candidate) ? candidate as Mode : 'solo'
}

export function isInfoMode(mode: Mode): mode is InfoMode {
  return (infoModes as readonly string[]).includes(mode)
}

export const pageTitles: Record<Mode, string> = {
  solo: 'Сладкий рандом — рандомайзер Dota 2',
  party: 'Пати — Сладкий рандом',
  challenges: 'Испытания — Сладкий рандом',
  faq: 'FAQ — Сладкий рандом',
  about: 'О проекте — Сладкий рандом',
  guide: 'Руководство — Сладкий рандом',
  updates: 'Обновления — Сладкий рандом',
  contacts: 'Контакты — Сладкий рандом',
}
