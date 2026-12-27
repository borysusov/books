'use client';

// Restyled ("Design", the Book info, owner 2026-12-03): a box in the middle of the Screen over a soft dark veil that
// dims everything evenly, one motion with the box (#519; no blur: a blur over the curl's WebGL canvas skipped frames, #258; a finger on it never pans the page, #391); at most as wide as a 27rem reading column and 2rem on each side (#427; 1.5rem on a phone), 1rem clear of the edges and the safe area, its content
// scrolled when it is taller. A 44 px ✕ at the top right with a label the caller translates. It rises a little as
// it fades in, and under reduced motion only fades. No header or footer: nothing uses them.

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

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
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

export { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger };
