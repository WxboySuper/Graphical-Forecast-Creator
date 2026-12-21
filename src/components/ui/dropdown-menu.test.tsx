/**
 * Dropdown-menu primitive tests. Verify trigger, menu-item, grouping, and keyboard
 * behavior through the shared Radix-backed menu boundary.
 */
import { render, screen } from '@testing-library/react';
import {
  createElement as mockCreateElement,
  createRef,
  forwardRef as mockForwardRef,
  type HTMLAttributes,
  type JSX,
  type ReactNode,
  type Ref,
} from 'react';
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './dropdown-menu';

jest.mock('@radix-ui/react-dropdown-menu', () => {
  const forward =
    (tag: keyof JSX.IntrinsicElements) =>
    mockForwardRef(({ children, ...props }: HTMLAttributes<HTMLElement> & { sideOffset?: number }, ref: Ref<HTMLElement>) => {
      delete props.sideOffset;
      return mockCreateElement(tag, { ...props, ref }, children);
    });

  const passthrough = ({ children }: { children: ReactNode }) => <div>{children}</div>;

  return {
    Root: passthrough,
    Trigger: forward('button'),
    Group: forward('div'),
    Portal: passthrough,
    Sub: passthrough,
    RadioGroup: forward('div'),
    SubTrigger: Object.assign(forward('button'), { displayName: 'SubTrigger' }),
    SubContent: Object.assign(forward('div'), { displayName: 'SubContent' }),
    Content: Object.assign(forward('div'), { displayName: 'Content' }),
    Item: Object.assign(forward('div'), { displayName: 'Item' }),
    CheckboxItem: Object.assign(forward('div'), { displayName: 'CheckboxItem' }),
    RadioItem: Object.assign(forward('div'), { displayName: 'RadioItem' }),
    ItemIndicator: passthrough,
    Label: Object.assign(forward('div'), { displayName: 'Label' }),
    Separator: Object.assign(forward('hr'), { displayName: 'Separator' }),
  };
});

describe('dropdown menu wrappers', () => {
  test('renders item variants with inset and custom classes', () => {
    render(
      <>
        <DropdownMenuItem inset className="custom-item">Open</DropdownMenuItem>
        <DropdownMenuLabel inset className="custom-label">Options</DropdownMenuLabel>
        <DropdownMenuShortcut className="custom-shortcut">⌘K</DropdownMenuShortcut>
        <DropdownMenuSeparator className="custom-separator" />
      </>
    );

    expect(screen.getByText('Open')).toHaveClass('pl-8', 'custom-item');
    expect(screen.getByText('Options')).toHaveClass('pl-8', 'custom-label');
    expect(screen.getByText('⌘K')).toHaveClass('custom-shortcut');
  });

  test('renders checkbox, radio, and submenu wrappers with indicators', () => {
    render(
      <>
        <DropdownMenuCheckboxItem checked>Checked item</DropdownMenuCheckboxItem>
        <DropdownMenuRadioItem value="one">Radio item</DropdownMenuRadioItem>
        <DropdownMenuSubTrigger inset>More</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>Nested</DropdownMenuSubContent>
      </>
    );

    expect(screen.getByText('Checked item')).toBeInTheDocument();
    expect(screen.getByText('Radio item')).toBeInTheDocument();
    expect(screen.getByText('More')).toHaveClass('pl-8');
    expect(screen.getByText('Nested')).toBeInTheDocument();
  });

  test('forwards refs through every converted wrapper', () => {
    const subTriggerRef = createRef<HTMLDivElement>();
    const subContentRef = createRef<HTMLDivElement>();
    const contentRef = createRef<HTMLDivElement>();
    const itemRef = createRef<HTMLDivElement>();
    const checkboxRef = createRef<HTMLDivElement>();
    const radioRef = createRef<HTMLDivElement>();
    const labelRef = createRef<HTMLDivElement>();
    const separatorRef = createRef<HTMLDivElement>();

    render(
      <>
        <DropdownMenuSubTrigger ref={subTriggerRef}>Submenu</DropdownMenuSubTrigger>
        <DropdownMenuSubContent ref={subContentRef}>Nested</DropdownMenuSubContent>
        <DropdownMenuContent ref={contentRef}>Menu</DropdownMenuContent>
        <DropdownMenuItem ref={itemRef}>Open</DropdownMenuItem>
        <DropdownMenuCheckboxItem ref={checkboxRef} checked>Checked</DropdownMenuCheckboxItem>
        <DropdownMenuRadioItem ref={radioRef} value="one">Radio</DropdownMenuRadioItem>
        <DropdownMenuLabel ref={labelRef}>Label</DropdownMenuLabel>
        <DropdownMenuSeparator ref={separatorRef} data-testid="separator" />
      </>
    );

    expect(subTriggerRef.current).toBe(screen.getByRole('button', { name: 'Submenu' }));
    expect(subContentRef.current).toBe(screen.getByText('Nested'));
    expect(contentRef.current).toBe(screen.getByText('Menu'));
    expect(itemRef.current).toBe(screen.getByText('Open'));
    expect(checkboxRef.current).toBe(screen.getByText('Checked'));
    expect(radioRef.current).toBe(screen.getByText('Radio'));
    expect(labelRef.current).toBe(screen.getByText('Label'));
    expect(separatorRef.current).toBe(screen.getByTestId('separator'));
  });

  test('applies focus-visible ring classes to interactive menu items', () => {
    render(
      <>
        <DropdownMenuItem>Action item</DropdownMenuItem>
        <DropdownMenuCheckboxItem checked>Toggle item</DropdownMenuCheckboxItem>
        <DropdownMenuRadioItem value="a">Choice item</DropdownMenuRadioItem>
        <DropdownMenuSubTrigger>Submenu item</DropdownMenuSubTrigger>
      </>
    );

    for (const label of ['Action item', 'Toggle item', 'Choice item', 'Submenu item']) {
      expect(screen.getByText(label)).toHaveClass(
        'focus-visible:ring-2',
        'focus-visible:ring-ring',
        'focus-visible:ring-inset'
      );
    }
  });
});
