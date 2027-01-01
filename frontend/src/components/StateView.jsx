import { RefreshCw } from 'lucide-react';

export function LoadingState({ label = '불러오는 중…' }) {
  return (
    <div className="state-box" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message = '불러오지 못했어요.', onRetry }) {
  return (
    <div className="state-box" role="alert">
      <strong>문제가 생겼어요</strong>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="btn-subtle" onClick={onRetry}>
          <RefreshCw size={16} strokeWidth={1.75} />
          다시 시도
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="state-box">
      {title && <strong>{title}</strong>}
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
