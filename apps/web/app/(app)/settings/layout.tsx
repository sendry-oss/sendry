import { PageBody, PageHeader } from '@/components/app/page-header'
import { SettingsTabs } from '@/components/app/settings-tabs'

export default function SettingsLayout({ children }: LayoutProps<'/settings'>) {
  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <SettingsTabs />
        {children}
      </PageBody>
    </>
  )
}
