import { PageBody, PageHeader } from '@/components/app/page-header'
import { SettingsNav } from '@/components/app/settings-layout'

export default function SettingsLayout({ children }: LayoutProps<'/settings'>) {
  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <div className="grid gap-8 md:grid-cols-[168px_minmax(0,1fr)] md:gap-12">
          <SettingsNav />
          <div className="enter grid max-w-2xl min-w-0 content-start gap-10">{children}</div>
        </div>
      </PageBody>
    </>
  )
}
