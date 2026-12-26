# Audit Fitur Chavoda

Tanggal audit: 2026-12-19  
Ruang lingkup: inspeksi source `frontend/src`, `backend/src`, konfigurasi Firestore, dan dokumentasi. Tidak ada perubahan kode aplikasi, Firebase rules, adapter, atau konfigurasi pada audit ini. Tidak ada deploy maupun pengujian staging.

## Ringkasan

- Mayoritas alur Firebase memiliki endpoint dan UI, termasuk profil gender/umur, user discovery, filter teman, serta preferensi pairing random match.
- Isu prioritas tertinggi: endpoint pencarian lama `/api/users/search` tidak menghormati `isDiscoverable`; pairing match hanya memeriksa maksimal 50 kandidat; penghitungan reward room masih berdasarkan lama keanggotaan metadata, bukan bukti peserta LiveKit.
- Chat belum realtime: pesan dipoll setiap 3 detik, daftar thread tidak auto-refresh, dan endpoint pesan hanya mengambil 50 pesan pertama.
- Pi dan LiveKit tetap staging-gated. Contoh konfigurasi production menetapkan kedua feature flag `false`.
- Firestore indexes untuk query utama tercatat dalam `firebase/firestore.indexes.json`; status deploy index ke project Firebase tidak dapat dipastikan dari source.
- Tidak ditemukan pemakaian Firebase Storage pada source frontend/backend yang diperiksa.

## A. Fitur inti Firebase

| Fitur | Backend | Frontend | Keterangan | Prioritas |
|---|---|---|---|---|
| Match gender/umur | Berfungsi dengan batasan | Berfungsi saat LiveKit aktif | `/api/match/join` memeriksa preferensi kedua pihak, menyimpan preferensi di queue, serta menganggap gender/umur yang kosong tidak membatasi. Query hanya memeriksa 50 antrean pertama; kandidat cocok setelah urutan itu dapat terlewat. Join UI tidak berjalan saat LiveKit disabled (sesuai gate). | High |
| User discovery | Berfungsi, dengan endpoint legacy berisiko | Berfungsi | `/api/users/discover` memfilter `isDiscoverable`, gender, umur dari `birthYear`, mendukung `q` dan cursor, serta tidak mengembalikan email. Namun `/api/users/search` lama masih mengembalikan hasil tanpa memeriksa `isDiscoverable` maupun filter umur/gender. | High |
| Filter daftar teman | Berfungsi | Berfungsi | `/api/friends` menerima gender/umur; profil menampilkan filter. Friend request masih memiliki gap status dan deduplikasi (lihat C). | Medium |
| Gift | Berfungsi | Berfungsi | Debit/kredit wallet dan ledger melalui transaksi backend; katalog harga berasal dari `/api/gift/catalog`. Emoji dan warna gift tetap konstanta presentasi. Notifikasi dan award reward dilakukan best-effort setelah transaksi, sehingga kegagalannya tidak membatalkan gift dan dapat menyebabkan notifikasi/reward terlewat. | Medium |
| Withdrawal | Berfungsi untuk request dan review | Berfungsi | Hold, approval, reject/refund, ledger, dan halaman admin tersedia. Payout uang/Pi nyata tetap proses operasional manual; notifikasi approval/reject best-effort. | High |
| Reward rules | Berfungsi, room reward belum membuktikan audio | Berfungsi | Daily login dan gift reward memakai ledger/idempotency. Reward room berasal dari durasi sejak metadata join; heartbeat memvalidasi membership dan menghitung durasi server-side, tetapi tidak membuktikan pengguna benar-benar terhubung/aktif di LiveKit. | High |
| Notifikasi in-app | Berfungsi dengan batasan skala | Berfungsi | List dibatasi 20 item; badge unread memakai count query dan polling 30 detik. `read-all` memakai satu Firestore batch tanpa paging/chunking, sehingga bisa gagal jika jumlah dokumen melebihi limit batch. Push notification belum tersedia. | Medium |
| Leaderboard | Berfungsi | Berfungsi | Data diambil dari credit ledger reward; filter mingguan/bulanan/tahunan dan rank pengguna tersedia. Daftar utama dibatasi 100 dari API (UI menampilkan 20), cache daftar sekitar 60 detik. | Low |
| Chat | Berfungsi dengan batasan histori/realtime | Berfungsi parsial | Thread dan pesan tersimpan di Firestore Admin SDK, polling detail setiap 3 detik. Thread list hanya dimuat saat halaman dibuka/refresh manual; endpoint pesan mengambil 50 pesan paling awal tanpa cursor, sehingga pesan selanjutnya tidak terlihat setelah thread melewati 50 pesan. Belum ada WebSocket/Firestore realtime listener. | High |
| Events dan partisipasi | Berfungsi dengan batasan paging | Berfungsi | Admin dapat create/update; join idempotent; status joined dan total peserta dipulihkan dari backend. List event dibatasi 20 dan daftar peserta ditampilkan maksimal 100 tanpa pagination. Belum ada kapasitas, pembatalan ikut, check-in, atau reward event. | Medium |
| Room kategori/metadata | Berfungsi dengan batasan | Berfungsi | Kategori berasal dari API; room create/list/join/leave dan listener count menggunakan metadata/member backend. List room dibatasi 20. Audio nyata hanya melalui LiveKit saat adapter aktif; heartbeat reward belum memvalidasi aktivitas audio. | High |
| Wallet dan ledger | Berfungsi | Berfungsi | Gift credit, Pi asset, dan withdrawable reward terpisah; ledger dibaca dari API. Pi top-up tampil hanya saat adapter aktif; produksi tetap disabled. Withdrawal belum memindahkan nilai melalui payout nyata. | Medium |
| Profil | Berfungsi | Berfungsi | `/api/user/me` GET/PATCH mengelola gender, birth year, preferensi, bio, discoverability, serta field profil dasar; response profil tidak menyertakan email. Profil baru default discoverable. Akun lama bergantung pada proses ensure-profile untuk mengisi default yang hilang. | Medium |
| Login provider | Parsial | Parsial | Google Sign-In tersedia. Tombol email dan telepon disabled dengan label “Segera hadir”; provider tersebut belum disediakan. | Low |

