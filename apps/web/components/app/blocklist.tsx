'use client'

import { X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { addToBlocklistAction, removeFromBlocklistAction } from '@/lib/server/actions'
import { SettingsSection } from './settings-layout'
import { useAction } from './use-action'

type Entry = { id: string; value: string; kind: 'email' | 'domain'; reason: string | null }

export function Blocklist({ entries }: { entries: Entry[] }) {
  const [pending, exec] = useAction()
  const [text, setText] = useState('')
  return (
    <>
      <SettingsSection
        title="Never email"
        description="Addresses and whole domains that campaigns skip, like competitors, customers or people who asked you to stop. Imports skip them too."
      >
        <form
          className="grid gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            exec(
              () => addToBlocklistAction(text),
              undefined,
              (r) => {
                if (r.ok) setText('')
              },
            )
          }}
        >
          <Textarea
            aria-label="Emails or domains"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'competitor.com\nceo@customer.io'}
            rows={3}
            className="font-mono text-[13px]"
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted-foreground text-xs">One per line, or separated by commas</p>
            <Button type="submit" size="sm" disabled={pending || !text.trim()}>
              {pending ? 'Adding…' : 'Add to blocklist'}
            </Button>
          </div>
        </form>
      </SettingsSection>
      <SettingsSection
        title="Blocked"
        description={entries.length === 0 ? 'Nothing blocked yet' : `${entries.length} entries`}
      >
        {entries.map((e) => (
          <div key={e.id} className="flex items-center gap-3 px-4 py-2">
            <span className="meta w-14 shrink-0">{e.kind}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{e.value}</span>
            {e.reason && (
              <span className="text-muted-foreground hidden truncate text-xs sm:block">
                {e.reason}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Unblock ${e.value}`}
              disabled={pending}
              onClick={() => exec(() => removeFromBlocklistAction(e.id), `${e.value} unblocked`)}
            >
              <X />
            </Button>
          </div>
        ))}
      </SettingsSection>
    </>
  )
}
