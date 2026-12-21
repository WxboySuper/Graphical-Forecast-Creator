/**
 * Tabs primitive tests. Verify the converted Radix wrappers forward refs to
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
import { TabsContent, TabsList, TabsTrigger } from './tabs';

jest.mock('@radix-ui/react-tabs', () => {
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
    List: forward('div', 'TabsList'),
    Trigger: forward('button', 'TabsTrigger'),
    Content: forward('div', 'TabsContent'),
  };
});

describe('Tabs primitives', () => {
  it('forwards refs through the converted wrappers', () => {
    const listRef = createRef<HTMLDivElement>();
    const triggerRef = createRef<HTMLButtonElement>();
    const contentRef = createRef<HTMLDivElement>();

    render(
      <>
        <TabsList ref={listRef} data-testid="tabs-list" />
        <TabsTrigger ref={triggerRef} value="layers">Layers</TabsTrigger>
        <TabsContent ref={contentRef} value="layers" data-testid="tabs-content">Layer tools</TabsContent>
      </>
    );

    expect(listRef.current).toBe(screen.getByTestId('tabs-list'));
    expect(triggerRef.current).toBe(screen.getByRole('button', { name: 'Layers' }));
    expect(contentRef.current).toBe(screen.getByTestId('tabs-content'));
    expect(TabsList.displayName).toBe('TabsList');
    expect(TabsTrigger.displayName).toBe('TabsTrigger');
    expect(TabsContent.displayName).toBe('TabsContent');
  });
});
