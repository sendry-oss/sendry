'use client'

import { ArrowRight, Check, FileUp, Upload } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import Papa from 'papaparse'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { importLeadsAction } from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { EASE } from './motion'

const FIELDS: [string, string][] = [
  ['email', 'Email'],
  ['firstName', 'First name'],
  ['lastName', 'Last name'],
  ['company', 'Company'],
  ['title', 'Job title'],
  ['website', 'Website'],
  ['phone', 'Phone'],
  ['timezone', 'Timezone'],
]

const SYNONYMS: Record<string, string[]> = {
  email: ['email', 'emailaddress', 'workemail', 'businessemail', 'mail', 'leademail'],
  firstName: ['firstname', 'first', 'givenname', 'fname'],
  lastName: ['lastname', 'last', 'surname', 'familyname', 'lname'],
  company: ['company', 'companyname', 'organization', 'organisation', 'account', 'accountname'],
  title: ['title', 'jobtitle', 'position', 'role', 'designation'],
  website: ['website', 'companywebsite', 'url', 'domain', 'companydomain', 'web'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'telephone', 'workphone'],
  timezone: ['timezone', 'tz'],
}

function customKey(header: string) {
  const words = header
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  return words
    .map((w, i) =>
      i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1),
    )
    .join('')
    .slice(0, 64)
}

/** Mirrors `suggestMapping` in @sendry/core (the server re-validates every row). */
function suggest(headers: string[]) {
  const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '')
  const used = new Set<string>()
  const out: Record<string, string> = {}
  for (const h of headers) {
    const f = Object.keys(SYNONYMS).find((k) => !used.has(k) && SYNONYMS[k]!.includes(norm(h)))
    if (f) {
      out[h] = f
      used.add(f)
    } else out[h] = customKey(h) ? `custom:${customKey(h)}` : 'skip'
  }
  if (!used.has('email')) {
    const h = headers.find((x) => norm(x).includes('email'))
    if (h) out[h] = 'email'
  }
  return out
}

type Parsed = { fileName: string; headers: string[]; rows: Record<string, string>[] }
type Result = {
  created: number
  updated: number
  skipped: number
  errors: { row: number; message: string }[]
}

const CHUNK = 1000
const MAX_ROWS = 100_000

export function ImportLeads({ lists }: { lists: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Upload />
        Import CSV
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[620px]">
          {open && <ImportFlow lists={lists} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function ImportFlow({
  lists,
  onClose,
}: {
  lists: { id: string; name: string }[]
  onClose: () => void
}) {
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [listName, setListName] = useState('')
  const [overwrite, setOverwrite] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  function onFile(file: File) {
    setError(null)
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        const headers = (res.meta.fields ?? []).filter(Boolean)
        if (headers.length === 0 || res.data.length === 0) {
          setError('That file has no rows. Check it has a header row.')
          return
        }
        if (res.data.length > MAX_ROWS) {
          setError(`Up to ${MAX_ROWS.toLocaleString()} rows per import. Split the file.`)
          return
        }
        setParsed({ fileName: file.name, headers, rows: res.data })
        setMapping(suggest(headers))
        setListName(file.name.replace(/\.(csv|tsv|txt)$/i, ''))
      },
      error: (err) => setError(err.message),
    })
  }

  async function run() {
    if (!parsed) return
    setError(null)
    setProgress(0)
    const total: Result = { created: 0, updated: 0, skipped: 0, errors: [] }
    let importId: string | undefined
    for (let i = 0; i < parsed.rows.length; i += CHUNK) {
      const res = await importLeadsAction({
        fileName: parsed.fileName,
        rows: parsed.rows.slice(i, i + CHUNK),
        mapping,
        listName: listName.trim() || undefined,
        overwrite,
        firstRow: i + 2,
        importId,
      })
      if (!res.ok) {
        setError(res.error)
        setProgress(null)
        return
      }
      importId = res.data!.importId
      total.created += res.data!.created
      total.updated += res.data!.updated
      total.skipped += res.data!.skipped
      total.errors.push(...res.data!.errors)
      setProgress(Math.min(1, (i + CHUNK) / parsed.rows.length))
    }
    setResult(total)
    setProgress(null)
  }

  const hasEmail = Object.values(mapping).includes('email')
  const step = result ? 'done' : parsed ? 'map' : 'pick'

  return (
    <div className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Import leads</DialogTitle>
        <DialogDescription>
          {step === 'pick' &&
            'A CSV with a header row. Exports from Instantly, Smartlead, lemlist and Apollo map automatically.'}
          {step === 'map' &&
            `${parsed!.rows.length.toLocaleString()} rows in ${parsed!.fileName}. Check how columns map to lead fields.`}
          {step === 'done' && parsed!.fileName}
        </DialogDescription>
      </DialogHeader>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: EASE }}
        >
          {step === 'pick' && <DropZone onFile={onFile} />}
          {step === 'map' && (
            <div className="grid gap-5">
              <div className="max-h-[320px] overflow-y-auto rounded-lg border">
                <div className="text-muted-foreground bg-background sticky top-0 grid grid-cols-[minmax(0,1fr)_16px_180px] gap-3 border-b px-3 py-2 text-xs">
                  <span>Column in your file</span>
                  <span />
                  <span>Lead field</span>
                </div>
                {parsed!.headers.map((h) => {
                  const sample = parsed!.rows.find((r) => r[h]?.trim())?.[h]
                  return (
                    <div
                      key={h}
                      className="grid grid-cols-[minmax(0,1fr)_16px_180px] items-center gap-3 border-b px-3 py-2 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">{h}</p>
                        <p className="text-muted-foreground truncate text-xs">
                          {sample ?? 'Empty'}
                        </p>
                      </div>
                      <ArrowRight className="text-muted-foreground size-3.5" />
                      <MappingSelect
                        header={h}
                        value={mapping[h] ?? 'skip'}
                        onChange={(v) =>
                          setMapping((m) => {
                            const next = { ...m, [h]: v }
                            // A standard field maps from one column only.
                            if (!v.startsWith('custom:') && v !== 'skip')
                              for (const k of Object.keys(next))
                                if (k !== h && next[k] === v) next[k] = 'skip'
                            return next
                          })
                        }
                      />
                    </div>
                  )
                })}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="import-list" className="text-[13px]">
                    Add to list
                  </Label>
                  <Input
                    id="import-list"
                    list="import-lists"
                    value={listName}
                    onChange={(e) => setListName(e.target.value)}
                    placeholder="No list"
                  />
                  <datalist id="import-lists">
                    {lists.map((l) => (
                      <option key={l.id} value={l.name} />
                    ))}
                  </datalist>
                </div>
                <label className="flex items-start gap-2 self-end pb-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                    className="accent-foreground mt-0.5 size-3.5"
                  />
                  <span>
                    Overwrite existing values
                    <span className="text-muted-foreground block text-xs">
                      Off: only empty fields of known leads are filled
                    </span>
                  </span>
                </label>
              </div>
              {progress !== null && (
                <div className="grid gap-1.5">
                  <span className="meta">Importing {Math.round(progress * 100)}%</span>
                  <span className="bg-secondary h-1 overflow-hidden rounded-full">
                    <motion.span
                      className="bg-foreground block h-full origin-left"
                      animate={{ scaleX: progress }}
                      transition={{ duration: 0.3, ease: EASE }}
                    />
                  </span>
                </div>
              )}
            </div>
          )}
          {step === 'done' && <Summary result={result!} />}
        </motion.div>
      </AnimatePresence>

      {error && (
        <p
          role="alert"
          className="border-destructive/30 bg-destructive/5 text-destructive rounded-md border px-3 py-2 text-[13px]"
        >
          {error}
        </p>
      )}

      <DialogFooter>
        {step === 'map' && (
          <>
            <Button variant="ghost" onClick={() => setParsed(null)} disabled={progress !== null}>
              Choose another file
            </Button>
            <Button onClick={run} disabled={!hasEmail || progress !== null}>
              {progress !== null
                ? 'Importing…'
                : hasEmail
                  ? `Import ${parsed!.rows.length.toLocaleString()} rows`
                  : 'Map a column to Email'}
            </Button>
          </>
        )}
        {step === 'done' && <Button onClick={onClose}>Done</Button>}
      </DialogFooter>
    </div>
  )
}

