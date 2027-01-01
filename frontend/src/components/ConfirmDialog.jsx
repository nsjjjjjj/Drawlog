import Modal from './Modal.jsx';

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger = false,
  busy = false,
  error = '',
  onConfirm,
  onCancel,
}) {
  return (
    <Modal
      open={open}
      title={title}
      ariaLabel={title}
      onClose={onCancel}
      disableClose={busy}
      footer={
        <>
          <button type="button" className="btn-subtle" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'btn-danger' : 'btn-primary compact'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? '처리 중…' : confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ fontSize: 15, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{message}</p>
      {error && (
        <div className="inline-alert error" role="alert">
          <span>{error}</span>
        </div>
      )}
    </Modal>
  );
}
