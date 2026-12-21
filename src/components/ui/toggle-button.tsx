/**
 * ToggleButton primitive. Enforces an explicit boolean `pressed` state on toggle
 * controls, wiring `aria-pressed`, `data-state`, and a safe default `type="button"`.
 */
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { buttonVariants } from './button';

const toggleStateVariants = cva('', {
  variants: {
    variant: {
      default:
        'text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground',
      outline:
        'bg-transparent text-foreground data-[state=on]:border-primary data-[state=on]:bg-accent data-[state=on]:text-accent-foreground',
      ghost:
        'bg-transparent text-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground',
      unstyled: '',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

export type ToggleButtonVariant = NonNullable<VariantProps<typeof toggleStateVariants>['variant']>;
export type ToggleButtonSize = 'default' | 'sm' | 'icon' | 'none';

const buttonBaseVariantMap: Record<Exclude<ToggleButtonVariant, 'unstyled'>, 'outline' | 'ghost'> = {
  default: 'outline',
  outline: 'outline',
  ghost: 'ghost',
};

const toggleButtonVariants = ({
  variant = 'default',
  size = 'default',
  className,
}: {
  variant?: ToggleButtonVariant | null;
  size?: ToggleButtonSize | null;
  className?: string;
} = {}): string => {
  const resolvedVariant = variant ?? 'default';
  const resolvedSize = size ?? 'default';

  if (resolvedVariant === 'unstyled') {
    return cn(className);
  }

  return cn(
    buttonVariants({
      variant: buttonBaseVariantMap[resolvedVariant],
      size: resolvedSize === 'none' ? null : resolvedSize,
    }),
    toggleStateVariants({ variant: resolvedVariant }),
    className
  );
};

export interface ToggleButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> {
  variant?: ToggleButtonVariant | null;
  size?: ToggleButtonSize | null;
  /** Whether the toggle control is currently active/pressed. */
  pressed: boolean;
}

const ToggleButton = React.forwardRef<HTMLButtonElement, ToggleButtonProps>(
  ({ className, variant, size, pressed, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={toggleButtonVariants({ variant, size, className })}
      {...props}
      aria-pressed={pressed}
      data-state={pressed ? 'on' : 'off'}
    />
  )
);
ToggleButton.displayName = 'ToggleButton';

export { ToggleButton, toggleButtonVariants };
