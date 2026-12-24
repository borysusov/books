import { cn } from 'cn';
import { Separator } from '#components/separator';

// Restyled ("Design"): a pill as the Buttons are, its parts side by side. shadcn's vertical group, text part and select
// rules are left out: nothing uses them.
function ButtonGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="button-group"
      className={cn(
        'flex w-fit max-w-full items-stretch rounded-full *:focus-visible:relative *:focus-visible:z-10 [&>*:not(:first-child)]:rounded-l-none [&>*:not(:last-child)]:rounded-r-none',
        className,
      )}
      {...props}
    />
  );
}

function ButtonGroupSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="button-group-separator"
      orientation="vertical"
      className={cn('relative self-stretch bg-current', className)}
      {...props}
    />
  );
}

export { ButtonGroup, ButtonGroupSeparator };
