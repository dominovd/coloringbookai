#!/usr/bin/env node
/**
 * Drafts per-page copy with DeepSeek, then checks it before you ever see it.
 *
 * Modelled on Research/mictoo/scripts/content-drafts.mjs, with the same core
 * safety property: this writes DRAFTS to outputs/content-drafts/ and never
 * edits src/. You review a draft, then copy it into src/data/pagecopy/<slug>.json.
 *
 *   node scripts/content-drafts.mjs dinosaur-coloring-pages cat-coloring-pages
 *   node scripts/content-drafts.mjs --all
 *   node scripts/content-drafts.mjs --check outputs/content-drafts/cat-coloring-pages.json
 *
 * --check runs the validators alone on an existing file, no API call. Use it
 * to re-check something you edited by hand.
 *
 * Needs DEEPSEEK_API_KEY. The script reads it from .env.local or .env in this
 * repo, or from the environment. api.deepseek.com is NOT reachable from the
 * Claude sandbox, so this runs on the Mac.
 *
 * Why the validators matter more than the prompt: a model told not to mention
 * Disney will still do it occasionally, and a model given ten sheet names will
 * still invent an eleventh. Both have already happened on this project through
 * other routes. The prompt asks; the validators enforce.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS = path.join(ROOT, 'docs/content-entities')
const OUT = path.join(ROOT, 'outputs/content-drafts')

const FACTS = fs.readFileSync(path.join(DOCS, 'facts.md'), 'utf8')
const RULES = fs.readFileSync(path.join(DOCS, 'keyword-rules.md'), 'utf8')
const ENTITIES = JSON.parse(fs.readFileSync(path.join(DOCS, 'entities-pages.json'), 'utf8'))
const REFERENCE = fs.readFileSync(
  path.join(ROOT, 'src/data/pagecopy/dinosaur-coloring-pages.json'), 'utf8')

// ---- sentences of pages already installed in src/data/pagecopy ------------
const PAGECOPY = path.join(ROOT, 'src/data/pagecopy')
const OTHER_SENTENCES = new Map()
for (const f of fs.existsSync(PAGECOPY) ? fs.readdirSync(PAGECOPY) : []) {
  if (!f.endsWith('.json')) continue
  const d = JSON.parse(fs.readFileSync(path.join(PAGECOPY, f), 'utf8'))
  const parts = [d.intro, ...(d.about ?? []), ...(d.faqs ?? []).flatMap((q) => [q.q, q.a])].filter(Boolean)
  OTHER_SENTENCES.set(f.replace(/\.json$/, ''), new Set(parts.flatMap((x) => x.split(/(?<=[.!?])\s+/))
    .map((x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim())
    .filter((x) => x.split(' ').length >= 5)))
}

// ---- trademark list, read from the same source the build uses -------------
const TRADEMARKS = (fs.readFileSync(path.join(ROOT, 'src/lib/pagemap.ts'), 'utf8')
  .split('const TRADEMARKS = [')[1].split('];')[0].match(/"([^"]+)"/g) || [])
  .map((s) => s.slice(1, -1))
const TM_RE = new RegExp(`(^|\\W)(${TRADEMARKS.join('|')})(\\W|$)`, 'i')

// ---- things the copy must never imply, from facts.md ----------------------
const FORBIDDEN = [
  /(?<!\b(no|nothing to|without)\s)\bsign(ing)?[ -]?up\b(?! for nothing)/i, /\bcreate an account\b/i, /\blog ?in\b/i,
  /\bsubscri(be|ption)\b/i, /\bpremium\b/i, /\bupgrade\b/i, /\bfree trial\b/i,
  /\b\d[\d,.]*\s*(k|m|million|thousand)?\+?\s*(users|downloads|customers|parents|teachers)\b/i,
  /\b(rated|ratings?|\d(\.\d)?[ -]stars?|five[ -]stars?|star rating|reviews?|testimonials?)\b/i,
  /\bour (team|artists|illustrators|studio)\b/i,
  /\bmobile app\b/i, /\bdownload the app\b/i,
  /\bship(ping|ped)\b/i, /\blaminated\b/i,
  /\bevery week\b/i, /\bweekly\b/i,
]
const MARKETING = /\b(seamless|leverage|powerful|robust|unlock|effortless|stunning|dive into|unleash|perfect for|take your .{0,20} to the next level)\b/i

const argv = process.argv.slice(2)

// ---------------------------------------------------------------- validators
function validate(slug, draft) {
  const e = ENTITIES[slug]
  const problems = []
  const warn = []
  const all = JSON.stringify(draft)
  const prose = [
    draft.intro, draft.metaDescription, draft.gridHeading, draft.aboutHeading,
    draft.printHeading, ...(draft.about ?? []), ...(draft.printTips ?? []),
    ...(draft.faqs ?? []).flatMap((f) => [f.q, f.a]),
  ].filter(Boolean)
  const text = prose.join(' ')

  // 1. trademarks: hard fail
  for (const s of prose) if (TM_RE.test(s)) problems.push(`trademark: "${s.slice(0, 80)}"`)

  // 2. invented features: hard fail
  for (const re of FORBIDDEN) {
    const m = text.match(re)
    if (m) problems.push(`claims something facts.md says we do not have: "${m[0]}"`)
  }

  // 3. invented sheets. Naive "find Capitalised Phrases" flagged seven false
  //    positives on the clean reference ("Printing the", two real names joined
  //    by "and"), which makes the signal worthless. So: split candidate runs on
  //    connectors first, then drop anything that is part of a real sheet name,
  //    the page key, or ordinary site vocabulary.
  const known = e.sheet_subjects.map((s) => s.toLowerCase())
  const SAFE = new Set([
    'a4', 'us letter', 'pdf', 'pdf builder', 'download all', 'fit to page',
    e.key.toLowerCase(), ...e.key_variants.map((v) => v.keyword.toLowerCase()),
  ])
  const LEAD = /^(which|what|is|are|do|does|how|can|where|the|this|these|those|each|every|both|all|new|our|your|printing|print|download|open|pick|yes|no|none|it|they|one|two|three|four|five|six|seven|eight|nine|ten)\b/i
  for (const run of text.matchAll(/\b[A-Z][a-z]+(?:[ -](?:[A-Z][a-z]+|and|or|plus|the|of|in|on|with|by|among|a))*\b/g)) {
    for (const part of run[0].split(/\s+(?:and|or|plus)\s+/)) {
      const cand = part.trim().replace(/\s+(the|of|in|on|with|by|among|a|and|or|plus)$/i, '')
      const low = cand.toLowerCase()
      if (cand.split(/\s+/).length < 2) continue
      if (LEAD.test(cand)) continue
      if (SAFE.has(low)) continue
      if (known.some((k) => k.includes(low) || low.includes(k))) continue
      warn.push(`possible invented sheet name: "${cand}"`)
    }
  }

  // 3b. misspelled sheet names. On the first pilot the model wrote "Treat Or
  //     Treat Ghost" for "Trick Or Treat Ghost": same length, one word off.
  //     A near-miss of a real name is worse than an invention, because it
  //     looks right on a skim.
  const words = (x) => x.toLowerCase().split(/\s+/)
  for (const run of text.matchAll(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){2,}\b/g)) {
    const cw = words(run[0])
    if (known.some((k) => k.includes(cw.join(' ')))) continue   // "Rex By Volcano" is part of "T-Rex By Volcano"
    for (const k of known) {
      const kw = words(k)
      if (kw.length !== cw.length) continue
      const same = kw.filter((w, i) => w === cw[i]).length
      if (same === kw.length - 1) problems.push(`misspelled sheet name: "${run[0]}" (real: "${e.sheet_subjects[known.indexOf(k)]}")`)
    }
  }

  // 3b2. letter-level typos inside a partial name ("Layerered Lotus" for
  //      "Layered Lotus Mandala"). Compare each capitalised run with the same
  //      number of leading words of every real name; one or two letters off
  //      is a typo, not a new sheet.
  const lev = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
    for (let j = 1; j <= b.length; j++) d[0][j] = j
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    return d[a.length][b.length]
  }
  const reported = new Set()
  for (const run of text.matchAll(/\b[A-Z][a-z]+(?: [A-Z][a-z]+)+\b/g)) {
    const cand = run[0].toLowerCase()
    if (known.some((k) => k.includes(cand))) continue
    const n = cand.split(' ').length
    for (const k of known) {
      const head = k.split(' ').slice(0, n).join(' ')
      const dist = lev(cand, head)
      if (dist > 0 && dist <= 2 && head.length >= 8 && !reported.has(cand)) {
        reported.add(cand)
        problems.push(`misspelled sheet name: "${run[0]}" (real: "${e.sheet_subjects[known.indexOf(k)]}")`)
      }
    }
  }

  // 3c. difficulty claims must match what the sheet actually looks like.
  //     First pilot: "Layered Lotus Mandala has the smallest spaces" (it has
  //     the largest), "Trick Or Treat Ghost is simplest for a four-year-old"
  //     (Pumpkin Stack is). The model only saw titles. sheets_checked carries
  //     detail 1-3 read off each image; a sentence that calls a sheet easy
  //     while it is a 3, or dense while it is a 1, fails.
  const checked = e.sheets_checked
  const EASY = /\b(simplest|easiest|easy|largest (open )?shapes|fewest lines|widest (open )?(shapes|spaces)|young(er)? child|four-year-old|preschool|toddler|small hands|quickest)\b|\b(good|fine|best) (for|with) crayons\b/i
  const HARD = /\b(densest|dense|most (small )?detail(ed)?|smallest spaces|finest lines|fine[- ]liners|older (children|colorists|hands)|adult colorists?|takes the longest|most intricate|colored pencils (work )?better|rewards? colored pencils)\b/i
  const sentences = prose.flatMap((x) => x.split(/(?<=[.!?])\s+/))
  if (checked) {
    for (const sen of sentences) {
      const easy = EASY.test(sen), hard = HARD.test(sen)
      if (!easy && !hard) continue
      for (const sh of checked) {
        if (!sen.includes(sh.name)) continue
        if (easy && !hard && sh.detail === 3) problems.push(`"${sh.name}" called easy, but it is detail 3: "${sen.slice(0, 90)}"`)
        if (hard && !easy && sh.detail === 1) problems.push(`"${sh.name}" called dense, but it is detail 1: "${sen.slice(0, 90)}"`)
      }
    }
  } else if (sentences.some((x) => EASY.test(x) || HARD.test(x))) {
    warn.push('difficulty comparisons on a set with no sheets_checked: they are guesses from titles')
  }

  // 3c2. counts. "Kittens In A Basket puts two of them together" (there are
  //      three), "stacks three pumpkins" (there are two). A sentence that names
  //      a checked sheet and a number must agree with that sheet's notes.
  if (checked) {
    const NUM = ['one','two','three','four','five','six','seven','eight']
    for (const sen of sentences) {
      for (const sh of checked) {
        if (!sen.includes(sh.name) || !sh.notes) continue
        // The number must be compared with the noun it counts: "Magnolia
        // Branch With Birds shows one branch ... four small birds" is right,
        // because "one" counts the branch. Take "<number> <noun>" pairs right
        // after the name; if the noun is in the notes, compare with the number
        // (or "a/an" = one) in front of it there. "two of them" has no noun,
        // so it is compared with the first count in the notes.
        // Other sheet names are removed first: "to Two Trucks In Garage" is a
        // title, not a count.
        let after = sen.split(sh.name).slice(1).map((t) => t.split(/[,;:.]/)[0].trim()).join(' ')
        for (const other of e.sheet_subjects) if (other !== sh.name) after = after.split(other).join(' ')
        const ALL = [...NUM, 'a', 'an']
        const pairs = [...after.matchAll(new RegExp(`\\b(${NUM.join('|')})\\s+(of\\b|[a-z-]+)(?:\\s+([a-z-]+))?`, 'gi'))].slice(0, 2)
          .filter((m) => !/\b(the|these|those|both)\s+$/i.test(after.slice(0, m.index)))
        const notesL = sh.notes.toLowerCase()
        const stem = (w) => (w || '').toLowerCase().replace(/(es|s)$/, '')
        const bad = pairs.filter(([, n, w1, w2]) => {
          n = n.toLowerCase()
          // "two of them": fine as long as that number is a count in the notes
          // "two of them", "seats four on a blanket", "a family of four beside": no noun
          // follows, so the number only has to be a count in the notes
          if (n === 'one' && /^of$/i.test(w1)) return false   // "one of the busiest"
          if (/^(of|on|in|at|by|beside|behind|under|over|with|and|to|from|for|a|an|the|together|each|more|times)$/i.test(w1)) return !new RegExp(`\\b${n}\\b`).test(notesL)
          // "on one sheet", "two pages": counts sheets, not what is drawn
          if (/^(sheets?|pages?|sitting|go)$/i.test(w1)) return false
          // "two apple trees": the whole phrase is in the notes
          if (new RegExp(`\\b${n}\\s+${stem(w1)}`).test(notesL)) return false
          if (w2 && new RegExp(`\\b${n}\\s+${stem(w1)}\\w*\\s+${stem(w2)}`).test(notesL)) return false
          // otherwise compare with the count in front of the same noun
          const noun = stem(w2 && !/^(in|on|at|by|of|with|and|to|from|for)$/i.test(w2) ? w2 : w1)
          const m = notesL.match(new RegExp(`\\b(${ALL.join('|')})\\s+(?:[a-z-]+\\s+){0,2}${noun}`))
          if (!m) return false
          const truthN = (m[1] === 'a' || m[1] === 'an') ? 'one' : m[1]
          return truthN !== n
        })
        const said = bad.map((m) => m[1]); const truth = ['x']
        if (said.length) {
          problems.push(`count does not match "${sh.name}" (notes: ${sh.notes}): "${sen.slice(0, 90)}"`)
        }
      }
    }
  }

  // 3d. claims about people we have no data on, and invented durations.
  const BEHAVIOUR = /\b(children|kids|people|parents|teachers|most people|everyone)\b[^.]{0,30}\b(reach for|love|ask for first|always pick|prefer|stay for|favorite|favourite)\b/i
  const bm = text.match(BEHAVIOUR)
  if (bm) problems.push(`claim about what people do, with no data behind it: "${bm[0]}"`)
  const tm = text.match(/\b(\d+\s*(minutes?|mins?|hours?)|an hour|half an hour)\b/i)
  if (tm) problems.push(`invented duration: "${tm[0]}"`)

  // 3d2. internal markup leaking to the reader. Second pilot: "All three are
  //      marked as the densest", and a correction copied verbatim out of the
  //      review notes ("There is no second, adult unicorn on that sheet").
  const LEAK = /\b(marked as|detail (level )?[123]|sheets_checked|the notes|according to (our|the) (data|notes)|there is no second\b)/i
  const lk = text.match(LEAK)
  if (lk) problems.push(`internal review data leaking into copy: "${lk[0]}"`)

  // 3e. British spelling. Keywords are American ("color"), and the rules ask
  //     for American spelling throughout; one draft slipped "colour" in.
  const br = text.match(/\b(colour\w*|favourite\w*|grey|centre\w*|organis\w*|realis\w*)\b/i)
  if (br) problems.push(`British spelling: "${br[0]}"`)

  // 3f. service questions belong to the shared "Free to use" block, not to
  //     this page's FAQ. One "Are these ... free?" is allowed: it carries the
  //     key and a real search modifier.
  const SERVICE = /\b(paper size|what size|colou?r ink|\bink\b|classroom|teacher|\bclass\b|group|pdf builder|combine|mix (these|them)|booklet|download all|whole set|account|sign ?up|how many copies|more .{0,20}(added|designs)|bookmark|how do i print|how to print)\b/i
  const service = (draft.faqs ?? []).filter((f) => SERVICE.test(f.q) && !/^which\b/i.test(f.q.trim()))
  for (const f of service) problems.push(`service question in the page FAQ, it lives in the shared block: "${f.q}"`)
  const freeQs = (draft.faqs ?? []).filter((f) => /\bfree\b/i.test(f.q))
  if (freeQs.length > 1) problems.push(`${freeQs.length} "free" questions, keep one`)

  // 3g. sentences already used on another page. The first pilot shared
  //     sixteen sentences across six pages, all copied from the reference.
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()
  const own = new Set(sentences.map(norm).filter((x) => x.split(' ').length >= 5))
  for (const [other, osents] of OTHER_SENTENCES) {
    if (other === slug) continue
    for (const x of own) if (osents.has(x)) problems.push(`sentence already on ${other}: "${x.slice(0, 80)}"`)
  }

  // 4. style
  if (/[—–]/.test(text)) problems.push('em dash or en dash present')
  const mk = text.match(MARKETING)
  if (mk) warn.push(`marketing word: "${mk[0]}"`)
  if (draft.metaDescription && draft.metaDescription.length > 158) {
    problems.push(`metaDescription ${draft.metaDescription.length} chars, limit 158`)
  }

  // 5. keyword density, estimated on the copy this file controls.
  //    The template adds roughly 6 more occurrences (H1, breadcrumb, filter
  //    heading, grid heading, the "More ..." band, FAQ question), so aim low here.
  const key = e.key.toLowerCase()
  const wordCount = text.toLowerCase().split(/\s+/).filter(Boolean).length
  const occ = text.toLowerCase().split(key).length - 1
  const per1000 = wordCount ? +(occ / wordCount * 1000).toFixed(1) : 0
  if (occ === 0) warn.push('exact key never appears in this copy')

  // 6. FAQ shape
  const n = (draft.faqs ?? []).length
  if (n && (n < 6 || n > 10)) warn.push(`${n} FAQ entries, rules ask for 6-8`)
  const faqKey = (draft.faqs ?? []).filter((f) => f.q.toLowerCase().includes(key)).length
  if (n && faqKey < 3) warn.push(`${faqKey} FAQ questions carry the key, rules ask for 3-5`)

  return { problems, warn, words: wordCount, occ, per1000, faqKey, faqTotal: n }
}

function report(slug, v) {
  const tag = v.problems.length ? 'FAIL' : v.warn.length ? 'WARN' : 'OK'
  console.log(`\n${tag}  ${slug}  ${v.words} words of own copy, key x${v.occ} (${v.per1000}/1000), FAQ ${v.faqKey}/${v.faqTotal} with key`)
  for (const p of v.problems) console.log(`   FAIL ${p}`)
  for (const w of v.warn) console.log(`   warn ${w}`)
  return v.problems.length === 0
}

// ---------------------------------------------------------------- check mode
if (argv[0] === '--check') {
  let bad = 0
  for (const f of argv.slice(1)) {
    const slug = path.basename(f, '.json')
    if (!ENTITIES[slug]) { console.log(`skip ${slug}: not in entities-pages.json`); continue }
    if (!report(slug, validate(slug, JSON.parse(fs.readFileSync(f, 'utf8'))))) bad++
  }
  process.exit(bad ? 1 : 0)
}

// ---------------------------------------------------------------- API client
for (const file of ['.env.local', '.env']) {
  const p = path.join(ROOT, file)
  if (!fs.existsSync(p)) continue
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*DEEPSEEK_API_KEY\s*=\s*"?([^"\s]+)"?/)
    if (m) process.env.DEEPSEEK_API_KEY ||= m[1]
  }
}
const KEY = process.env.DEEPSEEK_API_KEY
if (!KEY) {
  console.error('DEEPSEEK_API_KEY missing. Put it in .env.local or export it.')
  process.exit(1)
}
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat'

const SYSTEM = `You write English website copy for ColoringPageKit, a site of free printable coloring pages and worksheets.

You get: the product facts, the keyword rules, the entity record for one page, and one hand-written reference page that already passes every rule.

Return ONLY a JSON object with these keys, no prose around it:
{"intro":"...","metaDescription":"...","gridHeading":"...","aboutHeading":"...","about":["...","...","..."],"printHeading":"...","faqs":[{"q":"...","a":"..."}]}

Hard rules, in order of importance:
1. Only describe sheets listed in sheet_subjects, and copy their names exactly, letter for letter. Never invent a scene, animal or object. If the set has no castle, do not mention a castle.
1b. You have NOT seen the images. When the page record has sheets_checked, every statement about how simple, dense, busy or detailed a sheet is, and every count ("two kittens", "three pumpkins"), must come from its detail and notes fields. detail 1 = simplest, good for young children and crayons; 3 = densest, for colored pencils and adults. When there is no sheets_checked, make no difficulty comparisons and no counts at all.
1b2. detail and notes are YOUR reference, not text for the reader. Never say a sheet is "marked" anything, never mention detail levels, and never repeat a correction from notes ("there is no second unicorn"): just describe what is there.
1c. No claims about what children, parents or teachers like, pick or do first. No time estimates ("20 minutes", "an hour"). We have no data for either.
2. Never name a trademark. Not Disney, Pixar, Jurassic, LEGO, Pokemon, Crayola or any other brand, not even as a comparison. Describe generically instead.
3. Never claim anything facts.md lists under "Never imply": no accounts, no subscriptions, no app, no user counts, no reviews, no shipping, no weekly promise.
4. Keyword density: the finished page runs about 900 words and the template already repeats the exact key about six times outside your copy. Use the exact key 4 to 6 times across everything you write: in gridHeading, aboutHeading and printHeading where it reads naturally, and in 3 to 5 FAQ questions. Lean on key_variants in the body. Never force it into a sentence where it reads badly.
5. Style: a practitioner explaining to a colleague. Short sentences. Concrete. American spelling everywhere ("color", never "colour"). No em dash or en dash, use a comma or a period. No marketing words (seamless, powerful, unlock, effortless, stunning, perfect for, dive into).
6. 6 to 8 FAQ entries, ALL about this set: which sheet has what, which suit a young child, which suit adults, what a subject looks like. Exactly one may be "Are these <key> free to print?". No other service questions: paper size, ink, classrooms, copies, the PDF builder, Download all and accounts are covered once in a shared block on every page, so repeating them here only duplicates text across the site. 3 to 5 of the questions contain the exact key. Phrase them the way a person types a search, not the way a brochure asks. Never bolt a keyword variant onto a question where it reads badly ("Is there a printable mandala coloring book pages set?" is a failure).
6b. The intro must not restate the format (outline art, A4, US Letter): spec chips right under it already say so. Spend the intro on what is in the set.
6c. Do not reuse sentences from the reference page. It shows the shape, not the words.
7. "about" is 2 to 3 paragraphs naming real sheets and saying something useful about them: which are simplest, which are densest, what a group of sheets has in common. This is the part that makes the page different from the other 46, so it carries the most weight.
8. metaDescription under 158 characters, key near the front.

Length: aim for 300 to 400 words across all fields combined.`

async function ask(user) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
        response_format: { type: 'json_object' },
        temperature: 1.0,
      }),
    })
    if (r.ok) return JSON.parse((await r.json()).choices[0].message.content)
    const body = await r.text()
    console.error(`  attempt ${attempt} failed: ${r.status} ${body.slice(0, 200)}`)
    if (attempt === 3) throw new Error(`DeepSeek ${r.status}`)
    await new Promise((s) => setTimeout(s, 2000 * attempt))
  }
}

const slugs = argv.includes('--all') ? Object.keys(ENTITIES) : argv.filter((a) => !a.startsWith('--'))
if (!slugs.length) {
  console.error('Give page slugs, or --all. Known slugs are the keys of entities-pages.json.')
  process.exit(1)
}

fs.mkdirSync(OUT, { recursive: true })
let failed = 0
for (const slug of slugs) {
  const e = ENTITIES[slug]
  if (!e) { console.log(`skip ${slug}: not in entities-pages.json`); continue }
  process.stdout.write(`${slug} ... `)
  const user = [
    '## Product facts', FACTS,
    '## Keyword rules', RULES,
    '## Reference page that already passes (dinosaur-coloring-pages)', REFERENCE,
    '## Write copy for this page', JSON.stringify(e, null, 2),
  ].join('\n\n')
  let draft
  try { draft = await ask(user) } catch (err) { console.log('ERROR', err.message); failed++; continue }
  fs.writeFileSync(path.join(OUT, `${slug}.json`), JSON.stringify(draft, null, 2) + '\n')
  process.stdout.write('written')
  if (!report(slug, validate(slug, draft))) failed++
}

console.log(`\n\nDrafts in ${path.relative(ROOT, OUT)}/. Nothing in src/ was changed.`)
console.log('Review, then copy a file into src/data/pagecopy/ and run:')
console.log('  npm run build && node scripts/measure-copy.mjs <slug>')
if (failed) { console.log(`\n${failed} page(s) failed validation. Fix or regenerate before using them.`); process.exit(1) }
