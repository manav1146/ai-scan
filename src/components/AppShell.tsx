import type { ReactNode } from 'react';
import {
  BarChart3,
  Building2,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  ScanFace,
  Settings,
  Sun,
  UserCog,
  Users,
} from 'lucide-react';
import type { AppRoute, DataMode, UserRecord } from '../types/models';
import { APP_ASSETS } from '../utils/assets';

interface AppShellProps {
  user: UserRecord;
  mode: DataMode;
  route: AppRoute;
  darkMode: boolean;
  onNavigate: (route: AppRoute) => void;
  onToggleDarkMode: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

interface NavItem {
  id: AppRoute;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
  mobileVisible?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard, mobileVisible: true },
  { id: 'identify', label: 'Identify Student', shortLabel: 'Identify', icon: ScanFace, mobileVisible: true },
  { id: 'students', label: 'Student Database', shortLabel: 'Students', icon: Users, mobileVisible: true },
  { id: 'departments', label: 'Departments', shortLabel: 'Depts', icon: Building2, adminOnly: true },
  { id: 'users', label: 'User Management', shortLabel: 'Users', icon: UserCog, adminOnly: true },
  { id: 'history', label: 'Search History', shortLabel: 'History', icon: History, mobileVisible: true },
  { id: 'reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart3, adminOnly: true },
  { id: 'settings', label: 'Settings & Android', shortLabel: 'Settings', icon: Settings, mobileVisible: true },
];

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Dashboard',
  identify: 'Identify Student',
  students: 'Student Database',
  student_profile: 'Student Profile',
  departments: 'Department Management',
  users: 'User Management',
  history: 'Search History',
  reports: 'Reports & Analytics',
  settings: 'Settings & Android Export',
};

export function AppShell({
  user,
  mode,
  route,
  darkMode,
  onNavigate,
  onToggleDarkMode,
  onSignOut,
  children,
}: AppShellProps) {
  const isAdmin = user.role === 'admin';
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const mobileItems = visibleItems.filter((item) => item.mobileVisible).slice(0, 5);
  const activeRoute: AppRoute = route === 'student_profile' ? 'students' : route;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <img
            src={APP_ASSETS.collegeCrest}
            alt="Smart College ID Finder crest"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover shrink-0"
          />
          <span className="font-bold text-[13.5px] tracking-tight text-[#0F2B5B] dark:text-white whitespace-nowrap truncate">
            Smart College ID Finder
          </span>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0F2B5B] text-white dark:bg-sky-500/15 dark:text-sky-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 mb-3">
            <img
              src={isAdmin ? APP_ASSETS.adminAvatar : APP_ASSETS.staffAvatar}
              alt={user.fullName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.fullName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isAdmin ? 'Administrator' : 'Staff Officer'} · {mode === 'firebase' ? 'Firestore' : 'Sandbox'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={APP_ASSETS.collegeCrest}
              alt="College crest"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-md object-cover lg:hidden shrink-0"
            />
            <h1 className="text-base lg:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              {ROUTE_TITLES[route]}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('identify')}
              className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ScanFace className="w-4 h-4" />
              Scan Student
            </button>
          </div>
        </header>

        {mode === 'sandbox' && (
          <div className="bg-sky-50 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-900/60 px-4 sm:px-6 lg:px-8 py-2 text-xs text-[#0F2B5B] dark:text-sky-200 flex items-center justify-between gap-2">
            <span className="truncate">
              Local sandbox active
              <span className="hidden sm:inline"> · Records stay in this browser only · Sign in with Google to persist to Cloud Firestore</span>
            </span>
            <span className="font-medium whitespace-nowrap shrink-0">
              {isAdmin ? 'Admin' : 'Staff'}
            </span>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {mobileItems.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors ${
                active
                  ? 'text-[#0F2B5B] dark:text-sky-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1 leading-none">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
