import { notFound } from 'next/navigation';
import { LabViewer } from './LabViewer';

/** Dev-only playground for the viewer inside Next.js. */
export default function LabViewerScreen() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <LabViewer />;
}
