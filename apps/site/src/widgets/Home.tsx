import type { ReactNode } from 'react';
import { ScreenFade } from '../opening/Opening';
import { LanguageSwitcher } from '../components/LanguageSwitcher';

/**
 * The home screen's fixed layout (docs/plan.md "Edit mode", Layout), shared by the public and the edit Screen.
 * `bar`: the edit Screen's strip, which holds the language switcher; the public Screen has it in the corner.
 */
export function Home({ bar, children }: { bar?: ReactNode; children: ReactNode }) {
  return (
    <ScreenFade under>
      <main className="screen home">
        {bar ?? (
          <div className="corner">
            <LanguageSwitcher />
          </div>
        )}
        {children}
      </main>
    </ScreenFade>
  );
}
