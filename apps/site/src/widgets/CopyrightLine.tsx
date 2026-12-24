import type { ComponentProps } from 'react';
import { NewTabLabel } from '../components/NewTabLabel';
import { OwnerText } from '../components/OwnerText';

/**
 * The home screen's bottom line: the © text, then the publisher's Instagram link when the store has its address (#394).
 * The link's label is the same in every Site language, so it is not Owner text. Nothing with neither.
 */
export function CopyrightLine({
  texts,
  instagramUrl,
}: Pick<ComponentProps<typeof OwnerText>, 'texts'> & { instagramUrl?: string }) {
  if (!instagramUrl) return <OwnerText as="footer" texts={texts} />;
  return (
    <footer>
      <OwnerText as="span" texts={texts} />
      {Object.values(texts).some(Boolean) && ' · '}
      <a href={instagramUrl} target="_blank" rel="noopener">
        <NewTabLabel text="Instagram ↗" />
      </a>
    </footer>
  );
}
