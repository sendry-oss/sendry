import { CornerDownRight } from 'lucide-react'

/** Template variables render as tokens, the way they will in the campaign editor. */
function Var({ children }: { children: string }) {
  return (
    <span className="bg-brand/10 text-brand rounded-[4px] px-1 font-mono text-[11px]">
      {`{{${children}}}`}
    </span>
  )
}

const STEPS = [
  {
    day: 'D0',
    title: 'First email',
    subject: (
      <>
        Quick question about <Var>company</Var>
      </>
    ),
  },
  {
    day: 'D+3',
    title: 'Follow-up',
    subject: (
      <>
        Re: Quick question about <Var>company</Var>
      </>
    ),
  },
  {
    day: 'D+7',
    title: 'Last follow-up',
    subject: (
      <>
        Closing the loop, <Var>firstName</Var>
      </>
    ),
  },
]

/**
 * How a campaign sequence behaves, drawn from the product's real rules: steps go out on each
 * lead's own clock, and any reply cancels the rest.
 */
export function SequenceDiagram() {
  return (
    <section className="bg-card overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5">
        <h2 className="text-[15px] font-medium">How a campaign runs</h2>
        <span className="meta">example · arrives in phase 1</span>
      </div>
      <p className="text-muted-foreground mt-1 max-w-xl px-5 text-sm">
        Each lead moves through your steps on its own clock, inside each mailbox&apos;s sending
        window.
      </p>
      <ol className="mt-5 flex flex-col gap-0 px-5 pb-5 md:flex-row md:items-stretch">
        {STEPS.map((step, i) => (
          <li key={step.day} className="flex flex-col md:min-w-0 md:flex-1 md:flex-row">
            {i > 0 && (
              <div
                aria-hidden
                className="flex items-center gap-2 py-2 pl-5 md:w-16 md:shrink-0 md:flex-col md:justify-center md:p-0"
              >
                <div className="border-border h-4 border-l border-dashed md:h-0 md:w-full md:border-t md:border-l-0" />
                <span className="meta text-[11px] whitespace-nowrap">wait 3d</span>
              </div>
            )}
            <div className="bg-background grid min-w-0 flex-1 gap-2 rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{step.title}</span>
                <span className="meta">{step.day}</span>
              </div>
              <p className="text-soft-foreground line-clamp-2 text-[13px]">{step.subject}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="bg-muted/60 flex items-start gap-3 border-t px-5 py-3">
        <CornerDownRight className="text-brand mt-0.5 size-4 shrink-0" />
        <p className="text-sm">
          <span className="font-medium">A reply stops the sequence.</span>{' '}
          <span className="text-muted-foreground">
            The remaining steps for that lead are cancelled and the thread moves to the inbox.
          </span>
        </p>
      </div>
    </section>
  )
}
