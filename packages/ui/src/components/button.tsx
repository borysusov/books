import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

// Restyled ("Design"): pill shape, 1rem text, every size at least 44×44 px, long labels wrap, no dark variant.
// `transition`, not shadcn's `transition-all`: that also delays `visibility`, so a button under a hidden parent stayed
// visible for 150 ms (the End card's button beside the Switch cube, #226).
const buttonVariants = cva(
  "group/button inline-flex max-w-full shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-center text-base font-medium transition outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        // darker on hover, so the white label keeps its contrast
        default: 'bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary),black_10%)]',
        outline:
          'border-border bg-background text-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'text-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground',
        destructive:
          'bg-secondary text-destructive hover:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_5%)] focus-visible:border-destructive/40 focus-visible:ring-destructive/20',
        // no colours of its own: it takes those of what it lies in, such as a ButtonGroup in one colour
        plain:
          'text-inherit focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-5 focus-visible:outline-current active:not-aria-[haspopup]:translate-y-0',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // min-height, not height: a label of any length wraps onto more lines instead of clipping
        default: 'min-h-11 gap-2 px-5 py-2 has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4',
        icon: 'size-11 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

/** A link that looks like a Button and stays a link: Base UI's `render` would give it the button role. */
function ButtonLink({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<'a'> & VariantProps<typeof buttonVariants>) {
  return (
    <a data-slot="button" className={cn('no-underline', buttonVariants({ variant, size, className }))} {...props} />
  );
}

export { Button, ButtonLink, buttonVariants };
