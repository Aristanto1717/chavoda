# Chavoda

**Chavoda — Chat Voice Dating**

Chavoda adalah aplikasi obrolan suara sosial dengan masuk menggunakan Google dan fondasi dompet internal. Phase 1 membangun identitas, inisialisasi profil, catatan dompet, API terotentikasi di backend, dan kontrol akses finansial Firestore.

UI aplikasi yang aktif dan diluncurkan adalah Next.js di `frontend/`. Berkas `docs/legacy/ui-preview.html` hanya merupakan preview statis lama dan tidak digunakan oleh proses build atau deployment.

## Status Phase 1

- **Frontend:** Next.js 16 App Router, TypeScript, Tailwind CSS, dan Firebase Authentication dengan masuk menggunakan Google.
- **Backend:** API Express + TypeScript menggunakan Firebase Admin SDK; memverifikasi token ID Firebase dan memiliki seluruh mutasi Firestore dengan hak istimewa.
- **Database:** Koleksi Firestore untuk `users`, `wallets`, `rewards`, dan entri `ledger` yang tidak dapat diubah.
- **Identitas:** UID Firebase adalah identitas utama. Identitas Pi bersifat opsional dan tidak digunakan sebagai kunci pengguna.
- **Batasan finansial:** Penulisan Firestore oleh klien ke wallet, rewards, dan ledger ditolak oleh Firestore Rules. Perubahan saldo melewati transaksi backend dengan idempotency key; nilai PI menggunakan aritmetika string/BigInt presisi tetap.
- **Rahasia:** Kunci service-account Firebase Admin tetap berada di server dan dikecualikan oleh aturan Git ignore. Tidak ada integrasi Firebase Storage.
- **Validasi:** Build strict TypeScript backend dan pengujian ledger/auth dengan Vitest tersedia. Firestore rules telah diterapkan ke proyek Firebase yang dikonfigurasi.

Transaksi gift, top-up Pi, withdrawal, suara LiveKit, dan payout produksi belum termasuk dalam Phase 1.

## Deployment

Petunjuk deployment produksi tersedia di [docs/deploy.md](docs/deploy.md) dan [docs/deploy-production.md](docs/deploy-production.md). Persetujuan go-live dicatat di [docs/go-live-checklist.md](docs/go-live-checklist.md). Deployment backend menggunakan `backend/Dockerfile` dan Cloud Run/Secret Manager; deployment frontend menggunakan variabel lingkungan Vercel. Firestore rules dan indexes dapat diterapkan dengan `npx.cmd firebase-tools deploy --only firestore:rules,firestore:indexes --project pitalk-9eb51`.

Jangan pernah memasukkan `.env.production`, `serviceAccountKey.json`, atau kredensial Firebase Admin ke Git.

## Struktur

- `frontend/` — Aplikasi klien Next.js
- `backend/` — API Express dan layanan Firebase Admin
- `firebase/` — Firestore rules dan indexes
- `shared/` — Tipe dan skema bersama
- `services/` — Adapter Pi, LiveKit, wallet, dan notifikasi untuk fitur mendatang
- `docs/` — Dokumentasi teknis
- `tests/` — Pengujian unit, integrasi, dan keamanan
- `scripts/` — Pengujian manual dan skrip pemeliharaan

## Penyiapan

1. Buat proyek Firebase dan aktifkan Google Authentication.
2. Konfigurasikan variabel aplikasi web publik Firebase di `frontend/.env.local`.
3. Tetapkan `GOOGLE_APPLICATION_CREDENTIALS` ke berkas JSON service-account lokal untuk pengembangan backend. Jangan memasukkan kunci tersebut ke Git.
4. Instal dependensi dengan `npm --prefix frontend install` dan `npm --prefix backend install`.
5. Jalankan backend dan frontend dengan `npm --prefix backend run dev` dan `npm --prefix frontend run dev`.

Frontend: `http://localhost:3000`  
Backend: `http://localhost:8080`

## Staging

Deployment staging disiapkan untuk pengujian manual. Tidak ada skrip di repositori ini yang melakukan deployment otomatis kecuali dijalankan secara sengaja oleh operator.

- Panduan staging: [docs/deploy-staging.md](docs/deploy-staging.md)
- Skrip backend staging: [scripts/deploy-staging-backend.ps1](scripts/deploy-staging-backend.ps1)
- Skrip frontend staging: [scripts/deploy-staging-frontend.ps1](scripts/deploy-staging-frontend.ps1)
- Pertahankan `APP_CHECK_ENFORCE=false`, `FEATURE_PI_ENABLED=false`, dan `FEATURE_LIVEKIT_ENABLED=false` selama staging.
- Lingkungan staging dapat menggunakan `pitalk-9eb51`; gunakan akun dan data khusus pengujian.

## Penguatan dan Kesiapan Produksi

Chavoda memiliki request ID, pembatasan laju in-memory global dan per endpoint, penanganan 500 yang terstandarisasi, readiness check, serta audit log untuk tindakan finansial sensitif.

- Deployment multi-instance harus menggunakan Redis atau pembatasan laju API gateway karena batas in-memory hanya berlaku per instance.
- `GET /health` adalah pemeriksaan liveness; `GET /ready` memverifikasi konektivitas Firestore.
- Data audit disimpan di `audit_logs`; pembacaan dan penulisan klien tetap ditolak oleh Firestore rules.
- Mutasi finansial hanya dilakukan oleh backend. Lihat [docs/security.md](docs/security.md) untuk model keamanan.
- Integrasi Pi dan LiveKit tetap dinonaktifkan secara bawaan. Rincian aktivasi tersedia di [docs/pi-adapter.md](docs/pi-adapter.md) dan [docs/livekit-adapter.md](docs/livekit-adapter.md).
- Firebase App Check tetap tidak diwajibkan secara bawaan. Panduan penyiapan dan peluncuran tersedia di [docs/app-check.md](docs/app-check.md) dan [docs/threat-model.md](docs/threat-model.md).

## Operasional

- Health dan readiness: [docs/monitoring.md](docs/monitoring.md)
- Backup/restore Firestore manual: [docs/backup.md](docs/backup.md)
- Peringatan kuota Spark dan anggaran Blaze: [docs/cost-alerts.md](docs/cost-alerts.md)
- Deployment: [docs/deploy.md](docs/deploy.md)
- QA manual sebelum deployment: [docs/qa-checklist.md](docs/qa-checklist.md)
- Runbook produksi: [docs/runbook.md](docs/runbook.md)

```powershell
node scripts/backup-firestore.mjs
node scripts/restore-firestore.mjs --backup=backups/YYYY-MM-DD --dry-run
.\scripts\check-usage.ps1
```
