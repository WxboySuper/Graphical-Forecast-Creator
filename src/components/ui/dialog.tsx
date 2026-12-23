/**
 * Shared dialog primitives built on Radix UI. These exports provide styled
 * dialog structure and accessibility behavior without owning product state.
 */
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = ({
  className,
  stacked = false,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & {
  /** Lets the caller's stacked overlay class own the overlay z-index. */
  stacked?: boolean;
}) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 bg-black/80 data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out',
      !stacked && 'z-modal',
      className
    )}
    {...props}
  />
);
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DIALOG_FOOTER_DISPLAY_NAME = 'DialogFooter';

/** Returns true when a dialog child is the shared footer shell. */
const isDialogFooter = (child: React.ReactNode): boolean => (
  React.isValidElement(child)
  && (child.type as { displayName?: string }).displayName === DIALOG_FOOTER_DISPLAY_NAME
);

/** Splits dialog body content from footers so action buttons stay pinned while body scrolls. */
const partitionDialogChildren = (children: React.ReactNode) => {
  const body: React.ReactNode[] = [];
  const footers: React.ReactNode[] = [];

  React.Children.forEach(children, (child) => {
    if (isDialogFooter(child)) {
      footers.push(child);
      return;
    }
    body.push(child);
  });

  return { body, footers };
};

type DialogContentProps = React.ComponentProps<typeof DialogPrimitive.Content> & {
  overlayClassName?: string;
};

const DialogContent = ({
  className,
  children,
  overlayClassName,
  ref,
  ...props
}: DialogContentProps) => {
  const { body, footers } = partitionDialogChildren(children);

  return (
  <DialogPortal>
    <DialogOverlay className={overlayClassName} stacked={Boolean(overlayClassName)} />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed left-[50%] top-[50%] flex w-[calc(100%-1.5rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] flex-col gap-4 overflow-hidden rounded-lg border border-border bg-background p-4 shadow-lg duration-200 data-[state=open]:animate-scale-in sm:p-6',
        'max-h-[min(90dvh,calc(100%-1.5rem))]',
        // Stacked confirms sit above their parent overlay; one z utility wins, not CSS source order.
        overlayClassName ? 'z-[10001]' : 'z-modal',
        className
      )}
      {...props}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain pr-1">
        {body}
      </div>
      {footers}
      <DialogPrimitive.Close className="absolute right-3 top-3 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground sm:right-4 sm:top-4">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  );
};
DialogContent.displayName = DialogPrimitive.Content.displayName;

/** Builds a dialog section wrapper that merges its base layout classes with caller classes. */
const createDialogSection = (displayName: string, baseClassName: string) => {
  const DialogSection = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div className={cn(baseClassName, className)} {...props} />
  );
  DialogSection.displayName = displayName;
  return DialogSection;
};

/** Renders the title and supporting content area for a dialog. */
const DialogHeader = createDialogSection(
  'DialogHeader',
  'flex flex-col space-y-1.5 text-center sm:text-left'
);

/** Renders the action area for a dialog. */
const DialogFooter = createDialogSection(
  'DialogFooter',
  'flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2'
);

const DialogTitle = ({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      'text-lg font-semibold leading-none tracking-tight text-foreground',
      className
    )}
    {...props}
  />
);
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = ({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground', className)}
    {...props}
  />
);
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
