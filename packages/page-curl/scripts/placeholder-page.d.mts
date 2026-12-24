export type PlaceholderCover = { background: string; ink: string; grid: string; major: string; ring: string };
export const DARK_COVER: PlaceholderCover;
export function placeholderPage(
  n: number,
  options: {
    width: number;
    height: number;
    pixelWidth?: number;
    pixelHeight?: number;
    cover?: PlaceholderCover;
    label?: string;
  },
): string;