function MappingSelect({
  header,
  value,
  onChange,
}: {
  header: string
  value: string
  onChange: (v: string) => void
}) {
  const custom = `custom:${customKey(header)}`
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        className={cn('w-full', value === 'skip' && 'text-muted-foreground')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {FIELDS.map(([v, label]) => (
          <SelectItem key={v} value={v}>
            {label}
          </SelectItem>
        ))}
        <SelectSeparator />
        {customKey(header) && (
          <SelectItem value={custom}>
            Custom: <span className="font-mono text-xs">{`{{${customKey(header)}}}`}</span>
          </SelectItem>
        )}
        <SelectItem value="skip">Don&apos;t import</SelectItem>
      </SelectContent>
    </Select>
  )
}

function DropZone({ onFile }: { onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) onFile(f)
      }}
      className={cn(
        'grid w-full justify-items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center transition-colors',
        over ? 'border-foreground/40 bg-accent/40' : 'hover:bg-accent/30',
      )}
    >
      <motion.span
        animate={{ y: over ? -3 : 0 }}
        transition={{ duration: 0.2, ease: EASE }}
        className="bg-secondary text-soft-foreground flex size-10 items-center justify-center rounded-lg"
      >
        <FileUp className="size-4" />
      </motion.span>
      <span className="grid gap-1">
        <span className="text-sm font-medium">Drop a CSV here or choose a file</span>
        <span className="text-muted-foreground text-xs">
          Up to {MAX_ROWS.toLocaleString()} rows. Duplicates are merged by email.
        </span>
      </span>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
        }}
      />
    </button>
  )
}

function Summary({ result }: { result: Result }) {
  const stats = [
    ['New leads', result.created],
    ['Updated', result.updated],
    ['Skipped', result.skipped],
  ] as const
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="bg-success/15 text-success flex size-5 items-center justify-center rounded-full">
          <Check className="size-3" />
        </span>
        Import finished
      </div>
      <div className="grid grid-cols-3 divide-x rounded-lg border">
        {stats.map(([label, n]) => (
          <div key={label} className="grid gap-0.5 px-4 py-3">
            <span className="text-muted-foreground text-xs">{label}</span>
            <span className="text-xl font-medium tabular-nums">{n.toLocaleString()}</span>
          </div>
        ))}
      </div>
      {result.errors.length > 0 && (
        <div className="grid gap-2">
          <p className="text-muted-foreground text-xs">Skipped rows</p>
          <ul className="max-h-40 overflow-y-auto rounded-lg border text-[13px]">
            {result.errors.slice(0, 100).map((e, i) => (
              <li key={i} className="flex gap-3 border-b px-3 py-1.5 last:border-0">
                <span className="meta w-14 shrink-0">{e.row ? `Row ${e.row}` : ''}</span>
                <span className="truncate">{e.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
