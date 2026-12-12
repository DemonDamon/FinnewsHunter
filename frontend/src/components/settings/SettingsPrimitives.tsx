import React from 'react'
import { cn } from '@/lib/utils'

export function SettingSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus:outline-none',
        checked ? 'bg-[var(--fh-accent)]' : 'bg-[var(--fh-border-strong)]/80',
        disabled && 'cursor-not-allowed opacity-45'
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-xs transition-transform duration-200',
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        )}
      />
    </button>
  )
}

export function SettingsCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string
  description?: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'rounded-xl bg-[var(--fh-surface)] p-5',
        className
      )}
      style={{
        boxShadow: '0 0 0 1px var(--fh-sheet-ring), 0 1px 2px rgba(15, 23, 42, 0.03)',
      }}
    >
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h3 className="text-[14px] font-semibold tracking-tight text-[var(--fh-text)]">
                {title}
              </h3>
            )}
            {description && (
              <p className="mt-0.5 text-[12px] text-[var(--fh-text-secondary)]">
                {description}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function SettingRow({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0',
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--fh-text)]">{label}</div>
        {hint && (
          <div className="mt-0.5 text-[12px] text-[var(--fh-text-secondary)]">{hint}</div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (next: T) => void
}) {
  return (
    <div className="inline-flex items-center rounded-lg bg-[var(--fh-surface-muted)] p-0.5">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              'rounded-[6px] px-3 py-1.5 text-[12px] font-medium transition-all',
              active
                ? 'bg-[var(--fh-surface)] text-[var(--fh-text)]'
                : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
            )}
            style={active ? { boxShadow: 'var(--fh-pill-shadow)' } : undefined}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
