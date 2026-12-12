import { useEffect, useState, type MouseEvent } from 'react'
import {
  Activity,
  BriefcaseBusiness,
  FileText,
  Layers3,
  LayoutDashboard,
  Radio,
  BookOpen,
  Database,
  Settings,
} from 'lucide-react'

export const pages = [
  { path: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { path: '/risk-analysis', label: 'Risk Analysis', icon: Activity },
  { path: '/comparisons', label: 'Comparisons', icon: Layers3 },
  { path: '/regimes', label: 'Regime Monitor', icon: Radio },
  { path: '/portfolio', label: 'Portfolio', icon: BriefcaseBusiness },
  { path: '/data-operations', label: 'Data Operations', icon: Database },
  { path: '/reports', label: 'Reports', icon: FileText },
  { path: '/methodology', label: 'Methodology', icon: BookOpen },
  { path: '/settings', label: 'Settings', icon: Settings },
] as const

type Path = (typeof pages)[number]['path']

function readPath(): Path {
  const path = location.pathname.replace(/\/$/, '') || '/'
  if (path === '/regime-monitor') return '/regimes'
  return pages.find((page) => page.path === path)?.path ?? '/dashboard'
}

export function useWorkspacePage() {
  const [route, setRoute] = useState(() => ({ path: readPath(), search: location.search }))
  useEffect(() => {
    const sync = () => setRoute({ path: readPath(), search: location.search })
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  function navigate(event: MouseEvent<HTMLAnchorElement>, target: Path, search = '') {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    if (target !== route.path || search !== route.search) {
      window.history.pushState(null, '', target + search)
      setRoute({ path: target, search })
      document.documentElement.scrollTop = 0
    }
  }

  return { ...route, navigate }
}
