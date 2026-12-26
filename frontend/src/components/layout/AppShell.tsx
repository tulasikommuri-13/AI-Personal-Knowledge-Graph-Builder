import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  CopyCheck,
  Download,
  FileText,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../ui/Button';

const NAV_ITEMS = [
  { to: '/documents', label: 'Documents', icon: FileText },
  { to: '/graph', label: 'Graph Explorer', icon: Network },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/topics', label: 'Topics', icon: Layers },
  { to: '/duplicates', label: 'Duplicates', icon: CopyCheck },
  { to: '/export', label: 'Export', icon: Download },
];

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <img
      src="/logo.svg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0 rounded-lg"
    />
  );
}

export function AppShell() {
  const { user, logout, isWakingServer } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const location = useLocation();

  return (
    <div className={`min-h-[100svh] w-full min-w-0 lg:grid ${sidebarCollapsed ? 'lg:grid-cols-[76px_minmax(0,1fr)]' : 'lg:grid-cols-[248px_minmax(0,1fr)]'}`}>
      {/* Desktop sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`sticky top-0 hidden h-screen border-r border-blue-200 bg-blue-25/95 lg:flex lg:flex-col lg:justify-between lg:py-6 ${sidebarCollapsed ? 'items-center px-2' : 'px-4'}`}
      >
        <div className="flex flex-col gap-6">
          <div className={`flex items-center ${sidebarCollapsed ? 'flex-col gap-3' : 'justify-between gap-2'}`}>
            <NavLink to="/documents" aria-label="Knovi-AI home" className="flex min-w-0 items-center gap-3 px-2">
              <BrandMark size={34} />
              {!sidebarCollapsed ? <div className="min-w-0">
                <p className="text-[18px] font-semibold leading-tight text-blue-900">Knovi-AI</p>
                <p className="text-[14px] leading-tight text-blue-700">Knowledge Graph</p>
              </div> : null}
            </NavLink>
            <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-blue-200 bg-white text-blue-700 hover:bg-blue-50">
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>

          <nav className={`flex flex-col gap-1 ${sidebarCollapsed ? 'items-center' : ''}`} aria-label="Workspace">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/documents'}
                className={({ isActive }) =>
                  [
                    `flex items-center rounded-control py-2.5 text-[15px] font-medium whitespace-nowrap ${sidebarCollapsed ? 'w-11 justify-center px-0' : 'gap-3 px-3'}`,
                    'transition-[background-color,color] duration-150 ease-out',
                    isActive
                      ? 'bg-blue-100 text-blue-900 shadow-sm'
                      : 'text-blue-800 hover:bg-blue-50 hover:text-blue-900',
                  ].join(' ')
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed ? <span>{label}</span> : null}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className={`flex flex-col gap-3 border-t border-blue-100 pt-4 ${sidebarCollapsed ? 'w-full items-center' : ''}`}>
          {user && !sidebarCollapsed ? (
            <div className="min-w-0 px-2">
              <p className="truncate text-[15px] font-medium text-blue-900">{user.name}</p>
              <p className="wrap-anywhere text-[14px] text-blue-700">{user.email}</p>
            </div>
          ) : null}
          <Button variant="outline" size="sm" onClick={logout} aria-label="Sign out" className={sidebarCollapsed ? 'w-11 px-0' : 'w-full justify-start'}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {!sidebarCollapsed ? <span>Sign out</span> : null}
          </Button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-h-[100svh] min-w-0 flex-col">
        {/* Mobile header */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-blue-200 bg-blue-25/95 px-4 py-3 backdrop-blur-sm lg:hidden">
          <NavLink to="/documents" className="flex min-w-0 items-center gap-2.5">
            <BrandMark size={30} />
            <span className="text-[18px] font-semibold text-blue-900">Knovi-AI</span>
          </NavLink>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
          >
            {mobileOpen ? (
              <>
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Close</span>
              </>
            ) : (
              <>
                <Menu className="h-4 w-4" aria-hidden="true" />
                <span>Menu</span>
              </>
            )}
          </Button>
        </header>

        {/* Mobile navigation drawer */}
        {mobileOpen ? (
          <>
            <button type="button" aria-label="Close navigation menu" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-blue-900/20 lg:hidden" />
            <nav
              id="mobile-nav-drawer"
              aria-label="Mobile navigation"
              className="fade-group animate-message-enter fixed inset-x-0 top-[58px] z-40 max-h-[calc(100svh-58px)] overflow-y-auto border-b border-blue-200 bg-blue-25 px-4 py-3 shadow-lift lg:hidden"
            >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/documents'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    [
                      'flex items-center gap-3 rounded-control px-3 py-2.5 text-[16px] font-medium',
                      isActive ? 'bg-blue-100 text-blue-900' : 'text-blue-800 hover:bg-blue-50',
                    ].join(' ')
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              ))}
              <div className="mt-2 border-t border-blue-100 pt-3">
                {user ? (
                  <p className="wrap-anywhere mb-2 px-3 text-[14px] text-blue-700">
                    Signed in as {user.email}
                  </p>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMobileOpen(false);
                    logout();
                  }}
                  className="w-full justify-start"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign out</span>
                </Button>
              </div>
            </div>
            </nav>
          </>
        ) : null}

        <header className="sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-blue-100 bg-blue-25/90 px-6 backdrop-blur-sm lg:flex xl:px-10">
          <p className="text-sm font-medium text-blue-700">Personal knowledge workspace</p>
          {user ? <p className="max-w-[min(32vw,320px)] truncate text-sm text-blue-700">{user.name}</p> : null}
        </header>

        {/* Slow server wake banner */}
        {isWakingServer ? (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-blue-200 bg-blue-100 px-4 py-2.5 text-[14px] font-medium text-blue-900 sm:px-6 lg:px-10"
          >
            Waking up the server… the first request may take a few seconds.
          </div>
        ) : null}

        {/* Page content aligned to one shared left edge */}
        <main
          key={location.pathname}
          className="animate-page-enter mx-auto flex w-full max-w-[1220px] min-w-0 flex-1 flex-col px-4 py-6 sm:px-6 lg:px-10 lg:py-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
