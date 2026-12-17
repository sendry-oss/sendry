import { Skeleton } from '@/components/ui/skeleton'

/** Matches a settings page: section titles over hairline boxes. */
export function SettingsSkeleton() {
  return (
    <>
      {[72, 120].map((h, i) => (
        <div key={i} className="grid gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="w-full rounded-xl" style={{ height: h }} />
        </div>
      ))}
    </>
  )
}
