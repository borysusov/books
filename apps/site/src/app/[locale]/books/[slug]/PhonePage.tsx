import type { Strip } from '@books/page-curl/crop';
import type { Rect } from '@books/page-curl/frame';
import { stripGradient } from '../../../../opening/phone';
import { Picture } from '../../../../opening/Picture';

/** A Page's picture at `place` on its part of the screen, `strips` over it: as the curl's texture draws it. */
export function PhonePage({
  place,
  copy,
  blur,
  strips,
}: {
  place: Rect;
  copy?: string;
  blur: string;
  strips: Strip[];
}) {
  return (
    <span className="phone-page" style={{ backgroundImage: `url(${blur})` }}>
      {copy && (
        <span
          className="phone-copy"
          style={{ marginLeft: place.x, marginTop: place.y, width: place.w, height: place.h }}
        >
          <Picture key={copy} source={copy} blur={blur} />
        </span>
      )}
      {strips.map((strip) => {
        const { x, y, w, h } = strip.r;
        const style = { left: x, top: y, width: w, height: h, background: stripGradient(strip) };
        return <span key={strip.to} className="phone-strip" style={style} />;
      })}
    </span>
  );
}
