/**
 * Measures the built pages against docs/content-entities/keyword-rules.md.
 *
 *   node scripts/measure-copy.mjs                 all collections
 *   node scripts/measure-copy.mjs dinosaur-coloring-pages
 *
 * Reports, per page: words of body text, exact-key occurrences per 1000,
 * headings carrying the key, occurrences in the first 120 words, FAQ count.
 * Also reports the share of sentences that appear on more than one page,
 * which is the number the whole content pass exists to move.
 */
import fs from 'node:fs'
import path from 'node:path'
const ROOT = process.cwd()
const DIST = path.join(ROOT, 'dist')
const ENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/content-entities/entities-pages.json'), 'utf8'))
const only = process.argv.slice(2)

const strip = html => html
  .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<header[\s\S]*?<\/header>/gi, ' ')
  .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
  .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')

const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

const rows = [], sentenceCount = new Map(), perPage = new Map()
for (const [slug, e] of Object.entries(ENT)) {
  const f = path.join(DIST, slug, 'index.html')
  if (!fs.existsSync(f)) continue
  const body = strip(fs.readFileSync(f, 'utf8'))
  const main = (body.match(/<main[\s\S]*?<\/main>/i) || [body])[0]
  const t = text(main).toLowerCase()
  const words = t.split(/\s+/).filter(Boolean).length
  const key = e.key.toLowerCase()
  const occ = t.split(key).length - 1
  const heads = [...main.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)].map(m => text(m[1]).toLowerCase())
  const faqs = [...main.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/gi)].map(m => text(m[1]).toLowerCase())
  const first120 = t.split(/\s+/).slice(0, 120).join(' ')
  rows.push({
    slug, words, occ, per1000: +(occ / words * 1000).toFixed(1),
    heads: heads.filter(h => h.includes(key)).length, headsAll: heads.length,
    f120: first120.split(key).length - 1,
    faqKey: faqs.filter(q => q.includes(key)).length, faqAll: faqs.length,
  })
  const sents = text(main).split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 5)
  perPage.set(slug, sents)
  for (const s of new Set(sents)) sentenceCount.set(s, (sentenceCount.get(s) || 0) + 1)
}

const show = only.length ? rows.filter(r => only.includes(r.slug)) : rows
const flag = (v, lo, hi) => (v < lo || v > hi) ? '  <-' : ''
console.log('page'.padEnd(38), 'words'.padStart(6), '/1000'.padStart(7), 'H'.padStart(6), '1st120'.padStart(7), 'FAQ'.padStart(7), ' dup%')
for (const r of show.sort((a, b) => b.per1000 - a.per1000)) {
  const dup = perPage.get(r.slug)
  const d = dup.length ? Math.round(dup.filter(s => sentenceCount.get(s) > 1).length / dup.length * 100) : 0
  console.log(
    r.slug.padEnd(38),
    String(r.words).padStart(6),
    String(r.per1000).padStart(7) + flag(r.per1000, 8, 20),
    `${r.heads}/${r.headsAll}`.padStart(6),
    String(r.f120).padStart(7) + flag(r.f120, 1, 3),
    `${r.faqKey}/${r.faqAll}`.padStart(7),
    String(d).padStart(5) + (d > 35 ? ' <-' : ''),
  )
}
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const dupShare = rows.map(r => { const s = perPage.get(r.slug); return s.length ? s.filter(x => sentenceCount.get(x) > 1).length / s.length : 0 })
console.log('\nmedian over all %d pages: %d words, %s per 1000, %d%% duplicated sentences',
  rows.length, med(rows.map(r => r.words)), med(rows.map(r => r.per1000)).toFixed(1), Math.round(med(dupShare) * 100))
console.log('targets: 800-1000 words, 8-15 per 1000 (ceiling 20), 1-3 in the first 120, under 35% duplicated')
