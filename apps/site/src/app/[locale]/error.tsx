'use client';

import { useTranslations } from 'next-intl';

export default function ErrorScreen({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('Error');
  return (
    <main className="screen message">
      <h1>{t('title')}</h1>
      <p className="secondary">{t('body')}</p>
      <button type="button" onClick={reset}>
        {t('retry')}
      </button>
    </main>
  );
}
