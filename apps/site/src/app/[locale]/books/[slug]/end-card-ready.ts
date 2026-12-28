import { useEffect, useState } from 'react';
import { loadPastedown, type Pastedown } from '../../../../end-card';

/**
 * Draws the End card and loads its Pastedown (#424) unseen under the Pages, before a Turn can show them: `unseen`, once
 * the Book first lies still, or for a reader who Turns on and on. Never while the card shows (`seen`): a blurred one
 * would turn sharp in the middle of its Turn. `drawn`: the card is drawn. `ready`: its picture is in too, or has failed;
 * the curl makes no Turn that shows the card before (#425).
 */
export function useEndCardReady(
  pastedown: Pastedown | undefined,
  { unseen, seen }: { unseen: boolean; seen: boolean },
) {
  const [drawn, setDrawn] = useState(false);
  if (!drawn && (unseen || seen)) setDrawn(true);
  const [settled, setSettled] = useState<Pastedown>();
  useEffect(() => {
    if (!unseen || !pastedown) return;
    let still = true;
    void loadPastedown(pastedown, () => still).then(() => still && setSettled(pastedown));
    return () => {
      still = false;
    };
  }, [unseen, pastedown]);
  return { drawn, ready: drawn && settled === pastedown };
}
