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
  Search,
  X,
} from 'lucide-react';
import { isDemoMode } from '../../api/client';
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
  const location = useLocation();

  return (
    <div className="min-h-[100svh] w-full min-w-0">
      {/* Fixed desktop sidebar */}
      <aside
        aria-label="Primary navigation"
        className="surface-sidebar hidden border-r border-blue-200 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[256px] lg:flex-col lg:justify-between lg:overflow-y-auto lg:px-4 lg:py-6"
      >
        <div className="flex flex-col gap-6">
          <NavLink to="/documents" className="flex items-center gap-3 px-2">
            <BrandMark size={34} />
            <div className="min-w-0">
              <p className="text-[18px] font-semibold leading-tight text-blue-900">Knovi-AI</p>
              <p className="text-[14px] leading-tight text-blue-700">Knowledge Graph</p>
            </div>
          </NavLink>

          {isDemoMode() ? (
            <div className="mx-2 inline-flex items-center justify-center rounded-control border border-blue-300 bg-blue-25 px-2.5 py-1 text-[12px] font-semibold text-blue-800 shadow-sm">
              Demo Mode
            </div>
          ) : null}

          <nav className="flex flex-col gap-1" aria-label="Workspace">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  [
                    'flex items-center gap-3 rounded-control px-3 py-2.5 text-[15px] font-medium whitespace-nowrap',
                    'transition-[background-color,color,transform,box-shadow] duration-150 ease-out',
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-blue-800 hover:translate-x-0.5 hover:bg-blue-25/80 hover:text-blue-900',
                  ].join(' ')
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-6 flex flex-col gap-3 border-t border-blue-200 pt-4">
          {user ? (
            <div className="min-w-0 px-2">
              <p className="truncate text-[15px] font-medium text-blue-900">{user.name}</p>
              <p className="wrap-anywhere text-[14px] text-blue-700">{user.email}</p>
            </div>
          ) : null}
          <Button variant="outline" size="sm" onClick={logout} className="w-full justify-start">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </aside>

      {/* Main scrollable column */}
      <div className="flex min-h-[100svh] min-w-0 flex-col lg:pl-[256px]">
        {/* Mobile header */}
        <header className="surface-sidebar sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-blue-200 px-4 py-3 backdrop-blur-sm lg:hidden">
          <NavLink to="/documents" className="flex min-w-0 items-center gap-2.5">
            <BrandMark size={30} />
            <span className="text-[18px] font-semibold text-blue-900">Knovi-AI</span>
            {isDemoMode() ? (
              <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                Demo Mode
              </span>
            ) : null}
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
          <nav
            id="mobile-nav-drawer"
            aria-label="Mobile navigation"
            className="fade-group animate-message-enter border-b border-blue-200 bg-blue-25 px-4 py-3 lg:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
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
        ) : null}

        {/* Demo mode banner */}
        {isDemoMode() ? (
          <div
            role="status"
            className="border-b border-blue-200 bg-blue-50 px-4 py-2 text-[13px] font-medium text-blue-800 sm:px-6 lg:px-10"
          >
            Demo Mode active — exploring Knovi-AI with sample data (no backend required).
          </div>
        ) : null}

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
