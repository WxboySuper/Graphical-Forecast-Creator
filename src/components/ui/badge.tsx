/**
 * Badge primitive. Provides the shared labeled status surface with the supported
 * visual variants used throughout the application.
 */
import * as React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'secondary' | 'destructive' | 'success' | 'warning' | 'outline';
}

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
          {
            'border-transparent bg-primary text-primary-foreground hover:bg-primary-hover':
              variant === 'default',
            'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary-hover':
              variant === 'secondary',
            'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive-hover':
              variant === 'destructive',
            'border-transparent bg-success text-success-foreground hover:bg-success-hover':
              variant === 'success',
            'border-transparent bg-warning text-warning-foreground hover:bg-warning-hover':
              variant === 'warning',
            'text-foreground': variant === 'outline',
          },
          className
        )}
        {...props}
      />
    );
  }
);
Badge.displayName = 'Badge';

export { Badge };