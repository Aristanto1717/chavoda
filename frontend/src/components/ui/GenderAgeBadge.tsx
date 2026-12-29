import type { ProfileGender } from "@/lib/api";

interface GenderAgeBadgeProps {
  gender: ProfileGender | null | undefined;
  age: number | null | undefined;
  className?: string;
}

const genderLabels: Record<ProfileGender, { label: string; symbol: string }> = {
  male: { label: "Pria", symbol: "♂" },
  female: { label: "Wanita", symbol: "♀" },
  other: { label: "Lainnya", symbol: "⚧" }
};

export default function GenderAgeBadge({ gender, age, className = "" }: GenderAgeBadgeProps) {
  if (!gender && age == null) return null;
  const details = gender ? genderLabels[gender] : null;
  const tone = gender ?? "other";

  return (
    <span className={`gender-age-badge gender-age-${tone} ${className}`}>
      {details && <span aria-hidden="true">{details.symbol}</span>}
      {details?.label}
      {age != null && <span>{details ? "· " : ""}{age}</span>}
    </span>
  );
}
