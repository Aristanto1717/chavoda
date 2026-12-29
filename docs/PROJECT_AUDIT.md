# Audit Proyek CHAVODA

**Status:** COMPLETED — audit dan rencana saja  
**Commit yang diperiksa:** `d43de5e` (`feat: enforce one active room per host`)  
**Ruang lingkup:** struktur repository, konfigurasi Firebase yang tersimpan di repo, entry points autentikasi, backend Firebase Admin, Firestore Rules/indexes, dokumentasi fitur, serta baseline build/test/lint.

Audit ini tidak mengakses Firebase Console, Railway, atau Vercel dan tidak memverifikasi konfigurasi runtime/deployment. Berkas credential lokal tidak dibuka. Tidak ada perubahan kode aplikasi, database, rules, deployment, atau secret.

## Ringkasan eksekutif

- Proyek saat ini adalah aplikasi web Next.js dan API Express, **belum** memiliki aplikasi Android/iOS atau konfigurasi Expo.
- Firebase Authentication dan Firestore sudah terintegrasi. Web menyediakan Google Sign-In; backend menerima Firebase ID Token standar melalui `Authorization: Bearer ...` dan mengidentifikasi pengguna dengan Firebase UID.
- Firestore Rules menerapkan default-deny dan menolak write klien ke data sensitif. Mutasi finansial berada di backend/Admin SDK dengan transaksi dan idempotency.
- Party Room 10 kursi, matchmaking, chat, friends, events, wallet, gift, withdrawal, notifikasi, leaderboard, dan admin memiliki implementasi backend/web dengan tingkat kelengkapan berbeda. Voice LiveKit dan Pi tetap bergantung pada adapter/feature flag dan bukan integrasi produksi yang terverifikasi.
- Tidak ditemukan penggunaan Firebase Storage, Realtime Database, atau Cloud Functions pada konfigurasi/source yang diaudit. Upload avatar/cover belum tersedia.
- Backend dan frontend berhasil build; semua 139 tes lulus. Frontend lint **gagal** pada satu error dan melaporkan empat warning.

## Inventaris arsitektur saat ini

| Area | Kondisi repository |
|---|---|
| Web | Next.js 16 App Router, React 19, TypeScript; halaman aktif berada di `frontend/src/app`. |
| Backend | Express 5 + TypeScript; Firebase Admin SDK; REST API berada di `backend/src`. |
| Database | Cloud Firestore melalui Firebase client SDK untuk beberapa pembacaan web dan Admin SDK untuk operasi backend. |
| Authentication | Google Sign-In di web; backend memverifikasi Firebase ID Token. Email/telepon masih tombol placeholder. |
| Native | Tidak ada direktori `android/`, `ios/`, atau `functions/`, dan tidak ada dependency Expo/React Native di manifest yang diperiksa. |
| Integrasi eksternal | Adapter LiveKit, Pi, wallet, dan notifikasi tersedia; status implementasi/aktivasi berbeda-beda. |
| Hosting/config | Konfigurasi aplikasi web dan backend dibuat terpisah. Ada dua `firebase.json`; `.firebaserc` tidak ditemukan. |

## Firebase, autentikasi, dan database

### Authentication

- `frontend/src/lib/firebase.ts` membuat Firebase client app dari konfigurasi `NEXT_PUBLIC_FIREBASE_*`.
- `frontend/src/app/login/page.tsx` hanya memanggil Google Sign-In (`signInWithPopup`). Tombol email dan nomor telepon dinonaktifkan; status provider yang diaktifkan di Firebase Console tidak dapat diverifikasi dari repository.
- `frontend/src/context/AuthContext.tsx` mengamati sesi Firebase Auth dan meminta backend menginisialisasi profil saat pengguna masuk.
- Middleware backend memverifikasi ID token melalui Firebase Admin `verifyIdToken()` dan meneruskan `uid`; metode ini tidak mengharuskan klien berupa browser. Peran admin diperiksa di backend.
- Account deletion dan alur autentikasi native belum ditemukan.