## B. Fitur yang membutuhkan adapter nyata

| Fitur | Backend | Frontend | Keterangan | Prioritas |
|---|---|---|---|---|
| LiveKit voice room | Staging-gated | SDK client siap; stub saat disabled | Token nyata hanya tersedia ketika `FEATURE_LIVEKIT_ENABLED=true`; ketika false, API mengembalikan stub dan UI menampilkan “Voice belum aktif”. Uji dua akun di staging belum terverifikasi dalam audit ini. | High |
| Random match voice | Metadata/pairing tersedia; audio bergantung LiveKit | Filter tersedia; call menunggu token | Match dan queue tidak menghasilkan panggilan suara nyata saat LiveKit disabled. UI mempertahankan placeholder saat stub. | High |
| Pi payment/top-up | Staging-gated | Form dan instruksi tersedia saat enabled | Create/verify payment dan kredit `pi_asset` terhubung ke adapter serta ledger ketika enabled. Saat disabled, status menyatakan stub dan tombol top-up disabled. Sandbox staging belum diuji dalam audit ini. | High |
| Pi payout/withdrawal | Belum ada adapter payout production | Tidak ada payout otomatis | Withdrawal hanya menyimpan request dan hold/refund saldo reward; payout nyata tetap manual/operasional. | High |

## C. Fitur baru yang masih belum lengkap

