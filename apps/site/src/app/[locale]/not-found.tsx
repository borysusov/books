import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';

export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <main className="screen message">
      <h1>{t('title')}</h1>
      <p className="secondary">{t('body')}</p>
      <Link href={`/${useLocale()}`}>{t('home')}</Link>
    </main>
  );
}
