/**
 * ToggleButton primitive. Enforces an explicit boolean `pressed` state on toggle
 * controls, wiring `aria-pressed`, `data-state`, and a safe default `type="button"`.
 */
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const toggleButtonVariants = cva('', {
  variants: {
    variant: {
      default:
        'ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-border bg-background text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
      outline:
        'ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-border bg-transparent text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:border-primary data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
      ghost:
        'ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md bg-transparent text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
      unstyled: '',
    },
    size: {
      default: 'h-10 px-4 py-2',
      sm: 'h-9 rounded-md px-3',
      icon: 'h-10 w-10',
      none: '',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'default',
  },
});

export interface ToggleButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'>,
    VariantProps<typeof toggleButtonVariants> {
  /** Whether the toggle control is currently active/pressed. */
  pressed: boolean;
}

const ToggleButton = React.forwardRef<HTMLButtonElement, ToggleButtonProps>(
  ({ className, variant, size, pressed, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(toggleButtonVariants({ variant, size }), className)}
      {...props}
      aria-pressed={pressed}
      data-state={pressed ? 'on' : 'off'}
    />
  )
);
ToggleButton.displayName = 'ToggleButton';

export { ToggleButton, toggleButtonVariants };
