import type { SVGProps } from 'react'
import type { Attribute } from '../model'

const paths = {
  lock: 'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  unlock: 'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0 M12 14v3',
  dice: 'M6 3.5h12a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V6A2.5 2.5 0 0 1 6 3.5Z M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01',
  search: 'm21 21-4.1-4.1M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  volume: 'M3 9h4l5-4v14l-5-4H3z m12 0a4 4 0 0 1 0 6 m2-8a7 7 0 0 1 0 10',
  mute: 'M3 9h4l5-4v14l-5-4H3z m13 1 5 5 m0-5-5 5',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-5 2v4',
  history: 'M3 12a9 9 0 1 1 2.2 5.9M3 6v6h6m3-5v5l3 2',
  reset: 'M4 4v6h6m-5-.5a8 8 0 1 1-.2 6.4',
  chevron: 'm9 6 6 6-6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-5 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v4m0 12v4M2 12h4m12 0h4',
  sword: 'm4 20 9-9m-6 2 4 4M10 12l2 2 7-7 1-4-4 1z',
  shield: 'M12 22c4-2 8-5 8-11V5l-8-3-8 3v6c0 6 4 9 8 11Z M12 7v9m-4-5h8',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
  cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  grid: 'M3 5h7v6H3z m11 0h7v6h-7z M3 15h7v4H3z m11 0h7v4h-7z',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M18 6 6 18',
  copy: 'M8 8h12v13H8z M16 4H4v13',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  trash: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  flame: 'M12 2c2 6 7 7 7 13a7 7 0 0 1-14 0c0-3 2-5 4-7 0 3 2 4 2 4 2-2 2-6 1-10Z',
  agility: 'M4 3l16 9L4 21l5-9z M9 12h11',
  intellect: 'M12 2 3 10l9 12 9-12z M3 10h18m-9-8v20',
  universal: 'M12 2l9 5v10l-9 5-9-5V7z M12 6l5 3v6l-5 3-5-3V9z',
  coin: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M12 8v8m-4-4h8',
  share: 'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
} as const

export type IconName = keyof typeof paths

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]} /></svg>
}

export function AttributeIcon({ attribute }: { attribute: Attribute }) {
  const names = { str: 'flame', agi: 'agility', int: 'intellect', all: 'universal' } as const
  return <Icon name={names[attribute]} />
}
