'use client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  buttonVariants,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useEditor } from './Editor.tsx';

/**
 * The strip across the top of every edit Screen. Left: `back` (the Book screen's back control), "Edit mode" and the save
 * status. Right: Discard behind a confirm and Publish, both inactive while the Draft equals the published document, then
 * `children` (ⓘ, the language switcher) and the account menu. On a phone the status is a dot and Discard is in the
 * account menu (`.edit-bar` in the app's edit.css).
 */
export function EditBar({
  email,
  signOut,
  back,
  children,
}: {
  email: string;
  signOut: () => Promise<void>;
  back?: ReactNode;
  children?: ReactNode;
}) {
  const { status, differs, publish, discard } = useEditor();
  const t = useTranslations('Edit');
  const [confirming, setConfirming] = useState(false);
  // follows the Book screen's Switch too: Next syncs history.replaceState into it
  const publicPath = usePathname().replace(/\/edit(?=\/|$)/, '');
  return (
    <header className="edit-bar">
      <div>
        {back}
        <span className="edit-title">{t('title')}</span>
        <span role="status" className="secondary" data-status={status}>
          <span>
            <SaveStatus />
          </span>
        </span>
      </div>
      <div>
        <Button variant="ghost" className="edit-discard" disabled={!differs} onClick={() => setConfirming(true)}>
          {t('discard')}
        </Button>
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogTitle>{t('discardConfirm')}</AlertDialogTitle>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirming(false);
                  void discard();
                }}
              >
                {t('discard')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button disabled={!differs} onClick={() => void publish()}>
          {t('publish')}
        </Button>
        {children}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />} aria-label={t('account')}>
            <span aria-hidden className="avatar">
              {email[0]?.toUpperCase()}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{email}</DropdownMenuLabel>
              <DropdownMenuLinkItem closeOnClick render={<a href={publicPath} />}>
                {t('viewSite')}
              </DropdownMenuLinkItem>
              <DropdownMenuItem className="edit-discard-item" disabled={!differs} onClick={() => setConfirming(true)}>
                {t('discard')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void signOut()}>{t('signOut')}</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

/** The save status in words; an error has its way out: "Try again", or a link to sign in. */
function SaveStatus() {
  const { status, retry } = useEditor();
  const t = useTranslations('Edit');
  const locale = useLocale();
  if (status === 'idle') return null;
  if (status === 'failed')
    return t.rich('failed', {
      retry: (label) => (
        <Button variant="link" onClick={retry}>
          {label}
        </Button>
      ),
    });
  if (status === 'unauthorized')
    // a new tab, so the typed text stays here; leaving the field after signing in saves it
    return t.rich('unauthorized', {
      link: (label) => (
        <a href={`/${locale}/sign-in`} target="_blank" className={buttonVariants({ variant: 'link' })}>
          {label}
        </a>
      ),
    });
  return t(status);
}
