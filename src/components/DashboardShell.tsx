import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertOctagon,
  Bell,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  KeyRound,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareWarning,
  Moon,
  Receipt,
  Sun,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { HomyxLogo } from './HomyxLogo';
import { PWAInstallButton } from './PWAInstallButton';

export interface DashboardNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
  badgeTone?: 'neutral' | 'amber' | 'rose';
}

export interface DashboardNavGroup {
  id: string;
  title?: string;
  defaultOpen?: boolean;
  items: DashboardNavItem[];
}

export type DashboardNotificationCategory =
  | 'darurat'
  | 'iuran'
  | 'surat'
  | 'laporan'
  | 'pengumuman';

export interface DashboardNotificationItem {
  id: string;
  category: DashboardNotificationCategory;
  title: string;
  description: string;
  meta?: string;
  timeLabel?: string;
  timestampMs: number;
  urgent?: boolean;
  unread?: boolean;
  actionLabel?: string;
  onClick: () => void;
}

export interface DashboardNotificationCenterConfig {
  items: DashboardNotificationItem[];
  allowedCategories: DashboardNotificationCategory[];
  emptyMessage?: string;
  badgeCount?: number;
  badgeLabel?: string;
  onOpen?: () => void;
  onClose?: () => void;
  onMarkAllRead?: () => void;
  footerContent?: ReactNode;
}

interface DashboardShellProps {
  workspaceName: string;
  workspaceMeta?: string;
  userName: string;
  userRoleLabel: string;
  userSubLabel?: string;
  navGroups: DashboardNavGroup[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onSignOut: () => void;
  onOpenBugReport?: () => void;
  onOpenChangePin?: () => void;
  accountMenuExtra?: ReactNode;
  alertAction?: {
    count: number;
    tone: 'amber' | 'rose';
    label: string;
    onClick: () => void;
  };
  notificationCenter?: DashboardNotificationCenterConfig;
  topNotices?: ReactNode;
  pageSubtitle?: string;
  children: ReactNode;
}

function getUserInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function DashboardShell({
  workspaceName,
  workspaceMeta,
  userName,
  userRoleLabel,
  userSubLabel,
  navGroups,
  activeTabId,
  onSelectTab,
  onSignOut,
  onOpenBugReport,
  onOpenChangePin,
  accountMenuExtra,
  alertAction,
  notificationCenter,
  topNotices,
  pageSubtitle,
  children,
}: DashboardShellProps) {
  const { isDark, toggleTheme } = useTheme();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'semua' | DashboardNotificationCategory>('semua');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);

  const allItems = navGroups.flatMap((g) => g.items);
  const activeItem = allItems.find((item) => item.id === activeTabId) || allItems[0];

