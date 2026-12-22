# Filter Profil, Teman, dan Random Match

## Field profil

Dokumen `users/{uid}` menyimpan field profil yang dapat ditemukan:

- `gender`: `male`, `female`, `other`, atau `null`.
- `birthYear`: tahun lahir integer, atau `null`; umur dihitung sebagai tahun sekarang dikurangi tahun lahir.
- `genderPreference`: `male`, `female`, `any`, atau `null`.
- `ageRangePreference`: `{ min, max }` (umur 13-100), atau `null`.
- `bio`: teks profil opsional.
- `isDiscoverable`: boolean, default `true`.

Semua perubahan profil dilakukan melalui Firebase Admin SDK pada backend. Firestore rules tetap menolak write klien ke `users`. Respons discover tidak menyertakan email atau data akun sensitif.

## Endpoint

- `GET /api/user/me` dan `PATCH /api/user/me`: membaca/mengubah profil pengguna terautentikasi.
- `GET /api/users/discover?gender=any&minAge=18&maxAge=35&limit=20&cursor=...`: daftar pengguna yang discoverable. `q` opsional untuk pencarian nama/username/UID.
- `GET /api/friends?gender=...&minAge=...&maxAge=...`: daftar teman terfilter; incoming/outgoing request tetap tersedia.
- `POST /api/match/join`: menerima `genderPreference` dan `ageRange` opsional. Pairing memeriksa preferensi gender dan rentang umur kedua pengguna.

Jika profil gender atau tahun lahir belum diisi, nilai itu diperlakukan sebagai tidak membatasi pairing. Preferensi gender yang tidak diatur dianggap `any`.

## Firestore indexes

Index komposit untuk query discover, event/chat/room, withdrawal, match queue, dan friend request tercantum di `firebase/firestore.indexes.json`. Deploy index setelah review project/target yang benar:

```powershell
firebase deploy --only firestore:indexes
```

Index baru membutuhkan waktu untuk dibangun sebelum query terkait dapat digunakan di project Firebase.
