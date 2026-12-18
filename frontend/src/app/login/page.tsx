"use client";

import { signInWithPopup } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AudioLines, Headphones, Mail, Mic2, Phone, Sparkles } from "lucide-react";
import { auth, googleProvider } from "@/lib/firebase";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleGoogleLogin() {
    if (!auth || !googleProvider) {
      setError("Firebase belum dikonfigurasi.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      router.replace("/dashboard");
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : "Gagal masuk dengan Google.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-decoration decoration-left"><AudioLines size={28} /></div>
        <div className="login-decoration decoration-right"><Headphones size={24} /></div>
        <div className="login-brand"><span className="login-logo"><Mic2 size={30} fill="currentColor" /></span><span className="login-coin">P</span></div>
        <p className="login-kicker"><Sparkles size={13} /> VOICE • FRIENDS • FUN</p>
        <div className="login-wordmark">PITALK</div>
        <p className="login-tagline">Social Voice Chat · Powered by Pi Network</p>

        <div className="login-welcome">
          <h1>Selamat datang!</h1>
          <p>Masuk untuk terhubung dengan<br />komunitas PiTalk</p>
        </div>

        {error && <p className="login-error" role="alert">{error}</p>}

        <div className="login-methods">
          <button type="button" className="login-method google-method" onClick={handleGoogleLogin} disabled={loading}>
            <span className="google-g">G</span>{loading ? "Menghubungkan..." : "Lanjutkan dengan Google"}
          </button>
          <button type="button" className="login-method unavailable-method" disabled title="Segera hadir"><Phone size={17} /> Lanjutkan dengan Nomor Telepon <small>Segera</small></button>
          <button type="button" className="login-method unavailable-method" disabled title="Segera hadir"><Mail size={17} /> Lanjutkan dengan Email <small>Segera</small></button>
        </div>

        <div className="login-safe-note"><span className="safe-coin">P</span><span><strong>Pi account tidak dibutuhkan</strong><small>Gunakan PiTalk dengan akun Google kamu.</small></span></div>
        <div className="login-sound-wave"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
        <p className="login-terms">Dengan melanjutkan, kamu menyetujui <b>Ketentuan Layanan</b> dan <b>Kebijakan Privasi</b>.</p>
      </section>
    </main>
  );
}
