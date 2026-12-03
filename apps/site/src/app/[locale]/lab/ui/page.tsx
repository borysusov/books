import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@books/ui';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { pseudoEnabled } from '../../../../i18n/routing';

const variants = ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'] as const;

/** Dev-only gallery of `@books/ui` for reviewing the theme in screenshots; English only, like `/lab/viewer`. */
export default function LabUiScreen() {
  // routed in dev and in preview builds (e2e), 404 in production
  if (!pseudoEnabled) notFound();
  return (
    <main className="screen mx-auto grid max-w-3xl content-start gap-10">
      <h1>@books/ui</h1>

      <Section title="Button">
        {variants.map((v) => (
          <Button key={v} variant={v}>
            {v}
          </Button>
        ))}
        <Button disabled>disabled</Button>
        <Button variant="secondary" size="icon" aria-label="About this Book">
          <span aria-hidden>ⓘ</span>
        </Button>
        <Button variant="secondary">
          A much longer label, to see how a button grows with its text
        </Button>
      </Section>

      <Section title="Dropdown menu">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>Options</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuGroup>
              <DropdownMenuLabel>Book</DropdownMenuLabel>
              <DropdownMenuItem>Share</DropdownMenuItem>
              <DropdownMenuItem>Duplicate</DropdownMenuItem>
              <DropdownMenuItem disabled>Publish (disabled)</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem defaultChecked>Show the Preview</DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup defaultValue="spread">
              <DropdownMenuRadioItem value="page">One Page</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="spread">Spread</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Section>

      <Section title="Dialog">
        <Dialog>
          <DialogTrigger render={<Button variant="secondary" />}>Dialog over the whole Screen</DialogTrigger>
          <DialogContent closeLabel="Close">
            <div className="mx-auto grid max-w-[36rem] gap-2 text-center">
              <DialogTitle>About this Book</DialogTitle>
              <p>Placeholder description of a Book, as the Book info shows it.</p>
            </div>
          </DialogContent>
        </Dialog>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}
