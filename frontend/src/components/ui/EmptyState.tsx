import type { ReactNode } from "react";

export default function EmptyState({ icon = "✦", title, description, action }: { icon?: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="empty-state" role="status">
      <span aria-hidden="true">{icon}</span>
      <strong>{title}</strong>
      <small>{description}</small>
      {action}
    </div>
  );
}
