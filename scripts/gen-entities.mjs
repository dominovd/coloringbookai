// Собирает docs/content-entities/entities-pages.json из данных репозитория.
// Ничего не выдумывает: ключи и объёмы из CSV, сюжеты из sheetnames.ts,
// аудитория/сложность из той же эвристики, что рендерит страницу.
import fs from 'node:fs'
import path from 'node:path'
const ROOT = process.cwd()

const { SHEET_NAMES } = await import(path.join(ROOT, 'src/data/sheetnames.ts').replace(/\.ts$/, '.ts'))
  .catch(async () => {
    // .ts не импортируется напрямую — парсим как текст
    const src = fs.readFileSync(path.join(ROOT, 'src/data/sheetnames.ts'), 'utf8')
    const body = src.slice(src.indexOf('{', src.indexOf('SHEET_NAMES')), src.lastIndexOf('};') + 1)
    return { SHEET_NAMES: JSON.parse(body.replace(/,(\s*[}\]])/g, '$1')) }
  })

const csv = fs.readFileSync(path.join(ROOT, 'coloring_pagemap.csv'), 'utf8').trim().split(/\r?\n/)
const slugify = k => k.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const rows = csv.slice(1).map(l => l.split(',')).filter(p => p.length >= 8)

// Тот же блоклист, что в src/lib/pagemap.ts. Флаг licensed_character в CSV
// ненадёжен: семь строк с чужими марками пришли как "no"+BUILD, и бренды
// утекли на живые страницы (MIGRATION.md §3.4). Варианты ключа идут прямо
// в промпт модели, поэтому фильтр обязателен и здесь.
const TRADEMARKS = (fs.readFileSync(path.join(ROOT, 'src/lib/pagemap.ts'), 'utf8')
  .split('const TRADEMARKS = [')[1].split('];')[0].match(/"([^"]+)"/g) || [])
  .map(s => s.slice(1, -1))
const TM = new RegExp(`(^|\\s)(${TRADEMARKS.join('|')})(\\s|$)`, 'i')
const trademarked = s => TM.test(s)

// все кандидаты по слагу, для подбора вариантов ключа
const bySlug = new Map()
for (const [keyword, volume, kd, cpc, aio, axis, licensed, rec] of rows) {
  const kw = keyword.trim(), slug = slugify(kw)
  if (rec.trim() !== 'BUILD') continue
  if (/yes/i.test(licensed) || trademarked(kw)) continue
  const prev = bySlug.get(slug)
  if (!prev || +volume > prev.volume) bySlug.set(slug, { keyword: kw, slug, volume: +volume || 0, kd: +kd || 0, aio: aio.trim() === 'yes', axis: axis.trim() })
}
const all = [...bySlug.values()]

// Visual attributes checked by eye (docs/content-entities/sheet-attributes.json).
// Without them the model can only guess difficulty from a title, and on the
// first pilot it guessed wrong about half the time, sometimes inverted.
const ATTR_PATH = path.join(ROOT, 'docs/content-entities/sheet-attributes.json')
const ATTR = fs.existsSync(ATTR_PATH) ? JSON.parse(fs.readFileSync(ATTR_PATH, 'utf8')) : {}

const ALIAS = { 'adult-coloring-pages-to-print': 'adult-coloring-pages' }
const out = {}
for (const slug of Object.keys(SHEET_NAMES).sort()) {
  const c = bySlug.get(slug)
  if (!c) { console.warn('нет в CSV:', slug); continue }
  const head = c.keyword.replace(/ coloring page(s)?$/, '').split(' ').pop()
  // варианты = реальные запросы из CSV с тем же корнем, по объёму
  const variants = all
    .filter(x => x.slug !== slug && x.keyword.includes(head) && !trademarked(x.keyword))
    .sort((a, b) => b.volume - a.volume).slice(0, 5)
    .map(x => ({ keyword: x.keyword, volume: x.volume }))
  out[ALIAS[slug] ?? slug] = {
    url: `/${ALIAS[slug] ?? slug}/`,
    key: c.keyword,
    key_variants: variants,
    volume: c.volume, kd: c.kd, ai_overview: c.aio, axis: c.axis,
    sheets: SHEET_NAMES[slug].length,
    sheet_subjects: SHEET_NAMES[slug],
    // Only present for checked sets. Copy may compare sheets by difficulty
    // only when this field exists.
    ...(ATTR[slug] ? { sheets_checked: SHEET_NAMES[slug].map((name, i) => ({ name, ...ATTR[slug][i] })) } : {}),
    artwork_slug: slug,
  }
}
fs.writeFileSync(path.join(ROOT, 'docs/content-entities/entities-pages.json'), JSON.stringify(out, null, 2) + '\n')
console.log('страниц записано:', Object.keys(out).length)
