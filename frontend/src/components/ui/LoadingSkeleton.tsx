export type LoadingSkeletonVariant = "card" | "list" | "avatar";

export default function LoadingSkeleton({ variant = "list", count = 3 }: { variant?: LoadingSkeletonVariant; count?: number }) {
  if (variant === "avatar") {
    return <div className="skeleton-avatar-row" aria-label="Memuat" role="status">{Array.from({ length: count }, (_, index) => <span className="skeleton skeleton-avatar" key={index} />)}</div>;
  }

  return (
    <div className={variant === "card" ? "skeleton-card-list" : "skeleton-list"} aria-label="Memuat" role="status">
      {Array.from({ length: count }, (_, index) => (
        <div className={variant === "card" ? "skeleton-card" : "skeleton-list-row"} key={index}>
          {variant === "list" && <span className="skeleton skeleton-avatar" />}
          <span className="skeleton-lines"><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line skeleton-line-short" /></span>
        </div>
      ))}
    </div>
  );
}
