/**
 * Tooltip primitive tests. Verify the converted tooltip content wrapper
 * forwards its ref to the rendered element.
 */
import {
  createElement as mockCreateElement,
  createRef,
  forwardRef as mockForwardRef,
  type HTMLAttributes,
  type JSX,
  type ReactNode,
  type Ref,
} from 'react';
import { render, screen } from '@testing-library/react';
import { TooltipContent } from './tooltip';

jest.mock('@radix-ui/react-tooltip', () => {
  const forward = (tag: keyof JSX.IntrinsicElements, displayName: string) =>
    Object.assign(
      mockForwardRef(({ children, ...props }: HTMLAttributes<HTMLElement> & { sideOffset?: number }, ref: Ref<HTMLElement>) => {
        delete props.sideOffset;
        return mockCreateElement(tag, { ...props, ref }, children);
      }),
      { displayName }
    );

  const passthrough = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

  return {
    Provider: passthrough,
    Root: passthrough,
    Trigger: forward('button', 'TooltipTrigger'),
    Portal: passthrough,
    Content: forward('div', 'TooltipContent'),
  };
});

describe('Tooltip primitives', () => {
  it('forwards its ref through the converted content wrapper', () => {
    const ref = createRef<HTMLDivElement>();

    render(
      <TooltipContent ref={ref} data-testid="tooltip-content">
        Trim options
      </TooltipContent>
    );

    expect(ref.current).toBe(screen.getByTestId('tooltip-content'));
    expect(TooltipContent.displayName).toBe('TooltipContent');
  });
});