  useEffect(() => {
    if (!accountMenuOpen && !notifMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        accountMenuOpen &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
      if (
        notifMenuOpen &&
        notifMenuRef.current &&
        !notifMenuRef.current.contains(event.target as Node)
      ) {
        setNotifMenuOpen(false);
        notificationCenter?.onClose?.();
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
        if (notifMenuOpen) {
          setNotifMenuOpen(false);
          notificationCenter?.onClose?.();
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [accountMenuOpen, notifMenuOpen, notificationCenter]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [mobileDrawerOpen]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleSelectNav = (id: string) => {
    onSelectTab(id);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNav = () => (
    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {/* Compact Workspace Context Card */}
      <div className="px-3.5 py-3 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 space-y-0.5">
        <p
          className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
          title={workspaceName}
        >
          {workspaceName}
        </p>
        {workspaceMeta && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {workspaceMeta}
          </p>
        )}
        <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 pt-0.5 truncate">
          {userName} · {userRoleLabel}
        </p>
      </div>

      {/* Grouped Navigation Sections */}
      <div className="space-y-4">
        {navGroups
          .filter((group) => group.items.length > 0)
          .map((group) => {
            const isCollapsible = Boolean(group.title);
            const hasActiveChild = group.items.some((i) => i.id === activeTabId);
            const isCollapsed = isCollapsible && !hasActiveChild && Boolean(collapsedGroups[group.id]);

            return (
              <div key={group.id} className="space-y-1">
                {group.title && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isCollapsed}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="truncate">{group.title}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                    />
                  </button>
                )}

                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeTabId === item.id;
                      const showCount = typeof item.badgeCount === 'number' && item.badgeCount > 0;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectNav(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full min-h-[40px] flex items-center justify-between gap-2.5 px-3 py-2 text-[13px] rounded-xl transition-colors cursor-pointer text-left ${
                            active
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/90 dark:ring-slate-700/80'
                              : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-white/75 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                active
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {showCount && (
                            <span
                              className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                                item.badgeTone === 'rose'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : item.badgeTone === 'amber'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {item.badgeCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );

  const renderSidebarFooter = () => (
    <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 shrink-0">
      <PWAInstallButton variant="sidebar" />
      {onOpenBugReport && (
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            onOpenBugReport();
          }}
          className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white rounded-xl transition-colors cursor-pointer text-left"
        >
          <Bug className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <span className="truncate">Beri masukan / Lapor Bug</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-[#047857] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col print:bg-white print:text-slate-900">
      {/* Top Emerald Command Bar — seamlessly matches Android TWA theme-color (#047857) */}
      <header className="sticky top-0 z-30 h-14 px-3 sm:px-5 bg-[#047857] dark:bg-slate-950 text-white flex items-center justify-between gap-3 shrink-0 no-print">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Buka menu navigasi"
            className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 inline-flex items-center justify-center rounded-xl text-white/90 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <HomyxLogo
            variant="dark"
            size={26}
            wordmarkClassName="text-base sm:text-lg font-bold tracking-tight text-white"
          />

          <span aria-hidden="true" className="hidden md:inline text-white/35">
            /
          </span>
          <span className="hidden md:inline text-xs font-medium text-emerald-50/90 truncate max-w-[260px]">
            {workspaceName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {notificationCenter &&
            (() => {
              const allNotifs = notificationCenter.items;
              const totalCount = allNotifs.length;
              const urgentCount = allNotifs.filter((n) => n.urgent || n.category === 'darurat').length;
              const filteredNotifs =
                notifFilter === 'semua'
                  ? allNotifs
                  : allNotifs.filter((n) => n.category === notifFilter);

              const categoryMeta: Record<
                DashboardNotificationCategory,
                {
                  label: string;
                  icon: LucideIcon;
                  badgeClass: string;
                  iconWrapClass: string;
                }
              > = {
                darurat: {
                  label: 'Darurat SOS',
                  icon: AlertOctagon,
                  badgeClass:
                    'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
                  iconWrapClass:
                    'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-400',
                },
                iuran: {
                  label: 'Iuran',
                  icon: Receipt,
                  badgeClass:
                    'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
                  iconWrapClass:
                    'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400',
                },
                surat: {
                  label: 'Surat',
                  icon: FileText,
                  badgeClass:
                    'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
                  iconWrapClass:
                    'bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-400',
                },
                laporan: {
                  label: 'Laporan',
                  icon: MessageSquareWarning,
                  badgeClass:
                    'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
                  iconWrapClass:
                    'bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-400',
                },
                pengumuman: {
                  label: 'Pengumuman',
                  icon: Megaphone,
                  badgeClass:
                    'bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800',
                  iconWrapClass:
                    'bg-teal-100 dark:bg-teal-950/80 text-teal-700 dark:text-teal-400',
                },
              };

              const displayBadgeCount =
                typeof notificationCenter.badgeCount === 'number'
                  ? notificationCenter.badgeCount
                  : totalCount;
              const badgeSuffix = notificationCenter.badgeLabel || 'Menunggu';

              const closeNotifMenu = () => {
                setNotifMenuOpen(false);
                notificationCenter.onClose?.();
              };

              return (
                <div className="relative" ref={notifMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setNotifMenuOpen((prev) => {
                        const next = !prev;
                        if (next) {
                          notificationCenter.onOpen?.();
                        } else {
                          notificationCenter.onClose?.();
                        }
                        return next;
                      });
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={notifMenuOpen}
                    aria-label={
                      displayBadgeCount > 0
                        ? `Pusat Notifikasi (${displayBadgeCount} ${badgeSuffix.toLowerCase()})`
                        : 'Pusat Notifikasi'
                    }
                    title="Pusat Notifikasi"
                    className={`relative min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl transition-colors cursor-pointer shrink-0 ${
                      urgentCount > 0
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-white/12 hover:bg-white/20 text-white'
                    }`}
                  >
                    <Bell className="w-4 h-4 shrink-0" />
                    {displayBadgeCount > 0 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                          urgentCount > 0
                            ? 'bg-white text-rose-700'
                            : 'bg-amber-400 text-slate-950'
                        }`}
                      >
                        {displayBadgeCount > 99 ? '99+' : displayBadgeCount}
                      </span>
                    )}
                  </button>

                  {notifMenuOpen && (
                    <div
                      role="dialog"
                      aria-label="Pusat Notifikasi Dashboard"
                      className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[400px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 z-50 overflow-hidden"
                    >
                      {/* Popover Header */}
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-900">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                              Pusat Notifikasi
                            </h3>
                            {displayBadgeCount > 0 && (
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded ${
                                  urgentCount > 0
                                    ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {displayBadgeCount} {badgeSuffix}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            Khusus lingkungan {workspaceName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {notificationCenter.onMarkAllRead && displayBadgeCount > 0 && (
                            <button
                              type="button"
                              onClick={() => notificationCenter.onMarkAllRead?.()}
                              className="px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg cursor-pointer"
                            >
                              Tandai dibaca
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={closeNotifMenu}
                            aria-label="Tutup notifikasi"
                            className="p-1.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Category Filter Strip */}
                      {notificationCenter.allowedCategories.length > 1 && (
                        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto bg-white dark:bg-slate-900">
                          <button
                            type="button"
                            onClick={() => setNotifFilter('semua')}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                              notifFilter === 'semua'
                                ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            Semua ({totalCount})
                          </button>
                          {notificationCenter.allowedCategories.map((cat) => {
                            const catCount = allNotifs.filter((n) => n.category === cat).length;
                            const isActive = notifFilter === cat;
                            const labelMap: Record<DashboardNotificationCategory, string> = {
                              darurat: 'Darurat',
                              iuran: 'Iuran',
                              surat: 'Surat',
                              laporan: 'Laporan',
                              pengumuman: 'Pengumuman',
                            };
                            return (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => setNotifFilter(cat)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                                  isActive
                                    ? cat === 'darurat'
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-slate-900 dark:bg-emerald-700 text-white'
                                    : cat === 'darurat' && catCount > 0
                                    ? 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                              >
                                {labelMap[cat]}
                                {catCount > 0 ? ` (${catCount})` : ''}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Notification Items List */}
                      <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredNotifs.length === 0 ? (
                          <div className="px-5 py-8 text-center space-y-2">
                            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              Semua Beres
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {notificationCenter.emptyMessage ||
                                'Tidak ada notifikasi yang perlu ditindaklanjuti saat ini.'}
                            </p>
                          </div>
                        ) : (
                          filteredNotifs.map((item) => {
                            const meta = categoryMeta[item.category];
                            const CatIcon = meta.icon;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  closeNotifMenu();
                                  item.onClick();
                                }}
                                className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                                  item.urgent
                                    ? 'bg-rose-50/70 dark:bg-rose-950/35 hover:bg-rose-100/70 dark:hover:bg-rose-950/60'
                                    : item.unread
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/25 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                }`}
                              >
                                <span
                                  className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${meta.iconWrapClass}`}
                                >
                                  <CatIcon className="w-4 h-4" />
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded border ${meta.badgeClass}`}
                                      >
                                        {meta.label}
                                      </span>
                                      {item.unread && (
                                        <span
                                          className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"
                                          aria-label="Baru"
                                        />
                                      )}
                                    </div>
                                    {item.timeLabel && (
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                        {item.timeLabel}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 break-words">
                                    {item.description}
                                  </p>
                                  <div className="flex items-center justify-between gap-2 pt-0.5">
                                    {item.meta ? (
                                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                        {item.meta}
                                      </span>
                                    ) : (
                                      <span />
                                    )}
                                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                      <span>{item.actionLabel || 'Lihat'}</span>
                                      <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </div>
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>

                      {notificationCenter.footerContent && (
                        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                          {notificationCenter.footerContent}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

          {!notificationCenter && alertAction && alertAction.count > 0 && (
            <button
              type="button"
              onClick={alertAction.onClick}
              title={alertAction.label}
              aria-label={`${alertAction.label} (${alertAction.count})`}
              className="relative min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span
                className={`text-[11px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                  alertAction.tone === 'rose'
                    ? 'bg-rose-500 text-white'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {alertAction.count}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            title={isDark ? 'Mode Terang' : 'Mode Gelap'}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-amber-300" />
            ) : (
              <Moon className="w-4 h-4 text-emerald-50" />
            )}
          </button>

          {/* Account Menu Dropdown */}
          <div className="relative" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => {
                setNotifMenuOpen(false);
                setAccountMenuOpen((prev) => !prev);
              }}
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              aria-label="Menu akun pengguna"
              className="min-h-[40px] inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-white/12 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            >
              <span className="w-7 h-7 rounded-lg bg-white text-[#047857] dark:bg-emerald-500/20 dark:text-emerald-200 text-xs font-bold inline-flex items-center justify-center shrink-0">
                {getUserInitials(userName)}
              </span>
              <span className="hidden sm:inline text-xs font-medium text-white max-w-[140px] truncate">
                {userName}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-white/80 shrink-0 transition-transform duration-150 ${
                  accountMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 text-slate-900 dark:text-slate-100 z-50"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {userName}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {userRoleLabel}
                    {userSubLabel ? ` · ${userSubLabel}` : ''}
                  </p>
                </div>

                {accountMenuExtra && (
                  <div className="px-2 pt-2 pb-1 border-b border-slate-100 dark:border-slate-800">
                    {accountMenuExtra}
                  </div>
                )}

                <div className="p-1.5 space-y-0.5">
                  {onOpenChangePin && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenChangePin();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer text-left"
                    >
                      <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>Ganti PIN Akun</span>
                    </button>
                  )}

                  {onOpenBugReport && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenBugReport();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer text-left"
                    >
                      <Bug className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>Beri Masukan / Lapor Bug</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      toggleTheme();
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer text-left"
                  >
                    {isDark ? (
                      <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Moon className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                    <span>{isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap'}</span>
                  </button>
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer text-left"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>Keluar Akun</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Rounded Framed SaaS Workspace Shell */}
      <div className="flex-1 flex flex-col lg:px-2 lg:pb-2 min-w-0 print:p-0">
        <div className="flex-1 flex min-w-0 bg-white dark:bg-slate-950 rounded-t-2xl lg:rounded-2xl border-t lg:border border-emerald-900/15 dark:border-slate-800 shadow-sm overflow-x-clip print:rounded-none print:border-0 print:shadow-none">
          {/* Desktop Left Sidebar — Soft Neutral Gray Canvas (Hostinger style) */}
          <aside className="hidden lg:flex lg:w-[252px] lg:shrink-0 lg:flex-col lg:sticky lg:top-14 lg:h-[calc(100dvh-64px)] bg-[#F4F5F7] dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 lg:rounded-l-2xl no-print">
            {renderSidebarNav()}
            {renderSidebarFooter()}
          </aside>

          {/* Main Workspace Canvas */}
          <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-slate-950 lg:rounded-r-2xl pb-24 lg:pb-8 print:pb-0 print:rounded-none">
            {/* Mobile Horizontal Quick-Switch Nav Strip (non-sticky so sticky cap stays <= 10%) */}
            <nav
              aria-label="Navigasi Cepat Mobile"
              className="lg:hidden bg-[#F4F5F7] dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-3 overflow-x-auto no-print"
            >
              <div className="flex items-center gap-1.5 py-2">
                {allItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTabId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs rounded-xl whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                          : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-white/70 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <span>{item.label}</span>
                      {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                          ({item.badgeCount})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Banners / SOS / Offline Notices */}
            {topNotices}

            {/* Main Viewport Container */}
            <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-7 lg:px-8 py-5 sm:py-7 min-w-0 space-y-5">
              {/* Crisp Workspace Page Header */}
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 pb-3 border-b border-slate-200/80 dark:border-slate-800/90 no-print">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  {activeItem?.label || 'Beranda'}
                </h1>
                {pageSubtitle && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {pageSubtitle}
                  </p>
                )}
              </div>

              {children}
            </main>
          </div>
        </div>
      </div>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#F4F5F7] dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl">
            <div className="h-14 px-4 bg-[#047857] dark:bg-slate-950 text-white flex items-center justify-between gap-2 shrink-0">
              <HomyxLogo
                variant="dark"
                size={24}
                wordmarkClassName="text-base font-bold tracking-tight text-white"
              />
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu"
                className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav()}
            {renderSidebarFooter()}
          </div>
        </div>
      )}
    </div>
  );
}
