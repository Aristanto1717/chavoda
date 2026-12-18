"use client";

import { Compass, Home, MessageCircle, Mic2, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="bottom-nav" aria-label="Navigasi utama">
      <Link href="/dashboard" aria-current={pathname === "/dashboard" ? "page" : undefined} className={`nav-item ${pathname === "/dashboard" ? "nav-item-active" : ""}`}>
        <Home size={19} /><small>Beranda</small>
      </Link>
      <Link href="/explore" aria-current={pathname === "/explore" ? "page" : undefined} className={`nav-item ${pathname === "/explore" ? "nav-item-active" : ""}`}>
        <Compass size={19} /><small>Jelajah</small>
      </Link>
      <Link href="/match" aria-current={pathname === "/match" ? "page" : undefined} className={`nav-match ${pathname === "/match" ? "nav-match-active" : ""}`} aria-label="Voice Match">
        <Mic2 size={21} fill="currentColor" />
      </Link>
      <Link href="/chat" aria-current={pathname.startsWith("/chat") ? "page" : undefined} className={`nav-item ${pathname.startsWith("/chat") ? "nav-item-active" : ""}`}>
        <MessageCircle size={19} /><small>Pesan</small>
      </Link>
      <Link href="/profile" aria-current={pathname === "/profile" ? "page" : undefined} className={`nav-item ${pathname === "/profile" ? "nav-item-active" : ""}`}>
        <UserRound size={19} /><small>Profil</small>
      </Link>
    </nav>
  );
}
