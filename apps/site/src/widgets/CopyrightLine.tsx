import type { ComponentProps } from 'react';
import { NewTabLabel } from '../components/NewTabLabel';
import { OwnerText } from '../components/OwnerText';

/**
 * The home screen's bottom line: the © text, then the publisher's Instagram link when the store has its address (#394),
 * then the contact address itself, as a `mailto:` link does nothing where the browser has no mail app (#407). The links'
 * labels are the same in every Site language, so they are not Owner text.
 */
export function CopyrightLine({
  texts,
  instagramUrl,
  email,
}: Pick<ComponentProps<typeof OwnerText>, 'texts'> & { instagramUrl?: string; email: string }) {
  return (
    <footer>
      {Object.values(texts).some(Boolean) && (
        <>
          <OwnerText as="span" texts={texts} />
          {' · '}
        </>
      )}
      {instagramUrl && (
        <>
          <a href={instagramUrl} target="_blank" rel="noopener">
            <NewTabLabel text="Instagram ↗" />
          </a>
          {' · '}
        </>
      )}
      <a href={`mailto:${email}`}>{email}</a>
    </footer>
  );
}
