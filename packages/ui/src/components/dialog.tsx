'use client';

// Restyled ("Design", the Book info): a box in the middle of the Screen over a dark veil, clear of the edges and the safe
// area; it scrolls when it is taller. It rises as it fades in, and under reduced motion only fades. The veil has no blur,
// which made the curl skip frames (#258), and lets a finger only pinch, so none pans the page behind it (#391).

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cn } from 'cn';

import { Button } from '#components/button';
import { XIcon } from 'lucide-react';

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogContent({
  className,
  children,
  closeLabel,
  ...props
}: DialogPrimitive.Popup.Props & {
  /** Accessible name of the ✕ button, in the Site language. */
  closeLabel: string;
}) {
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 touch-pinch-zoom bg-black/40 transition-opacity duration-250 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          // centred by margins, not a transform, so the rise below has `translate` to itself
          'fixed inset-0 z-50 m-auto h-fit w-[min(31rem,calc(100%_-_2rem_-_env(safe-area-inset-left)_-_env(safe-area-inset-right)))] max-h-[calc(100dvh_-_2rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-2xl bg-popover px-6 pt-12 pb-8 sm:px-8 text-base text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none',
          'transition duration-250 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-safe:data-ending-style:translate-y-6 motion-safe:data-starting-style:translate-y-6',
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          data-slot="dialog-close"
          render={<Button variant="ghost" size="icon" className="absolute top-1 right-1" />}
        >
          <XIcon />
          <span className="sr-only">{closeLabel}</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-lg font-semibold text-foreground', className)}
      {...props}
    />
  );
}

export { Dialog, DialogContent, DialogTitle, DialogTrigger };