| Fitur | Backend | Frontend | Keterangan | Prioritas |
|---|---|---|---|---|
| Event participation lanjutan | Join/participants tersedia | Tombol ikut dan jumlah peserta tersedia | Belum ada kapasitas, leave/cancel, check-in, maupun reward partisipasi. | Low |
| Friends | Request/list/accept/reject tersedia | UI profil, chat, dan discovery tersedia | Reject route tidak memeriksa status masih `pending`; request accepted/rejected dapat ditulis ulang. Reverse request dapat membuat dua request arah berlawanan. | High |
| Admin panel | Endpoint users/role/audit/metrics/withdrawal tersedia | Tab utama tersedia | Fungsionalitas dasar ada, tetapi belum ada pagination/filter menyeluruh, disable/delete event, atau workflow operasional lengkap. Ubah role tidak dapat dilakukan pada akun admin sendiri (disabled secara sengaja). | Medium |
| Chat realtime | REST + polling | Polling pesan 3 detik | Tidak ada WebSocket/Firestore listener. Thread list tidak memperbarui pesan baru tanpa refresh; histori dibatasi 50 item tanpa pagination. | High |
| Push notifications | Belum ada | In-app saja | Firestore notification dan badge tersedia; FCM/APNs/push delivery tidak diimplementasikan. | Medium |

## Placeholder, tombol disabled, dan data statis

- **Disabled yang disengaja:** login email/telepon; top-up Pi ketika Pi adapter tidak aktif; tombol join call ketika token LiveKit sedang dimuat; tombol kirim saat form tidak valid/kosong; tombol ikut setelah berhasil mendaftar; pengubahan role admin sendiri.
- **Stub yang disengaja:** adapter LiveKit menghasilkan token/URL stub ketika flag mati; Pi status/payment tetap stub/disabled ketika flag mati. Ini bukan data contoh finansial.
- **Data presentasi statis:** emoji/warna katalog gift; beberapa helper UI generik `RoomCard`, `FilterChips`, dan label Indonesia memiliki nilai presentasi hardcoded dan tidak ditemukan pemakaian pada halaman aktif saat scan.
- **Data inti:** event, room, chat, wallet, ledger, notifikasi, leaderboard, friends, dan hasil discovery halaman aktif diambil melalui API. Reward rules merupakan konstanta backend yang disajikan melalui endpoint, bukan fallback frontend.
- Tidak ditemukan daftar contoh leaderboard, chat, event, atau saldo pada halaman aktif yang diperiksa.

## Firestore dan deployment

- Rules menetapkan write klien ke `users`, financial collections, notifications, rooms, chat, event participation, dan friendship ditolak; mutasi dilakukan oleh backend Admin SDK.
- File `firebase/firestore.indexes.json` memuat index untuk chat threads, events, voice rooms, withdrawals, match queue, friend requests, ledger, audit logs, dan query discover.
- Status pembangunan/deploy index pada Firebase project harus dikonfirmasi saat rollout. Deploy index dilakukan terpisah dengan `firebase deploy --only firestore:indexes` setelah memastikan project target.
- Tidak ditemukan import Firebase Storage atau pemanggilan bucket pada source frontend/backend yang diperiksa.
- Konfigurasi production yang diperiksa mempertahankan `FEATURE_PI_ENABLED=false` dan `FEATURE_LIVEKIT_ENABLED=false`.

## Prioritas tindak lanjut

1. Hentikan bypass discoverability pada `/api/users/search` atau arahkan pemanggil ke `/api/users/discover`.
2. Tingkatkan pairing agar tidak hanya memeriksa 50 antrean pertama; verifikasi aturan privasi/discoverability untuk match.
3. Tambahkan pagination/cursor pada histori chat dan thread list; pertimbangkan transport realtime bila diperlukan.
4. Batasi reward room ke partisipasi LiveKit tervalidasi atau ubah aturan reward menjadi kehadiran metadata yang eksplisit.
5. Perbaiki status transition dan deduplikasi friend request.
6. Tangani batch `read-all` dengan chunking/pagination dan tentukan kebutuhan push notification.
7. Verifikasi index Firestore serta uji Pi/LiveKit end-to-end di staging; jangan aktifkan adapter di production sebelum validasi dan persetujuan deployment.

Catatan operasional terpisah: `docs/runbook.md` masih memiliki placeholder kontak on-call/owner; `docs/deploy-render.md` memiliki URL contoh yang harus diganti saat konfigurasi deployment.