### Firestore dan aturan akses

- Firestore adalah database yang terlihat pada source/config. Tidak ditemukan pemanggilan Firebase Realtime Database.
- Backend memakai Firebase Admin SDK dan Firestore transaksi. Layanan utama mencakup profil, room, chat, friends, events, gift, ledger, wallet, reward, withdrawal, dan notifikasi.
- `firebase/firestore.rules` menggunakan default-deny. Aturan menolak write klien untuk wallet, ledger, reward, withdrawal, audit, notifications, rooms, dan data server-managed lainnya; pembacaan tertentu dibatasi berdasarkan UID atau membership.
- Karena Admin SDK melewati Firestore Rules, setiap operasi backend tetap perlu pemeriksaan otorisasi di route/service.
- Index Firestore tersedia di `firebase/firestore.indexes.json`, termasuk index room dan host lock. Status rules/indexes yang benar-benar terpasang pada project Firebase **tidak dapat dipastikan** tanpa Console/CLI.
- Tidak ditemukan Firebase Storage SDK, `storage.rules`, atau bucket configuration di source yang diaudit. Upload avatar/cover belum didukung; jangan menambahkan penyimpanan media tanpa keputusan dan threat model tersendiri.
- Tidak ditemukan Cloud Functions source/config atau Realtime Database Rules.
- Test suite berisi tes backend/frontend, tetapi tidak ditemukan konfigurasi Firebase Emulator atau tes Firestore Rules yang berjalan di emulator.

### App Check dan push

- Web menginisialisasi App Check dengan reCAPTCHA hanya jika `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` tersedia di browser.
- Backend memiliki middleware enforcement yang dikendalikan `APP_CHECK_ENFORCE`. Status environment production tidak dapat diverifikasi; dokumentasi repo menyarankan enforcement tetap nonaktif sampai seluruh klien siap.
- Endpoint registrasi/penghapusan FCM device token tersedia. Implementasi push/native FCM belum lengkap dan belum teruji end-to-end di Android/iOS.

### Credential dan konfigurasi

- Backend mendukung credential Admin dari `GOOGLE_APPLICATION_CREDENTIALS_JSON` atau file yang ditunjuk `GOOGLE_APPLICATION_CREDENTIALS`.
- File lokal `backend/serviceAccountKey.json` ada, di-ignore oleh Git, dan tidak terlacak. File tersebut tidak dibuka atau dicetak.
- `.firebaserc` tidak ditemukan; target CLI harus dipilih secara eksplisit dan diperiksa sebelum operasi Firebase.
- Root `firebase.json` dan `firebase/firebase.json` sama-sama mendefinisikan konfigurasi Firestore. Root config juga memiliki Hosting rewrite legacy. Pastikan file config dan project target sebelum menjalankan Firebase CLI; jangan menganggap konfigurasi Hosting tersebut mencerminkan Vercel.
- `frontend/.env.local` tersedia secara lokal dan hanya nama variabelnya yang diperiksa. Nilai environment, credential, dan secret deployment tidak diperiksa.

## Status fitur berdasarkan source dan dokumentasi

| Area | Kondisi saat audit |
|---|---|
| Profil dan discovery | API profil/discovery ada; data identitas tetap berbasis Firebase UID. Privasi aktual tetap memerlukan verifikasi Rules dan uji akses. |
| Party Room | Backend/web telah memiliki room 10 kursi, lifecycle dan moderasi dasar, serta batas satu room aktif per host. Pengelolaan kursi bukan audio; LiveKit tetap terpisah. |
| Match | Queue/status dan preferensi ada; voice call nyata membutuhkan LiveKit aktif. |
| Chat | REST/backend dan UI ada; dokumentasi audit mencatat polling, serta batas/pagination histori yang perlu ditinjau sebelum skala lebih besar. |
| Friends/events/admin | API dan UI dasar tersedia; kelengkapan edge case/workflow perlu mengikuti temuan di `docs/feature-audit.md`. |
| Wallet/gift/reward/withdrawal | Backend-authoritative dan dilindungi boundary finansial. Withdrawal payout masih operasional/manual; Pi bukan saldo internal dan adapter Pi belum dapat dianggap aktif di production. |
| Notifikasi | Notifikasi in-app tersedia; push delivery native belum selesai. |
| Ranking | Leaderboard berbasis data backend tersedia; peningkatan/periode/performa mengikuti feature audit. |
| Voice/media | Adapter LiveKit tersedia, tetapi status runtime dan uji media real tidak diverifikasi. Token stub bukan voice call aktif. |

