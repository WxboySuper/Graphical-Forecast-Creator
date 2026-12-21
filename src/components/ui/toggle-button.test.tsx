/**
 * ToggleButton primitive tests. Verify required `pressed` semantics, default
 * button type, `data-state`, ref forwarding, and variant composition.
 */
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToggleButton } from './toggle-button';

describe('ToggleButton', () => {
  it('renders type="button", aria-pressed, and data-state reflecting pressed prop', () => {
    const { rerender } = render(<ToggleButton pressed={false}>Draw</ToggleButton>);

    const button = screen.getByRole('button', { name: 'Draw' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveAttribute('data-state', 'off');

    rerender(<ToggleButton pressed>Draw</ToggleButton>);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('data-state', 'on');
  });

  it('forwards ref, invokes onClick, and respects disabled state', async () => {
    const user = userEvent.setup();
    const ref = React.createRef<HTMLButtonElement>();
    const onClick = jest.fn();

    const { rerender } = render(
      <ToggleButton ref={ref} pressed={false} onClick={onClick}>
        Pan
      </ToggleButton>
    );

    const button = screen.getByRole('button', { name: 'Pan' });
    expect(ref.current).toBe(button);

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <ToggleButton ref={ref} pressed={false} onClick={onClick} disabled>
        Pan
      </ToggleButton>
    );
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('composes shared buttonVariants base and size classes with pressed-state modifiers', () => {
    const { rerender } = render(
      <ToggleButton pressed={false} variant="default" size="sm">
        Default
      </ToggleButton>
    );

    const button = screen.getByRole('button', { name: 'Default' });
    expect(button).toHaveClass('ui-button', 'h-9', 'px-3', 'border-border', 'data-[state=on]:bg-primary');

    rerender(
      <ToggleButton pressed variant="outline" size="icon">
        Default
      </ToggleButton>
    );
    expect(button).toHaveClass('ui-button', 'h-10', 'w-10', 'bg-transparent', 'data-[state=on]:bg-accent');

    rerender(
      <ToggleButton pressed variant="ghost" size="none">
        Default
      </ToggleButton>
    );
    expect(button).toHaveClass('ui-button', 'bg-transparent', 'data-[state=on]:bg-accent');
    expect(button).not.toHaveClass('h-10');
  });

  it('supports unstyled variant and none size without adding ui-button chrome', () => {
    render(
      <ToggleButton pressed variant="unstyled" size="none" className="custom-toggle">
        Custom
      </ToggleButton>
    );

    const button = screen.getByRole('button', { name: 'Custom' });
    expect(button).toHaveClass('custom-toggle');
    expect(button).not.toHaveClass('ui-button');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('data-state', 'on');
  });
});
