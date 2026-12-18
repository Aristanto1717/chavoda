import { RefreshCw } from "lucide-react";

export default function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="transaction-state transaction-error" role="alert">
      <p>{message}</p>
      <button type="button" onClick={onRetry}><RefreshCw size={14} /> Coba lagi</button>
    </div>
  );
}
