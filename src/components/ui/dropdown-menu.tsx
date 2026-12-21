/**
 * Shared dropdown-menu primitives built on Radix UI. The exports provide the
 * styled menu, item, label, separator, and submenu building blocks used across
 * GFC without owning application-specific menu state.
 */
import * as React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, ChevronRight, Circle } from 'lucide-react';
import { cn } from '../../lib/utils';

// Map status notices occupy 1300 and 1400; dropdowns must remain interactive above them.
export const DROPDOWN_Z_INDEX = 1401;
export const DROPDOWN_SUBMENU_Z_INDEX = 1402;

const DropdownMenu = DropdownMenuPrimitive.Root;

const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

const DropdownMenuGroup = DropdownMenuPrimitive.Group;

const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

const DropdownMenuSubTrigger = ({
  className,
  inset,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
  inset?: boolean;
}) => (
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      'flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=open]:bg-accent [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
      inset && 'pl-8',
      className
    )}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto" />
  </DropdownMenuPrimitive.SubTrigger>
);
DropdownMenuSubTrigger.displayName = DropdownMenuPrimitive.SubTrigger.displayName;

type DropdownContentPrimitive =
  | typeof DropdownMenuPrimitive.Content
  | typeof DropdownMenuPrimitive.SubContent;

type DropdownContentOptions = {
  zIndex: number;
  baseClassName: string;
  portal?: boolean;
  sideOffset?: number;
};

/** Builds a styled dropdown content wrapper with optional portal and default side offset. */
const createDropdownContent = <P extends DropdownContentPrimitive>(
  Primitive: P,
  { zIndex, baseClassName, portal = false, sideOffset }: DropdownContentOptions,
) => {
  const Content = ({
    className,
    style,
    ref,
    ...props
  }: React.ComponentProps<P>) => {
    const contentProps = sideOffset === undefined
      ? props
      : { ...props, sideOffset: (props as { sideOffset?: number }).sideOffset ?? sideOffset };
    const PrimitiveComponent = Primitive as React.ElementType;
    const content = (
      <PrimitiveComponent
        ref={ref}
        {...contentProps}
        style={{ ...style, zIndex }}
        className={cn(baseClassName, className)}
      />
    );
    return portal ? <DropdownMenuPrimitive.Portal>{content}</DropdownMenuPrimitive.Portal> : content;
  };
  Content.displayName = Primitive.displayName;
  return Content;
};

const DropdownMenuSubContent = createDropdownContent(DropdownMenuPrimitive.SubContent, {
  zIndex: DROPDOWN_SUBMENU_Z_INDEX,
  baseClassName: 'z-dropdown min-w-[8rem] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-fade-in',
});

const DropdownMenuContent = createDropdownContent(DropdownMenuPrimitive.Content, {
  zIndex: DROPDOWN_Z_INDEX,
  baseClassName: 'z-dropdown min-w-[8rem] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-fade-in',
  portal: true,
  sideOffset: 4,
});

const DropdownMenuItem = ({
  className,
  inset,
  ref,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean;
}) => (
  <DropdownMenuPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0',
      inset && 'pl-8',
      className
    )}
    {...props}
  />
);
DropdownMenuItem.displayName = DropdownMenuPrimitive.Item.displayName;

const DROPDOWN_MENU_ITEM_CLASS =
  'relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

/** Builds a checkable or radio dropdown item that renders a leading indicator icon. */
const createDropdownIndicatorItem = <P extends React.ElementType>(
  Primitive: P,
  IndicatorIcon: React.ComponentType<{ className?: string }>,
  iconClassName: string,
) => {
  const DropdownIndicatorItem = ({
    className,
    children,
    ref,
    ...props
  }: React.ComponentProps<P>) => React.createElement(
    Primitive as React.ElementType,
    {
      ...props,
      ref,
      className: cn(DROPDOWN_MENU_ITEM_CLASS, className),
    },
    <span
      key="indicator"
      className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center"
    >
      <DropdownMenuPrimitive.ItemIndicator>
        <IndicatorIcon className={iconClassName} />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>,
    children
  );
  DropdownIndicatorItem.displayName = (Primitive as { displayName?: string }).displayName;
  return DropdownIndicatorItem;
};

const DropdownMenuCheckboxItem = createDropdownIndicatorItem(
  DropdownMenuPrimitive.CheckboxItem,
  Check,
  'h-4 w-4'
);

const DropdownMenuRadioItem = createDropdownIndicatorItem(
  DropdownMenuPrimitive.RadioItem,
  Circle,
  'h-2 w-2 fill-current'
);

const DropdownMenuLabel = ({
  className,
  inset,
  ref,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & {
  inset?: boolean;
}) => (
  <DropdownMenuPrimitive.Label
    ref={ref}
    className={cn(
      'px-2 py-1.5 text-sm font-semibold',
      inset && 'pl-8',
      className
    )}
    {...props}
  />
);
DropdownMenuLabel.displayName = DropdownMenuPrimitive.Label.displayName;

const DropdownMenuSeparator = ({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-border', className)}
    {...props}
  />
);
DropdownMenuSeparator.displayName = DropdownMenuPrimitive.Separator.displayName;

const DropdownMenuShortcut = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) => {
  return (
    <span
      className={cn('ml-auto text-xs tracking-widest opacity-60', className)}
      {...props}
    />
  );
};
DropdownMenuShortcut.displayName = 'DropdownMenuShortcut';

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
};
