import { asset, attributes, displayItem, gold, resultText, totalCost, type Result } from './model'

function loadImage(path: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image()
    const timeout = window.setTimeout(() => resolve(null), 3000)
    const done = (loaded: HTMLImageElement | null) => {
      clearTimeout(timeout)
      resolve(loaded)
    }
    image.crossOrigin = 'anonymous'
    image.onload = () => done(image)
    image.onerror = () => done(null)
    image.src = asset(path)
  })
}

export async function makeBuildImage(result: Result): Promise<File> {
  const [hero, ...items] = await Promise.all([result.hero.portrait ?? result.hero.image, ...result.build.map(item => item.image)].map(loadImage))
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 720
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Создание изображения недоступно')

  function label(text: string, x: number, y: number, size: number, color = '#f2eeec', heavy = false, maxWidth = 720) {
    ctx!.font = `${heavy ? 700 : 400} ${size}px "${heavy ? 'Oswald' : 'Golos Text'}", sans-serif`
    ctx!.fillStyle = color
    ctx!.fillText(text, x, y, maxWidth)
  }
  ctx.fillStyle = '#0c0b0c'
  ctx.fillRect(0, 0, 1200, 720)
  ctx.fillStyle = '#cf3037'
  ctx.fillRect(0, 0, 1200, 7)
  ctx.fillStyle = '#151416'
  ctx.fillRect(0, 99, 1200, 1)
  label('СЛАДКИЙ РАНДОМ', 44, 66, 38, '#f2eeec', true)
  label('DOTA 2 RANDOMIZER', 935, 61, 17, '#e44a4e', true)

  ctx.fillStyle = '#1c191a'
  ctx.fillRect(44, 142, 428, 518)
  if (hero) ctx.drawImage(hero, 44, 142, 428, 428 * hero.height / hero.width)
  label(result.hero.name.toUpperCase(), 67, 453, 53, '#f2eeec', true, 380)
  label(attributes[result.hero.attribute].name, 69, 489, 21, attributes[result.hero.attribute].color)
  label(`ПОЗИЦИЯ ${result.role.id}`, 69, 554, 20, '#ed5655', true)
  label(result.role.name, 69, 599, 31, '#f2eeec', true, 380)

  label('СБОРКА', 512, 165, 28, '#f2eeec', true)
  result.build.forEach((item, index) => {
    const x = 512 + index % 3 * 217
    const y = 201 + Math.floor(index / 3) * 186
    ctx.fillStyle = '#242123'
    ctx.fillRect(x, y, 196, 126)
    ctx.fillStyle = '#742329'
    ctx.fillRect(x, y, 196, 2)
    const image = items[index]
    if (image) ctx.drawImage(image, x + 23, y + 11, 150, 100)
    label(displayItem(item), x, y + 151, 15, '#f2eeec', false, 196)
    label(gold(item.cost), x, y + 173, 15, '#dfba66')
  })
  ctx.fillStyle = '#3a3031'
  ctx.fillRect(512, 595, 628, 1)
  label('ОБЩАЯ СТОИМОСТЬ', 512, 637, 22, '#aaa0a0', true)
  label(`${gold(totalCost(result.build))} золота`, 872, 640, 32, '#dfba66', true, 268)

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Создать PNG не удалось')
  return new File([blob], `sladki-random-${result.hero.key}.png`, { type: 'image/png' })
}

export async function copyBuild(result: Result) {
  const text = resultText(result)
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Some browser permissions require the native selection-based copy path.
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  const focus = document.activeElement as HTMLElement | null
  field.select()
  try {
    if (!document.execCommand('copy')) throw new Error('Буфер обмена недоступен')
  } finally {
    field.remove()
    focus?.focus()
  }
}

export function downloadBuild(file: File) {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 3000)
}
