"use client";

import { useState } from "react";

interface AvatarInitialProps {
  name: string;
  photoURL?: string | null;
  className?: string;
  alt?: string;
}

export default function AvatarInitial({ name, photoURL, className = "", alt }: AvatarInitialProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase("id-ID") || "?";

  if (photoURL && !imageFailed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`avatar-initial ${className}`} src={photoURL} alt={alt ?? name} onError={() => setImageFailed(true)} />;
  }

  return <span className={`avatar-initial avatar-initial-fallback ${className}`} aria-label={alt ?? name}>{initial}</span>;
}
