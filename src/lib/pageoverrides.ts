// ============================================================
// pageoverrides.ts — per-page copy that replaces the shared template.
// ------------------------------------------------------------
// Until now every collection rendered the same text with one sentence swapped:
// 74% of the sentences on a page were identical across all 47 pages (see
// docs/content-entities/keyword-rules.md). That is the signal the "Related
// searches" block was removed for, and it is worse than the keyword density
// problem it sits next to.
//
// Fixing it means per-page copy, which means copy becomes data. Each file in
// src/data/pagecopy/<slug>.json overrides as much or as little as it carries;
// anything it omits falls back to the template in pagecopy.ts. So a page with
// no file renders exactly as before, and a pilot on five pages cannot touch
// the other forty-two.
//
// Files are written by hand or reviewed out of scripts/content-drafts.mjs.
// Nothing here calls a model at build time.
// ============================================================
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export interface PageOverride {
  /** Replaces shortAnswer(): the sentence under the H1. */
  intro?: string;
  /** Replaces metaDescription() verbatim. Keep under 158 characters. */
  metaDescription?: string;
  /** Replaces the "Free printable {noun} coloring pages" grid heading. */
  gridHeading?: string;
  /** Replaces the "About this coloring pack" heading. */
  aboutHeading?: string;
  /** Paragraphs under the about heading. New block, no template default. */
  about?: string[];
  /** Replaces the "How to print these {noun} pages" heading. */
  printHeading?: string;
  /** Replaces the shared printTips list. Omit to keep the shared one. */
  printTips?: string[];
  /** Replaces the 4-item FAQ. The rules ask for 8-10. */
  faqs?: { q: string; a: string }[];
}

const DIR = join(process.cwd(), "src", "data", "pagecopy");

function load(): Record<string, PageOverride> {
  if (!existsSync(DIR)) return {};
  const out: Record<string, PageOverride> = {};
  for (const f of readdirSync(DIR)) {
    if (!f.endsWith(".json")) continue;
    try {
      out[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(join(DIR, f), "utf8"));
    } catch (err) {
      // A malformed override must fail the build loudly, not silently serve
      // the template and leave a page looking fine while its copy is missing.
      throw new Error(`Bad page copy override in ${f}: ${(err as Error).message}`);
    }
  }
  return out;
}

let _cache: Record<string, PageOverride> | null = null;

/** Override for a collection, keyed by the raw CSV slug (the artwork folder). */
export function overrideFor(slug: string): PageOverride {
  _cache ??= load();
  return _cache[slug] ?? {};
}

/** Slugs that currently have an override, for the audit script. */
export function overriddenSlugs(): string[] {
  _cache ??= load();
  return Object.keys(_cache);
}
