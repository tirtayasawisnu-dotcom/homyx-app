# Security Specification — GuyubYuk Multi-Tenant Firestore Rules

## 1. Data Invariants

1. **Strict Multi-Tenant Isolation**: Every document inside `perumahan/{perumahanId}/...` is locked to members whose `user_mappings/{request.auth.uid}.perumahan_id == perumahanId` (or `super_admin`). Cross-tenant reads and writes are strictly rejected.
2. **PII Isolation (Split Collection)**: Sensitive resident PII (`nik`, `no_kk`, `no_hp`, `email`) is isolated in `perumahan/{perumahanId}/users_pii/{uid}` and readable ONLY by the document owner (`uid == request.auth.uid`), `ketua_rt`, `sekretaris`, or `super_admin`. `security` and `bendahara` cannot read full NIK/No. KK documents.
3. **Role-Scoped Financial Lock**: `security` cannot read `iuran_sekali_bayar`, `pembayaran_iuran`, `transaksi_kas`, or `pengajuan_surat`. `bendahara` cannot modify `pengaturan_pembayaran` (QRIS/bank account/payment link) on `perumahan/{perumahanId}`, and cannot edit or void `transaksi_kas` older than 24 hours.
4. **Privilege Escalation Guard**: Residents cannot self-assign `super_admin`, `ketua_rt`, `sekretaris`, or `bendahara` roles in `user_mappings` or `invited_warga`. Initial `ketua_rt` registration is only permitted when creating a brand-new `perumahan/{perumahanId}` and the user has no existing `user_mappings/{uid}`.
5. **Audit-Ready Soft Delete & Voiding**: Resident directory deletion uses soft-delete flags (`is_deleted: true`), and ledger/dues cancellations use `status: "dibatalkan"` with mandatory `alasan_batal`.
6. **Temporal & Transactional Integrity**: Server timestamps (`request.time`) are enforced on `created_at` / `updated_at`, and `super_admin` email bootstrapping requires `request.auth.token.email_verified == true`.
7. **Terminal State Locking**: Once `pembayaran_langganan` is `"lunas"` or `"ditolak"`, and once `pengajuan_surat` is `"disetujui"` or `"ditolak"`, state changes are locked.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Cross-Tenant Read Attack**: User from `perumahan_a` attempting to read `/perumahan/perumahan_b/transaksi_kas/k1`.
2. **Security Reading Cash Ledger**: User with `role: "security"` attempting to `get` or `list` `/perumahan/p1/transaksi_kas` or `/perumahan/p1/pembayaran_iuran`.
3. **Security/Bendahara Reading Full PII**: User with `role: "security"` or `"bendahara"` attempting to read `/perumahan/p1/users_pii/u2`.
4. **Bendahara Altering QRIS/Bank Settings**: User with `role: "bendahara"` updating `pengaturan_pembayaran` on `/perumahan/p1`.
5. **Bendahara Voiding Old Cash Entry (> 24h)**: User with `role: "bendahara"` attempting to void a `transaksi_kas` created 25 hours ago.
6. **Warga Forging Official Letter Approval**: User with `role: "warga"` updating `pengajuan_surat` status to `"disetujui"` and injecting `nomor_surat`.
7. **Warga Editing Processed Complaint**: User with `role: "warga"` updating their `laporan` after `status` changed from `"baru"` to `"diproses"`.
8. **Self-Promotion to Super Admin**: Authenticated user creating or updating `user_mappings/{uid}` with `role: "super_admin"`.
9. **Email Spoofing Attack on Super Admin**: Attacker with `email: "tirtayasawisnu@gmail.com"` and `email_verified: false` attempting to update `platform_config/billing`.
10. **Shadow Field Injection on Payment**: Warga submitting `pembayaran_iuran` with ghost field `status: "lunas"` or `verified_by: "auto"`.
11. **Void Without Reason**: Pengurus attempting to set `transaksi_kas.status = "dibatalkan"` with empty `alasan_batal`.
12. **Terminal State Bypass on Subscription**: Pengurus attempting to modify `pembayaran_langganan` after `status == "lunas"`.
13. **Security Alert & Login Telemetry Snooping**: Non-Super Admin (`warga` or `ketua_rt`) attempting to read `security_login_events` or `security_alerts`, or writing a pre-resolved `security_alerts` record (`status: "selesai"`).
14. **Cross-Tenant / Cross-User Targeted Banner Snooping**: User from `perumahan_b` or a different resident in `perumahan_a` attempting to read or list a `targeted_banners` notice scoped exclusively to `perumahan_a` or a specific affected `target_uid`.
15. **Cross-Tenant Invite Whitelist & Directory Tampering**: User from `perumahan_b` attempting to read/create/overwrite `invited_warga` belonging to `perumahan_a`, or a `warga` attempting to escalate `role` / alter `no_kk` inside `/perumahan/p1/users/{uid}`.
16. **Neighbor Payment & Official Letter Snooping**: Resident `warga` attempting to read another household's `/perumahan/p1/pembayaran_iuran` or another resident's `/perumahan/p1/pengajuan_surat` record (while `ketua_rt`/`sekretaris`/`bendahara` of `p1` may read them and `security` is blocked).
17. **Blocked Account & Revoked Session Bypass**: A user whose `security_account_controls/{uid}` has `is_blocked: true` or `revoked_after_epoch_sec > request.auth.token.auth_time` attempting to read or mutate `/perumahan/{id}`, `invited_warga`, `tagihan_iuran`, or write `security_account_controls`.
18. **Usage Telemetry Snapshot Snooping**: Non-Super Admin attempting to read or write `/usage_telemetry_snapshots/{snapshotId}`.

