'use client';

import { useEffect } from 'react';
import { showShelf } from '../opening/position-memory';

/** On the home screen: a Book opened from the Shelf always starts over, with the Opening and the Cover Turn (#195). */
export function ForgetPositions() {
  useEffect(showShelf, []);
  return null;
}
