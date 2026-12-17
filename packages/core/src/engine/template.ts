/**
 * Email templates: `{{variable}}`, `{{variable | fallback}}` and spintax `{a|b|c}`.
 * Spintax choices come from a seeded generator so re-rendering the same message (a retry, a
 * preview) produces the same text.
 */

export type TemplateVars = Record<string, string | null | undefined>

const VARIABLE = /\{\{\s*([a-zA-Z_][\w.]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g
const SPIN = /\{([^{}]*\|[^{}]*)\}/

/** mulberry32: small, fast, deterministic. */
export function seededRandom(seed: string) {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Variables that appear in a template, for validation and the editor's picker. */
export function templateVariables(template: string): string[] {
  return [...new Set([...template.matchAll(VARIABLE)].map((m) => m[1]!))]
}

/** Variables without a fallback that `vars` leaves empty: sending would print a blank. */
export function missingVariables(template: string, vars: TemplateVars): string[] {
  const missing = new Set<string>()
  for (const m of template.matchAll(VARIABLE)) {
    if (m[2] === undefined && !vars[m[1]!]?.trim()) missing.add(m[1]!)
  }
  return [...missing]
}

export function renderTemplate(template: string, vars: TemplateVars, seed = ''): string {
  // Variables first so a spintax option can contain one; protect them from the spin pass.
  const values: string[] = []
  let out = template.replace(VARIABLE, (_, name: string, fallback?: string) => {
    const v = vars[name]?.trim()
    values.push(v ? v : (fallback ?? ''))
    return `\u0000${values.length - 1}\u0000`
  })
  const random = seededRandom(seed)
  // Innermost-first, so nested spintax works: {Hi|{Hey|Hello}}.
  for (let guard = 0; guard < 1000; guard++) {
    const m = SPIN.exec(out)
    if (!m) break
    const options = m[1]!.split('|')
    out =
      out.slice(0, m.index) +
      options[Math.floor(random() * options.length)] +
      out.slice(m.index + m[0].length)
  }
  return out.replace(/\u0000(\d+)\u0000/g, (_, i: string) => values[Number(i)]!)
}

/** Standard variables for a lead, plus its custom fields by name. */
export function leadVariables(l: {
  email: string
  firstName?: string | null
  lastName?: string | null
  company?: string | null
  title?: string | null
  website?: string | null
  phone?: string | null
  customFields?: Record<string, string> | null
}): TemplateVars {
  return {
    ...l.customFields,
    email: l.email,
    firstName: l.firstName,
    lastName: l.lastName,
    fullName: [l.firstName, l.lastName].filter(Boolean).join(' ') || null,
    company: l.company,
    title: l.title,
    website: l.website,
    phone: l.phone,
  }
}
