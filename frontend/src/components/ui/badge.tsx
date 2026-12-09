import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium transition-colors focus:outline-none',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]',
        secondary:
          'border-[var(--fh-border)] bg-[var(--fh-surface-muted)] text-[var(--fh-text-secondary)]',
        destructive:
          'border-transparent bg-[var(--fh-danger)] text-white',
        outline:
          'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
