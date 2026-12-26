"use client";

import { ArrowRight, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export interface RoomInfo {
  title: string;
  subtitle: string;
  emoji: string;
  tone: string;
  people: string;
}

export function PageTitle({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return <div className="screen-title"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div>;
}

export function SectionHeading({ title, href, action = "Lihat semua" }: { title: string; href?: string; action?: string }) {
  return (
    <div className="section-row">
      <h2>{title}</h2>
      {href && <Link href={href}>{action}<ArrowRight size={14} /></Link>}
    </div>
  );
}

export function QuickAction({ icon: Icon, label, tint, href }: { icon: LucideIcon; label: string; tint: string; href: string }) {
  return <Link href={href} className="quick-action"><span className={`quick-icon ${tint}`}><Icon size={20} /></span><small>{label}</small></Link>;
}

export function RoomCard({ room, onJoin }: { room: RoomInfo; onJoin: () => void }) {
  return (
    <article className="room-card">
      <div className={`room-art ${room.tone}`}><span>{room.emoji}</span><i className="room-live"><span /> LIVE</i></div>
      <div className="room-info"><div><strong>{room.title}</strong><small>{room.subtitle}</small></div><button onClick={onJoin}>Masuk</button></div>
      <div className="room-foot"><span><Users size={13} /> {room.people}</span><span>🇮🇩 Indonesia</span></div>
    </article>
  );
}

export function SampleNote({ children }: { children: ReactNode }) {
  return <div className="soft-note"><span aria-hidden="true">✦</span>{children}</div>;
}

export function SearchBar({ placeholder }: { placeholder: string }) {
  return <label className="search-box"><span aria-hidden="true">⌕</span><input placeholder={placeholder} /></label>;
}

export function FilterChips({ labels }: { labels: string[] }) {
  return <div className="filter-row">{labels.map((label, index) => <button key={label} className={index === 0 ? "filter-active" : ""}>{label}</button>)}</div>;
}