`docs/feature-audit.md` adalah audit fitur terdahulu dan memuat temuan batasan yang masih perlu divalidasi saat tiap tahap dikerjakan; audit ini tidak mengulang uji end-to-end semua endpoint.

## Hasil validasi baseline

| Pemeriksaan | Hasil |
|---|---|
| `npm run build` | LULUS — backend TypeScript dan frontend Next.js production build. |
| `npx vitest run` | LULUS — 22 test files, 139 tests. |
| `npm --prefix frontend run lint` | GAGAL — satu error `react-hooks/set-state-in-effect` di `frontend/src/app/(app)/chat/[threadId]/page.tsx:42`; empat warning unused imports/variables dan dependency hook di frontend. Tidak diubah karena Tahap 0 hanya audit. |
| Perubahan source/deployment | Tidak ada. Tidak ada deploy atau perubahan Firebase. |

## Risiko, blocker, dan konfigurasi yang dibutuhkan

1. **Aplikasi Android belum ada.** Sebelum native implementation, tentukan package/application ID, minimum Android SDK, Expo/EAS build strategy, dan akses tim/proyek EAS.
2. **Firebase Android app belum diverifikasi.** Daftarkan application ID di Firebase Console, siapkan SHA-1/SHA-256 untuk varian build/OAuth, dan simpan konfigurasi native sesuai kebijakan repository. Verifikasi metode Auth yang memang sudah diaktifkan; jangan menebak provider.
3. **Domain dan OAuth web perlu konfirmasi Console.** Pastikan domain web produksi/staging terdaftar pada Authorized domains dan Google Sign-In dikonfigurasi dengan benar.
4. **Status Firebase runtime belum diketahui.** Operator perlu memverifikasi Firestore aktif, service account enabled/berhak minimum yang diperlukan, serta rules/indexes terpasang. Jangan membagikan JSON/key ke chat.
5. **Deployment env perlu pemeriksaan terpisah.** Verifikasi nama dan keberadaan variabel di Railway/Vercel tanpa menampilkan nilainya: Firebase Admin credential, project target, backend URL, CORS allowlist, App Check, dan feature flags. Secret LiveKit/Pi/encryption hanya diperlukan pada tahap yang disetujui dan harus tetap server-side.
6. **Lint mengandung satu error baseline.** Perbaiki secara terpisah atau dalam tahap yang langsung mengubah file terdampak, lalu jalankan lint lagi.
7. **Media profile belum memiliki backend/penyimpanan.** Karena Storage tidak dikonfigurasi, upload avatar/cover membutuhkan keputusan provider dan persetujuan keamanan sebelum implementasi.
8. **Rules/index deployment tidak dapat dibuktikan dari source.** Lakukan verifikasi read-only pada Console sebelum merencanakan perubahan database.

## Rencana implementasi berdasarkan kondisi aktual

Kerjakan berurutan dan berhenti untuk review/persetujuan setelah tahap yang mengubah sistem secara material.

