import type { ReactNode } from 'react';
import { ScreenFade } from '../app/[locale]/books/[slug]/BookViewer';
import { LanguageSwitcher } from '../components/LanguageSwitcher';

/** The home screen's fixed layout (docs/plan.md "Edit mode", Layout), shared by the public and the edit Screen. */
export function Home({ children }: { children: ReactNode }) {
  return (
    <ScreenFade>
      <main className="screen home">
        <div className="corner">
          <LanguageSwitcher />
        </div>
        {children}
      </main>
    </ScreenFade>
  );
}
