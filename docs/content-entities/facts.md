# ColoringPageKit product facts for copy (checked against code, 2026-12-05)

Every claim below was read out of the repository, not remembered. Where a
number comes from a file, the file is named so it can be rechecked when the
site changes. Copy that cannot be traced to this document does not ship.

## What a visitor gets

- Every page is free. No account, no sign-up, no paywall, no email required.
  Browsing, printing and PDF download all work logged out.
- Two paper sizes: A4 and US Letter. Printing advice assumes 100% scale with
  "Fit to page" off.
- Artwork is black outlines on white. No colour ink is needed to print it.
- Each published collection carries **10 sheets**. The artwork gate in
  `src/lib/taxonomy.ts` holds a page back below 6, and in practice every live
  collection has exactly 10 (`public/images/<slug>/page-1..10.png`).
- 47 collections are live. 73 URLs in total, including hubs, tools and the
  drawing lessons.
- Per-sheet downloads: Print and PDF buttons on each card. A "Download all"
  button takes the whole set.
- The PDF builder at `/tools/coloring-book-builder/` lets a visitor tick
  sheets across collections and get one combined PDF.
- Everything renders in the browser. No upload, nothing sent to a server.

## Worksheet generators (`/tools/`)

Eight makers, all client-side, all free, all producing A4 and US Letter:
name tracing, letter tracing, number tracing, word tracing, cursive practice,
cursive name tracing, pre-writing practice, dot to dot.

- The visitor types a name or word and the sheet redraws immediately.
- Tracing letters are a true single-stroke font (`src/lib/strokefont.ts`),
  not an outlined print font.
- Output: print directly, or download a PDF (jsPDF, `src/lib/sheetkit.ts`).
- Portrait and landscape, several fonts, adjustable colour.

## Drawing lessons (`/how-to-draw/`)

Two lessons live: cute cat and rose. Six steps each, an interactive viewer
that reveals one step at a time, and a printable sheet: steps on page one,
a clean outline to colour on page two. A dragon lesson is listed as coming
and has no page.

## Never imply these — they do not exist

- Accounts, logins, profiles, saved favourites, history.
- Payment, subscriptions, premium tiers, "unlock more pages".
- A mobile app. The site works in a phone browser, that is all.
- Email delivery, newsletters that actually send, a working `/subscribe/`.
- Shipping, physical products, laminated posters.
- User counts, download counts, ratings, reviews, testimonials. We have no
  real ones, so there are no fake ones. This is the same rule mictoo applies.
- Named artists, a studio, a team of illustrators.
- Curriculum alignment, educational accreditation, therapist endorsement.
- "New pages every week" as a promise: publishing is in waves and has paused.

## Hard boundary: other people's trademarks

`src/lib/pagemap.ts` carries a blocklist and a guardrail that forces any
matching keyword out of the build. Copy is subject to the same boundary.

Never write, even as a comparison or an aside: Disney, Pixar, Marvel, Jurassic
Park or World, Star Wars, Harry Potter, Batman, Superman, Minions, Pokémon,
Pikachu, Mario, Sonic, Minecraft, Roblox, Among Us, Naruto, SpongeBob, Paw
Patrol, Bluey, Peppa, CoComelon, Encanto, Moana, Frozen, Elsa, Mickey Mouse,
Lilo and Stitch, Hello Kitty, Sanrio, Barbie, Labubu, Gabby's Dollhouse,
Unicorn Academy, Pete the Cat, LEGO, Ninjago, Crayola, ABCmouse, Play-Doh,
Melissa and Doug.

This is not a style preference. A trademarked phrase reached live pages once
already, through the "Related searches" block, and that block was removed for
it (`MIGRATION.md` §3.4). Generic descriptions are always available: "a
cheerful cartoon mouse", "a princess in a ball gown", "a plastic brick set".

Crayons, markers, colored pencils, fine-liners and gel pens are generic
product categories and are fine. Brand names of those products are not.

## What the artwork actually shows

`src/data/sheetnames.ts` names all 470 sheets. Each name was written by
looking at the file, so it is the only trustworthy description of what is on
a page. `docs/content-entities/entities-pages.json` groups those names per
collection for use in copy.

A sheet that is not in that list does not exist. Do not describe scenes,
animals or objects that no sheet shows: a reader who prints the set and finds
no castle will not come back.

## Style

Carried over from the mictoo rules, they apply unchanged here.

- A practitioner explaining to a colleague. Short sentences. Concrete.
- No marketing words: seamless, leverage, powerful, robust, unlock,
  effortless, stunning, perfect for, dive into, unleash.
- No em dash or en dash. Use a comma, colon or period.
- British or American spelling: American, to match the keywords
  ("color", not "colour").
- Audience is parents, teachers and adult colorists. Write for an adult, even
  on pages aimed at young children.
