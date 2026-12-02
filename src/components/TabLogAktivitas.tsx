import { useMemo, useState } from 'react';
import { Download, History, Search, ShieldCheck } from 'lucide-react';
import type { AuditCategory, LogAktivitasAdmin, UserRole } from '../types/guyub';
import { exportToCsv, formatDateTimeId } from '../utils/imageCompressor';

interface TabLogAktivitasProps {
  perumahanId: string;
  namaPerumahan: string;
  role: UserRole;
  logs: LogAktivitasAdmin[];
}

const AUDIT_CATEGORIES: Array<'Semua' | AuditCategory> = [
  'Semua',
  'Kelola Konten (CMS)',
  'Tagihan & Iuran',
  'Keuangan Kas',
  'Data Warga',
  'Pengaturan & Backup',
  'Surat & Pengumuman',
  'Lainnya',
];

function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ketua_rt':
      return 'Ketua RT';
    case 'sekretaris':
      return 'Sekretaris';
    case 'bendahara':
      return 'Bendahara';
    case 'pengurus':
      return 'Pengurus';
    case 'super_admin':
      return 'Super Admin';
    case 'security':
    case 'satpam':
      return 'Satpam / Security';
    default:
      return 'Warga';
  }
}

export function TabLogAktivitas({
  perumahanId,
  namaPerumahan,
  role,
  logs,
}: TabLogAktivitasProps) {
  const isPengurus =
    role === 'super_admin' ||
    role === 'ketua_rt' ||
    role === 'sekretaris' ||
    role === 'bendahara' ||
    role === 'pengurus';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | AuditCategory>('Semua');

  const scopedLogs = useMemo(() => {
    if (role === 'super_admin') return logs;
    return logs.filter(
      (log) =>
        (!log.perumahan_id || log.perumahan_id === perumahanId) &&
        log.actor_role !== 'super_admin'
    );
  }, [logs, role, perumahanId]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedLogs.filter((log) => {
      if (categoryFilter !== 'Semua' && log.kategori !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${log.actor_nama} ${log.actor_email || ''} ${log.jenis_aktivitas} ${log.kategori} ${log.detail} ${log.target_info || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedLogs, search, categoryFilter]);

  const stats = useMemo(() => {
    let iuranDanKas = 0;
    let backupDanPengaturan = 0;
    let wargaDanSurat = 0;
    for (const log of scopedLogs) {
      if (log.kategori === 'Tagihan & Iuran' || log.kategori === 'Keuangan Kas') {
        iuranDanKas++;
      } else if (log.kategori === 'Pengaturan & Backup') {
        backupDanPengaturan++;
      } else {
        wargaDanSurat++;
      }
    }
    return { iuranDanKas, backupDanPengaturan, wargaDanSurat };
  }, [scopedLogs]);

  if (!isPengurus) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/80 rounded-xl p-8 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Akses Terbatas Pengurus</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Halaman Log Aktivitas Admin hanya dapat diakses oleh Super Admin & Pengurus (Ketua RT, Sekretaris, dan Bendahara).
        </p>
      </div>
    );
  }

  const handleExportCsv = () => {
    exportToCsv(
      `log_aktivitas_admin_${perumahanId}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Waktu Kejadian', 'Nama Pengurus', 'Email Akun', 'Jabatan', 'Kategori', 'Jenis Aktivitas', 'Target', 'Detail Perubahan'],
      filteredLogs.map((l) => [
        formatDateTimeId(l.created_at),
        l.actor_nama,
        l.actor_email || '-',
        formatRoleLabel(l.actor_role),
        l.kategori,
        l.jenis_aktivitas,
        l.target_info || '-',
        l.detail,
      ])
    );
  };

  return (
    <div className="space-y-6 pb-16 sm:pb-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            <span>Log Aktivitas Admin (Audit Trail)</span>
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Rekam jejak otomatis aktivitas pengurus di{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{namaPerumahan}</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredLogs.length === 0}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer self-stretch sm:self-start md:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Log CSV</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Aktivitas Tercatat</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scopedLogs.length}
          </p>
        </div>
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Perubahan Tagihan, Iuran & Kas</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {stats.iuranDanKas}
          </p>
        </div>
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pengaturan, Backup & Data Warga</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.backupDanPengaturan + stats.wargaDanSurat}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'Semua' | AuditCategory)}
          className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[42px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          {AUDIT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat === 'Semua' ? 'Semua Kategori Aktivitas' : cat}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pengurus, jenis aktivitas, atau keterangan..."
            className="w-full min-h-[44px] sm:min-h-[42px] pl-9 pr-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Mobile Card List (readable without horizontal scrolling) */}
      <div className="md:hidden space-y-3">
        {filteredLogs.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada log aktivitas admin yang sesuai filter.
          </div>
        ) : (
          filteredLogs.map((log) => (
            <div
              key={log.id}
              className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded">
                  {log.kategori}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {formatDateTimeId(log.created_at)}
                </span>
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {log.jenis_aktivitas}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Oleh <span className="font-semibold text-slate-800 dark:text-slate-200">{log.actor_nama}</span>{' '}
                  (<span className="text-emerald-700 dark:text-emerald-400 font-medium">{formatRoleLabel(log.actor_role)}</span>)
                  {log.actor_email ? ` · ${log.actor_email}` : ''}
                </p>
              </div>

              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                {log.detail}
              </p>

              {log.target_info && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono break-all bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded border border-slate-200/70 dark:border-slate-700/70">
                  Target: {log.target_info}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Immutable Audit Trail Table */}
      <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-semibold">Waktu Kejadian</th>
              <th className="py-3 px-4 font-semibold">Akun Pengurus</th>
              <th className="py-3 px-4 font-semibold">Kategori & Jenis Aktivitas</th>
              <th className="py-3 px-4 font-semibold">Detail Perubahan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  Belum ada log aktivitas admin yang sesuai filter.
                </td>
              </tr>
            ) : (
              filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatDateTimeId(log.created_at)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{log.actor_nama}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        {formatRoleLabel(log.actor_role)}
                      </span>
                      {log.actor_email ? ` · ${log.actor_email}` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded">
                      {log.kategori}
                    </span>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 mt-1">{log.jenis_aktivitas}</p>
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-200 min-w-[260px]">
                    <p className="text-sm">{log.detail}</p>
                    {log.target_info && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                        Target: {log.target_info}
                      </p>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
