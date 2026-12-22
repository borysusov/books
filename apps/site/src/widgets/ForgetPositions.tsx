'use client';

import { useEffect } from 'react';
import { leaveShelf, showShelf } from '../opening/position-memory';

/**
 * On the home screen: a Book opened from the Shelf always starts over, with the Opening and the Cover Turn (#195). It
 * tells Position memory the Shelf shows (the Opening, #11).
 */
export function ForgetPositions() {
  useEffect(() => {
    showShelf();
    // Next hides the home screen it leaves, which runs this cleanup
    return leaveShelf;
  });
  return null;
}
