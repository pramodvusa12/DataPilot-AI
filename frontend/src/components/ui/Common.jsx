import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export function StatusBadge({ status, children, className = '' }) {
  const s = (status || '').toLowerCase();
  let style = 'bg-surface-container-low text-on-surface-variant border-outline-variant';

  if (['completed', 'ready', 'analyzed', 'clean', 'succeeded', 'active', 'live'].includes(s)) {
    style = 'bg-green-container text-on-green-container border-green/20';
  } else if (['processing', 'cleaning', 'running', 'generating'].includes(s)) {
    style = 'bg-secondary-container text-on-secondary-container border-secondary/20';
  } else if (['warning', 'pending', 'demo', 'needs_cleaning'].includes(s)) {
    style = 'bg-orange-container text-on-orange-container border-orange/20';
  } else if (['failed', 'error', 'invalid'].includes(s)) {
    style = 'bg-error-container text-on-error-container border-error/20';
  } else if (['orchestrator', 'ai'].includes(s)) {
    style = 'bg-purple-container text-on-purple-container border-purple/20';
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label text-label-md border ${style} ${className}`}
    >
      {children || status}
    </span>
  );
}

export function KpiCard({ title, value, badge, badgeStatus = 'completed', icon: Icon, iconTone = 'primary', subtitle }) {
  const toneMap = {
    primary: 'bg-primary-container text-primary',
    secondary: 'bg-secondary-container text-on-secondary-container',
    purple: 'bg-purple-container text-purple',
    cyan: 'bg-cyan-container text-cyan',
    green: 'bg-green-container text-green',
    orange: 'bg-orange-container text-orange',
    error: 'bg-error-container text-error',
  };

  return (
    <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 shadow-sm flex flex-col justify-between gap-3 h-full transition-shadow duration-state-change hover:shadow-md">
      <header className="flex items-center justify-between gap-3">
        <span className="font-title text-title-md text-on-surface-variant">{title}</span>
        {Icon && (
          <span className={`w-9 h-9 rounded-md inline-flex items-center justify-center shrink-0 ${toneMap[iconTone] || toneMap.primary}`}>
            <Icon className="w-5 h-5" />
          </span>
        )}
      </header>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <p className="font-headline text-headline-lg text-on-surface tabular-nums">{value}</p>
        {badge && <StatusBadge status={badgeStatus}>{badge}</StatusBadge>}
      </div>
      {subtitle && <p className="font-body text-body-sm text-on-surface-variant">{subtitle}</p>}
    </article>
  );
}

export function LoadingState({ label = 'Loading analytics data...' }) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-10 flex flex-col items-center justify-center gap-3 text-center">
      <Loader2 className="w-7 h-7 text-secondary animate-spin" />
      <p className="font-body text-body-md text-on-surface-variant">{label}</p>
    </div>
  );
}

export function EmptyState({ icon: Icon = Info, title, description, action }) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-10 flex flex-col items-center justify-center gap-3 text-center">
      <div className="w-12 h-12 rounded-lg bg-primary-container text-primary flex items-center justify-center">
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="font-title text-title-lg text-on-surface">{title}</h3>
      <p className="font-body text-body-md text-on-surface-variant max-w-md">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function AlertBanner({ type = 'info', title, message, onClose }) {
  const styles = {
    success: {
      wrap: 'bg-green-container border-green/30 text-on-green-container',
      Icon: CheckCircle2,
    },
    warning: {
      wrap: 'bg-orange-container border-orange/30 text-on-orange-container',
      Icon: AlertTriangle,
    },
    error: {
      wrap: 'bg-error-container border-error/30 text-on-error-container',
      Icon: AlertTriangle,
    },
    info: {
      wrap: 'bg-primary-container border-secondary/30 text-primary',
      Icon: Info,
    },
  };
  const cfg = styles[type] || styles.info;
  const Icon = cfg.Icon;

  return (
    <div className={`border rounded-lg px-4 py-3 flex items-start justify-between gap-3 ${cfg.wrap}`}>
      <div className="flex items-start gap-2.5">
        <Icon className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="flex flex-col gap-0.5">
          {title && <span className="font-title text-title-sm">{title}</span>}
          <span className="font-body text-body-sm">{message}</span>
        </div>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-black/5 transition-colors"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  const btnClass =
    variant === 'danger'
      ? 'bg-danger hover:bg-error text-white'
      : 'bg-secondary hover:bg-primary text-white';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px] p-4">
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-xl max-w-md w-full p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-md bg-orange-container text-orange flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="flex flex-col gap-1">
            <h3 className="font-title text-title-lg text-on-surface">{title}</h3>
            <p className="font-body text-body-md text-on-surface-variant">{description}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-4 py-2 rounded border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low font-label text-label-md transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 rounded font-label text-label-md transition-colors inline-flex items-center gap-2 ${btnClass}`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
