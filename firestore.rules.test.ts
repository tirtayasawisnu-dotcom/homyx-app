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

function canReadInvitedWarga(
  auth: SimAuth | null,
  invite: { perumahan_id: string; email?: string; no_hp?: string; activated_uid?: string; status: 'pending' | 'active' }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (
    auth.perumahanId === invite.perumahan_id &&
    (auth.role === 'ketua_rt' || auth.role === 'sekretaris' || auth.role === 'bendahara')
  ) {
    return 'ALLOW';
  }
  if (invite.activated_uid && invite.activated_uid === auth.uid) return 'ALLOW';
  if (invite.status === 'pending' && invite.email && invite.email === auth.email.toLowerCase()) {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

function canResidentTamperDirectory(
  auth: SimAuth | null,
  targetUid: string,
  oldRole: Role,
  newRole: Role,
  oldNoKk: string,
  newNoKk: string
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || auth.uid !== targetUid) return 'PERMISSION_DENIED';
  if (oldRole !== newRole) return 'PERMISSION_DENIED';
  if (oldNoKk && newNoKk !== oldNoKk) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function canReadPembayaranIuran(
  auth: (SimAuth & { noKk?: string }) | null,
  perumahanId: string,
  doc: { uid_warga?: string; no_kk?: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.role === 'security') return 'PERMISSION_DENIED';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris' || auth.role === 'bendahara') {
    return 'ALLOW';
  }
  if (doc.uid_warga === auth.uid) return 'ALLOW';
  if (auth.noKk && doc.no_kk && doc.no_kk === auth.noKk) return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function canReadPengajuanSurat(
  auth: SimAuth | null,
  perumahanId: string,
  doc: { pemohon_uid: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.role === 'security') return 'PERMISSION_DENIED';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris') {
    return 'ALLOW';
  }
  return doc.pemohon_uid === auth.uid ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canCreateUserMapping(
  auth: SimAuth | null,
  targetUid: string,
  payload: { perumahan_id: string; role: Role; invite_id?: string },
  ctx: {
    perumahanAlreadyExists: boolean;
    createsTrialPerumahanInBatch: boolean;
    invite?: {
      id: string;
      perumahan_id: string;
      role: Role;
      ownerMatches: boolean;
      is_deleted: boolean;
      activated_uid?: string;
    };
  }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.uid !== targetUid || payload.role === 'super_admin') return 'PERMISSION_DENIED';
  if (
    payload.role === 'ketua_rt' &&
    !ctx.perumahanAlreadyExists &&
    ctx.createsTrialPerumahanInBatch
  ) {
    return 'ALLOW';
  }
  if (
    payload.invite_id &&
    ctx.invite &&
    ctx.invite.id === payload.invite_id &&
    ctx.invite.ownerMatches &&
    (!ctx.invite.is_deleted || ctx.invite.activated_uid === auth.uid) &&
    ctx.invite.perumahan_id === payload.perumahan_id &&
    ctx.invite.role === payload.role
  ) {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

function canReadTagihanIuran(
  auth: (SimAuth & { noKk?: string }) | null,
  doc: { perumahan_id: string; uid_warga?: string; warga_id: string; no_kk?: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== doc.perumahan_id) return 'PERMISSION_DENIED';
  if (auth.role === 'security') return 'PERMISSION_DENIED';
  if (auth.role === 'ketua_rt' || auth.role === 'sekretaris' || auth.role === 'bendahara') {
    return 'ALLOW';
  }
  if (doc.uid_warga === auth.uid || doc.warga_id === auth.uid) return 'ALLOW';
  if (auth.noKk && doc.no_kk && doc.no_kk === auth.noKk) return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function canWargaUpdateTagihanIuran(
  auth: (SimAuth & { noKk?: string }) | null,
  existing: { perumahan_id: string; uid_warga?: string; warga_id: string; no_kk?: string; nominal: number; status: string },
  incoming: { uid_warga?: string; nominal: number; status: string; verified_by?: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (canReadTagihanIuran(auth, existing) !== 'ALLOW') return 'PERMISSION_DENIED';
  if (!auth || auth.role !== 'warga') return 'PERMISSION_DENIED';
  if (incoming.uid_warga !== auth.uid) return 'PERMISSION_DENIED';
  if (incoming.nominal !== existing.nominal) return 'PERMISSION_DENIED';
  if (!['belum_bayar', 'ditolak', 'dibatalkan', 'menunggu_verifikasi'].includes(existing.status)) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.status !== 'menunggu_verifikasi' || incoming.verified_by !== undefined) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function canMutateInvitedWarga(auth: SimAuth | null, perumahanId: string): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  return auth.role === 'ketua_rt' || auth.role === 'sekretaris' ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canAccessTemplateSurat(
  auth: SimAuth | null,
  perumahanId: string,
  op: 'read' | 'write'
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.perumahanId !== perumahanId) return 'PERMISSION_DENIED';
  if (auth.role === 'security') return 'PERMISSION_DENIED';
  if (op === 'write') {
    return auth.role === 'ketua_rt' || auth.role === 'sekretaris' ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function canBypassAccountControl(
  auth: (SimAuth & { authTimeSec?: number }) | null,
  control?: { is_blocked: boolean; revoked_after_epoch_sec: number }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (!control) return 'ALLOW';
  if (control.is_blocked) return 'PERMISSION_DENIED';
  if (control.revoked_after_epoch_sec > 0 && (auth.authTimeSec ?? 0) < control.revoked_after_epoch_sec) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function canMutateAccountControl(auth: SimAuth | null): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  return isSuperAdmin(auth) ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canPurgeResidentSubmissions(
  auth: SimAuth | null,
  perumahanId: string,
  targetCollection: 'laporan' | 'pengajuan_surat' | 'sinyal_darurat'
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (targetCollection === 'sinyal_darurat') return 'PERMISSION_DENIED';
  if (auth.perumahanId === perumahanId && (auth.role === 'ketua_rt' || auth.role === 'sekretaris') && targetCollection === 'laporan') {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

function canClaimVersionedPhoneInvite(
  authVersion: number,
  invitePinVersion?: number
): 'ALLOW' | 'PERMISSION_DENIED' {
  const required = invitePinVersion ?? 1;
  return authVersion === required ? 'ALLOW' : 'PERMISSION_DENIED';
}

function canMutatePhoneAuthVersion(
  auth: SimAuth | null,
  targetPerumahanId: string,
  existingPerumahanId?: string
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth) return 'PERMISSION_DENIED';
  if (isSuperAdmin(auth)) return 'ALLOW';
  if (auth.role !== 'ketua_rt' && auth.role !== 'sekretaris') return 'PERMISSION_DENIED';
  if (auth.perumahanId !== targetPerumahanId) return 'PERMISSION_DENIED';
  if (existingPerumahanId && existingPerumahanId !== targetPerumahanId) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

export function runDirtyDozenAudit(): { passed: number; total: number } {
  const wargaA: SimAuth = { uid: 'w1', email: 'w1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'warga' };
  const satpam: SimAuth = { uid: 's1', email: 's1@warga.app', emailVerified: false, perumahanId: 'p1', role: 'security' };
  const bendahara: SimAuth = { uid: 'b1', email: 'b1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'bendahara' };
  const ketuaA: SimAuth = { uid: 'k1', email: 'k1@gmail.com', emailVerified: true, perumahanId: 'p1', role: 'ketua_rt' };
  const superAdmin: SimAuth = { uid: 'sa1', email: 'tirtayasawisnu@gmail.com', emailVerified: true, perumahanId: 'global_admin', role: 'super_admin' };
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
    ['16a. Cross-tenant pengurus reading other perumahan invited_warga', canReadInvitedWarga(ketuaA, { perumahan_id: 'p2', email: 'w2@gmail.com', status: 'pending' }), 'PERMISSION_DENIED'],
    ['16b. Resident tampering role or no_kk in users directory', canResidentTamperDirectory(wargaA, 'w1', 'warga', 'warga', '32750101', '32750999'), 'PERMISSION_DENIED'],
    ['16c. Warga reading neighbor household pembayaran_iuran', canReadPembayaranIuran({ ...wargaA, noKk: '32750101' }, 'p1', { uid_warga: 'w2', no_kk: '32750999' }), 'PERMISSION_DENIED'],
    ['16d. Warga reading own household pembayaran_iuran by no_kk', canReadPembayaranIuran({ ...wargaA, noKk: '32750101' }, 'p1', { uid_warga: 'kk_32750101', no_kk: '32750101' }), 'ALLOW'],
    ['16e. Warga reading another resident pengajuan_surat', canReadPengajuanSurat(wargaA, 'p1', { pemohon_uid: 'w2' }), 'PERMISSION_DENIED'],
    ['16f. Pengurus reading resident pengajuan_surat in same perumahan', canReadPengajuanSurat(ketuaA, 'p1', { pemohon_uid: 'w2' }), 'ALLOW'],
    ['16g. Security reading pengajuan_surat in same perumahan', canReadPengajuanSurat(satpam, 'p1', { pemohon_uid: 'w1' }), 'PERMISSION_DENIED'],
    ['17a. Blocked resident accessing tenant resources', canBypassAccountControl({ ...wargaA, authTimeSec: 2000 }, { is_blocked: true, revoked_after_epoch_sec: 1000 }), 'PERMISSION_DENIED'],
    ['17b. Revoked session (older auth_time) accessing tenant resources', canBypassAccountControl({ ...wargaA, authTimeSec: 1500 }, { is_blocked: false, revoked_after_epoch_sec: 1800 }), 'PERMISSION_DENIED'],
    ['17c. Freshly re-authenticated session after revocation accessing tenant resources', canBypassAccountControl({ ...wargaA, authTimeSec: 2100 }, { is_blocked: false, revoked_after_epoch_sec: 1800 }), 'ALLOW'],
    ['17d. Non-Super Admin modifying security_account_controls', canMutateAccountControl(ketuaA), 'PERMISSION_DENIED'],
    ['18a. Non-Super Admin reading usage_telemetry_snapshots', canReadSecurityTelemetry(ketuaA), 'PERMISSION_DENIED'],
    ['19a. Non-Super Admin deleting SOS alert during purge', canPurgeResidentSubmissions(ketuaA, 'p1', 'sinyal_darurat'), 'PERMISSION_DENIED'],
    ['19b. Pengurus deleting pengajuan_surat directly', canPurgeResidentSubmissions(ketuaA, 'p1', 'pengajuan_surat'), 'PERMISSION_DENIED'],
    ['19c. Super Admin purging resident submissions', canPurgeResidentSubmissions(superAdmin, 'p1', 'sinyal_darurat'), 'ALLOW'],
    ['20a. Stale phone PIN version (v1) re-claiming reset invite (v2)', canClaimVersionedPhoneInvite(1, 2), 'PERMISSION_DENIED'],
    ['20b. Fresh phone PIN version (v2) claiming reset invite (v2)', canClaimVersionedPhoneInvite(2, 2), 'ALLOW'],
    ['20c. Cross-tenant pengurus tampering phone_auth_version', canMutatePhoneAuthVersion(ketuaA, 'p2', 'p2'), 'PERMISSION_DENIED'],
    ['20d. Bendahara tampering phone_auth_version', canMutatePhoneAuthVersion(bendahara, 'p1', 'p1'), 'PERMISSION_DENIED'],
    ['20e. Pimpinan resetting resident phone_auth_version in own perumahan', canMutatePhoneAuthVersion(ketuaA, 'p1', 'p1'), 'ALLOW'],
    ['21a. Uninvited attacker forging ketua_rt mapping on existing perumahan', canCreateUserMapping(wargaA, 'w1', { perumahan_id: 'p2', role: 'ketua_rt' }, { perumahanAlreadyExists: true, createsTrialPerumahanInBatch: false }), 'PERMISSION_DENIED'],
    ['21b. Invited resident elevating role to ketua_rt during mapping create', canCreateUserMapping(wargaA, 'w1', { perumahan_id: 'p1', role: 'ketua_rt', invite_id: 'inv1' }, { perumahanAlreadyExists: true, createsTrialPerumahanInBatch: false, invite: { id: 'inv1', perumahan_id: 'p1', role: 'warga', ownerMatches: true, is_deleted: false } }), 'PERMISSION_DENIED'],
    ['21c. Verified invited resident creating matching user_mapping', canCreateUserMapping(wargaA, 'w1', { perumahan_id: 'p1', role: 'warga', invite_id: 'inv1' }, { perumahanAlreadyExists: true, createsTrialPerumahanInBatch: false, invite: { id: 'inv1', perumahan_id: 'p1', role: 'warga', ownerMatches: true, is_deleted: false } }), 'ALLOW'],
    ['21d. New Ketua RT registering brand-new trial perumahan in batch', canCreateUserMapping(ketuaA, 'k1', { perumahan_id: 'p_new', role: 'ketua_rt' }, { perumahanAlreadyExists: false, createsTrialPerumahanInBatch: true }), 'ALLOW'],
    ['22a. Warga reading neighbor household tagihan_iuran', canReadTagihanIuran({ ...wargaA, noKk: '32750101' }, { perumahan_id: 'p1', warga_id: '32750999', no_kk: '32750999' }), 'PERMISSION_DENIED'],
    ['22b. Warga reading own household tagihan_iuran by no_kk', canReadTagihanIuran({ ...wargaA, noKk: '32750101' }, { perumahan_id: 'p1', warga_id: '32750101', no_kk: '32750101' }), 'ALLOW'],
    ['22c. Security reading tagihan_iuran in own perumahan', canReadTagihanIuran(satpam, { perumahan_id: 'p1', warga_id: '32750101', no_kk: '32750101' }), 'PERMISSION_DENIED'],
    ['22d. Warga tampering nominal on own tagihan_iuran', canWargaUpdateTagihanIuran({ ...wargaA, noKk: '32750101' }, { perumahan_id: 'p1', warga_id: '32750101', no_kk: '32750101', nominal: 125000, status: 'belum_bayar' }, { uid_warga: 'w1', nominal: 1000, status: 'menunggu_verifikasi' }), 'PERMISSION_DENIED'],
    ['22e. Warga submitting valid proof on own tagihan_iuran with unchanged nominal', canWargaUpdateTagihanIuran({ ...wargaA, noKk: '32750101' }, { perumahan_id: 'p1', warga_id: '32750101', no_kk: '32750101', nominal: 125000, status: 'belum_bayar' }, { uid_warga: 'w1', nominal: 125000, status: 'menunggu_verifikasi' }), 'ALLOW'],
    ['23a. Bendahara reading another resident pengajuan_surat (KTP/NIK)', canReadPengajuanSurat(bendahara, 'p1', { pemohon_uid: 'w1' }), 'PERMISSION_DENIED'],
    ['23b. Bendahara reading own pengajuan_surat', canReadPengajuanSurat(bendahara, 'p1', { pemohon_uid: 'b1' }), 'ALLOW'],
    ['23c. Bendahara mutating invited_warga whitelist', canMutateInvitedWarga(bendahara, 'p1'), 'PERMISSION_DENIED'],
    ['23d. Pimpinan mutating invited_warga whitelist in own perumahan', canMutateInvitedWarga(ketuaA, 'p1'), 'ALLOW'],
    ['24a. Security reading template_surat', canAccessTemplateSurat(satpam, 'p1', 'read'), 'PERMISSION_DENIED'],
    ['24b. Bendahara writing template_surat', canAccessTemplateSurat(bendahara, 'p1', 'write'), 'PERMISSION_DENIED'],
    ['24c. Pimpinan writing template_surat in own perumahan', canAccessTemplateSurat(ketuaA, 'p1', 'write'), 'ALLOW'],
  ];

  for (const [label, actual, expected] of checks) {
    if (actual !== expected) {
      throw new Error(`Security audit failed for "${label}": expected ${expected}, got ${actual}`);
    }
  }

  return { passed: checks.length, total: checks.length };
}
