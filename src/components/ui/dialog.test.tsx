/**
 * Dialog primitive tests. Verify the converted Radix wrappers forward refs to
 * their rendered elements while preserving display metadata.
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
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
} from './dialog';

jest.mock('@radix-ui/react-dialog', () => {
  const forward = (tag: keyof JSX.IntrinsicElements, displayName: string) =>
    Object.assign(
      mockForwardRef(({ children, ...props }: HTMLAttributes<HTMLElement>, ref: Ref<HTMLElement>) =>
        mockCreateElement(tag, { ...props, ref }, children)
      ),
      { displayName }
    );

  const passthrough = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

  return {
    Root: passthrough,
    Trigger: forward('button', 'DialogTrigger'),
    Portal: passthrough,
    Close: forward('button', 'DialogClose'),
    Overlay: forward('div', 'DialogOverlay'),
    Content: forward('div', 'DialogContent'),
    Title: forward('h2', 'DialogTitle'),
    Description: forward('p', 'DialogDescription'),
  };
});

describe('Dialog primitives', () => {
  it('forwards refs through the converted wrappers', () => {
    const overlayRef = createRef<HTMLDivElement>();
    const contentRef = createRef<HTMLDivElement>();
    const titleRef = createRef<HTMLHeadingElement>();
    const descriptionRef = createRef<HTMLParagraphElement>();

    render(
      <>
        <DialogOverlay ref={overlayRef} data-testid="dialog-overlay" />
        <DialogContent ref={contentRef} data-testid="dialog-content">
          <DialogTitle ref={titleRef}>Reset drawings</DialogTitle>
          <DialogDescription ref={descriptionRef}>This clears the workspace.</DialogDescription>
        </DialogContent>
      </>
    );

    expect(overlayRef.current).toBe(screen.getByTestId('dialog-overlay'));
    expect(contentRef.current).toBe(screen.getByTestId('dialog-content'));
    expect(titleRef.current).toBe(screen.getByText('Reset drawings'));
    expect(descriptionRef.current).toBe(screen.getByText('This clears the workspace.'));
    expect(DialogOverlay.displayName).toBe('DialogOverlay');
    expect(DialogContent.displayName).toBe('DialogContent');
    expect(DialogTitle.displayName).toBe('DialogTitle');
    expect(DialogDescription.displayName).toBe('DialogDescription');
  });

  it('keeps header and footer display names for dialog child partitioning', () => {
    render(
      <DialogContent>
        <DialogHeader>Header</DialogHeader>
        <DialogFooter>Footer</DialogFooter>
      </DialogContent>
    );

    expect(screen.getByText('Header')).toHaveClass('flex', 'flex-col', 'space-y-1.5');
    expect(screen.getByText('Footer')).toHaveClass('flex', 'flex-col-reverse', 'sm:flex-row');
    expect(DialogHeader.displayName).toBe('DialogHeader');
    expect(DialogFooter.displayName).toBe('DialogFooter');
  });
});