| Tahap master | Penyesuaian terhadap kondisi sekarang | Gate/hasil utama |
|---|---|---|
| 0. Audit | Selesai melalui dokumen ini. | Persetujuan scope native dan konfigurasi yang diperlukan. |
| 1. Foundation | Rancang workspace aplikasi Expo Android-first, routing, error/logging, environment dan arsitektur. Jangan menggandakan backend yang sudah ada. | `ARCHITECTURE.md`, app skeleton, build Android/debug dan dokumentasi. |
| 2. UI/UX | Buat mobile UI yang memakai layanan REST yang sudah tersedia; layar web yang sudah ada menjadi referensi, bukan bukti native UI selesai. | `UI_IMPLEMENTATION.md`, navigasi dan layar mobile diuji. |
| 3. Authentication | Integrasikan Firebase Auth native dengan provider yang disetujui/diaktifkan; sekarang web baru menyediakan Google. | Login, persistence, logout, reset/verification yang didukung, token REST. |
| 4. Database/profil | Pertahankan schema yang ada; tinjau profile privacy, UID, rules, dan skenario pembacaan lintas-user. Upload media tertahan sampai storage diputuskan. | Rules/emulator tests dan acceptance privacy. |
| 5. Friends | Gunakan API friends yang ada; tutup dedupe/status transition dan uji blokir/privacy sebelum memperluas UI native. | Acceptance request tidak ganda dan friendship hanya aktif sesudah accept. |
| 6. Party Room | Backend dasar dan moderasi sudah banyak tersedia; lakukan gap audit/tes lifecycle, lalu integrasikan mobile tanpa mengganti model otorisasi/transaksi. | Tidak mungkin >10 speaker; listener/seat lifecycle konsisten. |
| 7. Media/voice | Evaluasi LiveKit/Agora/WebRTC sesuai instruksi master; adapter LiveKit saat ini bukan bukti layanan siap production. | Keputusan biaya/kapasitas, token server-side, staging load/security tests. |
| 8. Room chat | Gunakan chat API yang ada; rencanakan pagination/realtime secara eksplisit, tanpa mengubah batas finansial. | Membership authorization, moderation, pagination dan reconnect tests. |
| 9. Random match | Queue/preferensi sudah ada; lengkapi policy/privacy, skip/block/report dan integrasi voice setelah media lulus. | Dua akun kompatibel dan tidak ada data pribadi yang bocor. |
| 10. Messaging/call | Audit gap pada chat/thread dan implementasikan mobile; voice/video call menunggu keputusan media provider. | Access control, call lifecycle dan notification tests. |
| 11. Gifts/wallet | Pertahankan layanan dan ledgers saat ini; tidak ada perubahan saldo langsung dari klien. Pi tetap modul terpisah. | Idempotency, transaction tests dan review financial boundary. |
| 12. Level/ranking/events | Perluas backend yang telah tersedia; semua poin/reward tetap dihitung server-side. | Rule, periode, event lifecycle dan dedupe tests. |
| 13. Admin | Perluas panel/workflow setelah role dan audit policy dikonfirmasi. | RBAC server-side, audit logs, negative authorization tests. |
| 14. Security/quality | Tambah Rules/emulator tests, App Check native, rate-limit shared store, privacy/data deletion, dan failure tests sesuai keputusan arsitektur. | Security acceptance untuk setiap collection/route. |
| 15. Release | Build/test perangkat nyata dan staging; release artifact hanya sesudah persetujuan. | Release checklist dan dokumentasi; tidak ada deploy otomatis dari audit ini. |

## Keputusan yang diminta sebelum Tahap 1

- Konfirmasi bahwa implementasi berikutnya dimulai sebagai **aplikasi Android-first berbasis Expo**, terpisah dari frontend Next.js yang tetap dipertahankan.
- Tentukan package/application ID Android serta minimum Android SDK.
- Konfirmasi provider Firebase Auth yang harus didukung pada mobile (provider yang aktif di Console perlu dicek operator).
- Tentukan akses yang akan dipakai untuk EAS/Android signing dan Firebase Console; jangan mengirim credential/key di chat.
- Konfirmasi bagaimana menangani upload avatar/cover mengingat Storage tidak tersedia/dipakai saat ini.

