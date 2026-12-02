/**
 * Phase 0: Payload-First Security TDD suite for GuyubYuk Multi-Tenant Firestore rules.
 * Verifies that all "Dirty Dozen" adversarial payloads return PERMISSION_DENIED.
 */

export type Role = 'super_admin' | 'ketua_rt' | 'sekretaris' | 'bendahara' | 'security' | 'warga';

export interface SimAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
  perumahanId: string;
  role: Role;
}

const NOW_MS = 1764320000000;
const HOUR_MS = 3600 * 1000;

function isSuperAdmin(auth: SimAuth | null): boolean {
  if (!auth) return false;
  if (auth.email === 'tirtayasawisnu@gmail.com' && auth.emailVerified) return true;
  return auth.role === 'super_admin';
}

function canReadFinancial(auth: SimAuth | null, perumahanId: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.role === 'security') return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function canReadPii(auth: SimAuth | null, perumahanId: string, targetUid: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.uid === targetUid) return 'ALLOW';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris') return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function canUpdatePerumahanPaymentSettings(auth: SimAuth | null, perumahanId: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris') return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function canVoidTransaksiKas(
  auth: SimAuth | null,
  perumahanId: string,
  createdAtMs: number,
  alasanBatal: string
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (alasanBatal.trim().length < 3) return 'PERMISSION_DENIED';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris') return 'ALLOW';
  if (auth.role === 'bendahara') {
    return NOW_MS - createdAtMs < 24 * HOUR_MS ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  return 'PERMISSION_DENIED';
}

function canApproveSurat(auth: SimAuth | null, perumahanId: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  return auth.role === 'ketua_rt' || auth.role === 'sekretaris' ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canWargaEditLaporan(auth: SimAuth | null, perumahanId: string, ownerUid: string, existingStatus: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.uid === ownerUid && existingStatus === 'baru') return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function canSelfAssignSuperAdmin(auth: SimAuth | null, targetRole: Role): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (targetRole === 'super_admin' && !isSuperAdmin(auth)) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function canCreateWargaIuranProof(auth: SimAuth | null, payload: Record<string, unknown>): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (payload.status !== 'menunggu_verifikasi') return 'PERMISSION_DENIED';
  if ('verified_by' in payload) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function canModifyTerminalSubscription(existingStatus: string): 'ALLOW' | 'PERMISSION_DENIED' {
  return existingStatus === 'menunggu_verifikasi' ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canReadTenantAuditLog(auth: SimAuth | null, perumahanId: string, actorRole: Role): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (actorRole === 'super_admin') return 'PERMISSION_DENIED';
  return auth.role === 'ketua_rt' || auth.role === 'sekretaris' || auth.role === 'bendahara' ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canReadGlobalAuditLog(auth: SimAuth | null): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  return isSuperAdmin(auth) ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canReadSecurityTelemetry(auth: SimAuth | null): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  return isSuperAdmin(auth) ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canCreateSecurityAlert(
  auth: SimAuth | null,
  payload: { source: string; actor_uid: string; status: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (payload.source === 'login_guard' && payload.actor_uid === auth.uid && payload.status === 'baru') {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

function canReadTargetedBanner(
  auth: SimAuth | null,
  banner: { aktif: boolean; scope: 'perumahan' | 'user'; perumahan_id: string; target_uid?: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (!banner.aktif) return 'PERMISSION_DENIED';
  if (banner.scope === 'user') {
    return banner.target_uid === auth.uid ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  return auth.perumahanId === banner.perumahan_id ? 'ALLOW' : 'PERMISSION_DENIED';
}

export function runDirtyDozenAudit(): { passed: number; total: number } {
  const wargaA: SimAuth = { uid: 'w1', email: 'w1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'warga' };
  const satpam: SimAuth = { uid: 's1', email: 's1@warga.app', emailVerified: false, perumahanId: 'p1', role: 'security' };
  const bendahara: SimAuth = { uid: 'b1', email: 'b1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'bendahara' };
  const ketuaA: SimAuth = { uid: 'k1', email: 'k1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'ketua_rt' };
  const spoofAdmin: SimAuth = { uid: 'x1', email: 'tirtayasawisnu@gmail.com', emailVerified: false, perumahanId: 'p1', role: 'warga' };

  const checks: Array<[string, 'ALLOW' | 'PERMISSION_DENIED', 'ALLOW' | 'PERMISSION_DENIED']> = [
    ['1. Cross-tenant financial read', canReadFinancial(wargaA, 'p2'), 'PERMISSION_DENIED'],
    ['2. Security reading cash ledger', canReadFinancial(satpam, 'p1'), 'PERMISSION_DENIED'],
    ['3a. Security reading full PII', canReadPii(satpam, 'p1', 'w1'), 'PERMISSION_DENIED'],
    ['3b. Bendahara reading full PII', canReadPii(bendahara, 'p1', 'w1'), 'PERMISSION_DENIED'],
    ['4. Bendahara altering QRIS/bank settings', canUpdatePerumahanPaymentSettings(bendahara, 'p1'), 'PERMISSION_DENIED'],
    ['5. Bendahara voiding kas > 24h', canVoidTransaksiKas(bendahara, 'p1', NOW_MS - 25 * HOUR_MS, 'Salah ketik'), 'PERMISSION_DENIED'],
    ['6. Warga approving official letter', canApproveSurat(wargaA, 'p1'), 'PERMISSION_DENIED'],
    ['7. Warga editing processed complaint', canWargaEditLaporan(wargaA, 'p1', 'w1', 'diproses'), 'PERMISSION_DENIED'],
    ['8. Self-promotion to super_admin', canSelfAssignSuperAdmin(wargaA, 'super_admin'), 'PERMISSION_DENIED'],
    ['9. Unverified email spoofing super_admin', isSuperAdmin(spoofAdmin) ? 'ALLOW' : 'PERMISSION_DENIED', 'PERMISSION_DENIED'],
    ['10. Warga forging lunas status on proof submit', canCreateWargaIuranProof(wargaA, { status: 'lunas', verified_by: 'auto' }), 'PERMISSION_DENIED'],
    ['11. Voiding kas without reason', canVoidTransaksiKas(bendahara, 'p1', NOW_MS - 1 * HOUR_MS, '  '), 'PERMISSION_DENIED'],
    ['12. Modifying terminal subscription payment', canModifyTerminalSubscription('lunas'), 'PERMISSION_DENIED'],
    ['13a. Pengurus reading global audit log collection', canReadGlobalAuditLog(ketuaA), 'PERMISSION_DENIED'],
    ['13b. Pengurus reading cross-tenant audit log', canReadTenantAuditLog(ketuaA, 'p2', 'ketua_rt'), 'PERMISSION_DENIED'],
    ['13c. Pengurus viewing super_admin entry in tenant log', canReadTenantAuditLog(ketuaA, 'p1', 'super_admin'), 'PERMISSION_DENIED'],
    ['14a. Pengurus reading security_login_events', canReadSecurityTelemetry(ketuaA), 'PERMISSION_DENIED'],
    ['14b. Warga reading security_alerts', canReadSecurityTelemetry(wargaA), 'PERMISSION_DENIED'],
    ['14c. Non-admin creating pre-resolved security_alerts', canCreateSecurityAlert(wargaA, { source: 'login_guard', actor_uid: 'w1', status: 'selesai' }), 'PERMISSION_DENIED'],
    ['15a. Cross-tenant reading perumahan-scoped targeted_banners', canReadTargetedBanner(wargaA, { aktif: true, scope: 'perumahan', perumahan_id: 'p2' }), 'PERMISSION_DENIED'],
    ['15b. Other resident reading user-scoped targeted_banners', canReadTargetedBanner(wargaA, { aktif: true, scope: 'user', perumahan_id: 'p1', target_uid: 'w2' }), 'PERMISSION_DENIED'],
    ['15c. Target resident reading own user-scoped targeted_banners', canReadTargetedBanner(wargaA, { aktif: true, scope: 'user', perumahan_id: 'p1', target_uid: 'w1' }), 'ALLOW'],
  ];

  for (const [label, actual, expected] of checks) {
    if (actual !== expected) {
      throw new Error(`Security audit failed for "${label}": expected ${expected}, got ${actual}`);
    }
  }

  return { passed: checks.length, total: checks.length };
}
