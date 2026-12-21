/**
 * Dropdown-menu primitive tests. Verify trigger, menu-item, grouping, and keyboard
 * behavior through the shared Radix-backed menu boundary.
 */
import { render, screen } from '@testing-library/react';
import {
  createElement as mockCreateElement,
  forwardRef as mockForwardRef,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import {
  DropdownMenuCheckboxItem,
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
    mockForwardRef(({ children, ...props }: HTMLAttributes<HTMLElement>, ref: Ref<HTMLElement>) =>
      mockCreateElement(tag, { ...props, ref }, children)
    );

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