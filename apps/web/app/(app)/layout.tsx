import { Suspense } from 'react'
import { listUserWorkspaces } from '@sendry/core'
import { AppSidebar } from '@/components/app/app-sidebar'
import { CommandMenu } from '@/components/app/command-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
} from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'

export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <SidebarProvider>
      {/* The shell is static; only the session-dependent sidebar streams in. */}
      <Suspense fallback={<SidebarFallback />}>
        <SessionSidebar />
      </Suspense>
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  )
}

async function SessionSidebar() {
  const { ctx, user } = await requireContext()
  const workspaces = await listUserWorkspaces(user.id)
  return (
    <>
      <AppSidebar user={user} workspaces={workspaces} activeWorkspaceId={ctx.workspaceId} />
      <CommandMenu workspaces={workspaces} activeWorkspaceId={ctx.workspaceId} />
    </>
  )
}

// Fixed widths: shadcn's SidebarMenuSkeleton uses Math.random(), which can't be prerendered.
const SKELETON_WIDTHS = ['60%', '45%', '70%', '50%', '65%', '40%', '55%']

function SidebarFallback() {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-2 p-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-8 w-full" />
      </SidebarHeader>
      <SidebarContent className="gap-4 px-4 pt-4">
        {SKELETON_WIDTHS.map((w, i) => (
          <div key={i} className="flex items-center gap-2">
            <Skeleton className="size-4" />
            <Skeleton className="h-4" style={{ width: w }} />
          </div>
        ))}
      </SidebarContent>
    </Sidebar>
  )
}
