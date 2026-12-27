// GLSL for the turning sheet and the pages underneath. The vertex deformation mirrors
// deformPoint() in math.ts; the fragment shader recomputes d per pixel from the
// flat position (d is linear in it), so shading is exact and shows no mesh facets.
import { EDGE_IMAGE, JOINT, LINEN, PAGES_SHADOW } from './look';

/** A number as GLSL's float. */
const float = (n: number) => n.toFixed(4);

const common = /* glsl */ `
  #define PI 3.141592653589793
  uniform vec2 uP0;      // axis point
  uniform vec2 uN;       // axis normal (towards the lifted part)
  uniform float uR;      // the cylinder's radius
  uniform vec2 uSize;    // sheet size (W, H) in sheet coordinates
  uniform float uLift;   // sin(π · turn progress): 0 flat, 1 half turned, 0 fully turned
  uniform float uStiff;  // the Cover, a stiff board: its angle about the spine (boardAngle); < 0 for a Page's curl
`;

// fragment shaders only
const boardColour = /* glsl */ `
  uniform vec3 uBoard;       // the Board's colour: the hard cover round the Pages, the Cover's main colour, or the Back cover's right of the spine (#468)
  uniform vec3 uSpineColour; // the band along the Cover's spine, which the Board takes up to uSpineW from it (#208)
  uniform float uSpineW;

  // the Board at x (its distance from the spine, either side) with a faint grain, as the End card's in CSS
  vec3 board(float x) {
    float n = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    return (abs(x) < uSpineW ? uSpineColour : uBoard) * (1.0 - 0.1 * n);
  }

  uniform vec2 uCorner;  // the outline's corner radii at the spine and outside (page widths); 0: square
  uniform vec3 uRect;    // the Board's outline: its outer edge's distance from the spine, its bottom and top
  uniform float uCoverW; // the Cover's front Board: its own shape, a little wider than the Board's outline (#198); the Back cover's, on the back Board
  uniform float uInsideW; // the Cover's, whatever is drawn: the Joint's measure on the Board round the Pages
  uniform float uBackSpineW; // the band on the Back cover, its own width; 0 without one
  uniform float uBackLeft; // that band lies along the outer edge, the left one, not the spine
  uniform float uBackBoard; // the stiff Sheet is the back Board (#425): the End card in its frame on the front, the Back cover on the back
  uniform float uSpine;  // the Cover's spine edge, shaded as on the Shelf (page widths); 0 on a Page
  uniform float uPx;     // one CSS px, in page widths
  uniform sampler2D uEdge; // the raised edge (look.ts edgeImage): black and white opacities
  uniform sampler2D uLinen; // the spine band's weave (look.ts linenTile), the same way

  // The look's tones are laid on in sRGB, as CSS blends them: on a dark colour a linear blend shows a brighter white.
  // look() turns the colour into sRGB once for all of them: there and back for each made a Turn's frame 2.5 times as long
  // where there is no graphics card, also on a Page, which has no tones.

  // the raised edge's tone (#422, look.ts) at p of an outline w wide, as CSS cuts its image in nine: p.x is where the
  // point lies on the screen from the spine, so the light keeps its side on either half, and the spine has no edge.
  // Safe in a branch, unlike the other textures (#187): it has no mip levels. None past its fade: a Book's middle, most
  // of what is drawn, costs nothing.
  float raisedEdge(vec2 p, float w) {
    vec2 size = vec2(w, uRect.z - uRect.y) / uPx;
    vec2 a = vec2(abs(p.x), uRect.z - p.y) / uPx; // from the spine and from the top
    float side = min(size.x - a.x, ${float(EDGE_IMAGE / 2)});
    if (min(side, min(a.y, size.y - a.y)) >= ${float(EDGE_IMAGE / 2)}) return 0.0;
    vec2 at = vec2(p.x < 0.0 ? side : ${float(EDGE_IMAGE)} - side,
      a.y < 0.5 * size.y ? min(a.y, ${float(EDGE_IMAGE / 2)}) : ${float(EDGE_IMAGE)} - min(size.y - a.y, ${float(EDGE_IMAGE / 2)}));
    vec2 blackWhite = texture2D(uEdge, at / ${float(EDGE_IMAGE)}).rg;
    return blackWhite.g - blackWhite.r;
  }
  vec3 withTone(vec3 c, float tone) {
    return mix(c, vec3(step(0.0, tone)), abs(tone));
  }

  // the spine band's linen (#423) at p from the spine on the screen: its tile starts at the spine and the outline's top,
  // as the CSS's. 'dx' and 'dy': how p changes from px to px, taken before any branch, for its mip level (#187).
  vec3 withLinen(vec3 c, vec2 p, float band, vec2 dx, vec2 dy) {
    if (abs(p.x) >= band) return c;
    vec2 tile = vec2(1.0, -1.0) / uPx / ${float(LINEN.threads)};
    vec2 blackWhite = texture2DGradEXT(uLinen, (p - vec2(0.0, uRect.z)) * tile, dx * tile, dy * tile).rg;
    return withTone(c, blackWhite.g - blackWhite.r);
  }

  // the Joint's tone (#423, look.ts joint) at x from the spine on the screen, on a Cover w wide
  float joint(float x, float w) {
    float u = (abs(x) / w - ${float(JOINT.centre)}) / ${float(JOINT.half)};
    if (abs(u) >= 1.0) return 0.0;
    float tone = sin(PI * u) * sign(x) - 0.25 * (1.0 + cos(PI * u));
    return ${float(JOINT.strength)} * (tone > 0.0 ? 0.8 * tone : tone);
  }

  // the Pages' soft shadow on the Board round them, a CSS box-shadow's: blurred by a Gaussian, half as black at the
  // Pages' edge as under them. It runs on past the spine, where the other half's Pages or the Cover's fold lie.
  float pagesShadow(vec2 p) {
    vec2 inPages = vec2(1.0 - abs(p.x), min(p.y, uSize.y - p.y)) / uPx; // to the nearest edges, < 0 outside
    vec2 lit = 1.0 / (1.0 + exp(-1.702 * inPages / ${float(PAGES_SHADOW.blur / 2)})); // the Gaussian's integral
    return ${float(2 * PAGES_SHADOW.black)} * lit.x * lit.y;
  }

  // how much of the pixel at p lies in an outline w wide with rounded hardcover corners, as on the Shelf (#198); the
  // left half's outline is mirrored at the spine. Square at the spine (corner.x 0, the Board's) it has no edge there, so
  // the two halves meet without a seam at any pixel ratio (#207). Call it before any branch: it takes a derivative.
  float inOutline(vec2 p, float w, vec2 corner) {
    vec2 a = vec2(abs(p.x), p.y);
    float r = a.x < 0.5 * w ? corner.x : corner.y;
    float lo = corner.x > 0.0 ? 0.0 : -w;
    vec2 halfSize = 0.5 * vec2(w - lo, uRect.z - uRect.y);
    vec2 q = abs(a - vec2(lo + halfSize.x, uRect.y + halfSize.y)) - halfSize + r;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; // signed: < 0 inside
    return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0);
  }

  // the Shelf's spine edge (.cover-picture::after in the site's CSS): dark at the spine, a light ridge, then a faint
  // shade. As a CSS gradient, it blends its stops' premultiplied colours: here (white, opacity)
  vec3 spineEdge(vec3 c, float x) {
    float u = x / max(uSpine, 1e-6);
    vec2 g = u < 0.55 ? mix(vec2(0.0, 0.22), vec2(0.18), u / 0.55)
      : mix(vec2(0.18), vec2(0.0, 0.08), (u - 0.55) / 0.45);
    return u < 1.0 ? mix(c, vec3(g.x / g.y), g.y) : c;
  }

  // c as an object (#422, #423), at p from the spine on the screen: the Cover's or the Back cover's picture, w wide, its
  // band 'band' wide and x from the band's side, or the Board as it lies round the Pages. 'dx', 'dy': as in withLinen.
  vec3 look(vec3 c, vec2 p, float w, bool cover, float x, float band, vec2 dx, vec2 dy) {
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
    // a Back cover printed with no band stays plain
    if (!cover || uBackBoard < 0.5 || band > 0.0) {
      c = withLinen(c, vec2(x, p.y), band, dx, dy);
      if (cover) c = spineEdge(c, abs(x));
      c = withTone(c, joint(x, cover ? w : uInsideW));
    }
    c = withTone(c, raisedEdge(p, w));
    if (!cover) c *= 1.0 - pagesShadow(p);
    return sRGBTransferEOTF(vec4(c, 1.0)).rgb;
  }

  // q in the Page's own coordinates (0..1 both ways) lies on the Page, not on the Board round it
  bool inPage(vec2 q) {
    return all(greaterThanEqual(q, vec2(0.0))) && all(lessThanEqual(q, vec2(1.0)));
  }
`;

const shadows = /* glsl */ `
  uniform float uShadow;       // strength of the shadow cast by the curl on the page below
  uniform float uShadowSigma;  // softness, × R
  uniform float uBoardShadow;  // strength of the shadow cast by a Board, the Cover's or the back one's
  uniform float uFlapShadow;   // strength of the shadow cast by the turned-over flap
  uniform float uFlapSigma;    // softness, × R

  float sdBox(vec2 p, vec2 b) {
    vec2 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }

  // Shadow from the flap (the part with d > πR, lying at height 2R) on a surface point q with d ≤ 0.
  // The page point above q is q reflected across the line d = πR/2. It fades out to nothing at the fold: the rising
  // paper past it has no such shadow, so one that stopped there drew a line along it, a dirty crease on a white Page.
  float flapShadow(vec2 q, float d, float r) {
    vec2 v = q + (PI * r - 2.0 * d) * uN;
    float sd = sdBox(v - 0.5 * uSize, 0.5 * uSize);
    float sigma = uFlapSigma * r + 0.004;
    return uFlapShadow * uLift * exp(-max(sd, 0.0) / sigma) * smoothstep(0.0, 2.0 * r + 0.004, -d);
  }

  // Shadow from the cylinder on the page below at q with d > 0: falls off beyond the silhouette
  // of the strip of paper that passes over q's line, and fades out towards the fold, as the flap's does: on the Board
  // beside the Page nothing hides that line.
  float curlShadow(vec2 q, float d, float r) {
    vec2 tv = vec2(-uN.y, uN.x);
    vec2 a = uP0 + dot(q - uP0, tv) * tv;
    float tmin = -1e9;
    float tmax = 1e9;
    for (int i = 0; i < 2; i++) {
      float ni = uN[i];
      float ai = a[i];
      if (abs(ni) < 1e-6) {
        if (ai < 0.0 || ai > uSize[i]) return 0.0;
      } else {
        float t1 = (0.0 - ai) / ni;
        float t2 = (uSize[i] - ai) / ni;
        tmin = max(tmin, min(t1, t2));
        tmax = min(tmax, max(t1, t2));
      }
    }
    if (tmax <= max(tmin, 0.0) || r <= 0.0) return 0.0;
    float k = sin(min(tmax / r, 0.5 * PI));   // how far this strip rises (corner curls rise less)
    float e = r * k;                           // projected silhouette of the strip
    float sigma = uShadowSigma * r + 0.004;
    return uShadow * uLift * k * exp(-max(d - e, 0.0) / sigma) * smoothstep(0.0, max(e, 1e-6), d);
  }

  // Shadow from the Cover turning as a stiff board (uStiff) at x: it falls off from the board's footprint on the page
  // plane, between the spine and its outer edge, softer the higher the board stands.
  float boardShadow(float x) {
    bool cover = (uStiff < 0.5 * PI) == (uBackBoard < 0.5); // the Cover's front, or the Back cover; else its inside (#207)
    float edge = cos(uStiff) * (cover ? uCoverW : uRect.x);
    float dist = max(max(min(0.0, edge) - x, x - max(0.0, edge)), 0.0);
    float sigma = 0.15 * uShadowSigma * sin(uStiff) + 0.004;
    return uBoardShadow * uLift * exp(-dist / sigma);
  }
`;

export const sheetVertex = /* glsl */ `
  ${common}
  varying vec2 vUv;
  varying vec2 vXY;
  void main() {
    vUv = uv;
    vXY = position.xy;
    vec2 v = position.xy;
    float d = dot(v - uP0, uN);
    float r = uR;
    vec3 p = vec3(v, 0.0);
    if (uStiff >= 0.0) {
      p = vec3(v.x * cos(uStiff), v.y, v.x * sin(uStiff));
    } else if (d > 0.0) {
      if (r <= 0.0) {
        p.xy -= 2.0 * d * uN;
      } else if (d < PI * r) {
        float t = d / r;
        p.xy += (-d + r * sin(t)) * uN;
        p.z = r * (1.0 - cos(t));
      } else {
        p.xy += (PI * r - 2.0 * d) * uN;
        p.z = 2.0 * r;
      }
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const sheetFragment = /* glsl */ `
  ${common}
  ${boardColour}
  ${shadows}
  uniform sampler2D uFront;
  uniform sampler2D uBack;
  uniform float uHasBack;
  uniform vec3 uPaper;         // the see-through back's colour, linear: white, or warm paper (#509)
  uniform float uBackWhite;    // share of it mixed into the back
  uniform float uBackShade;    // overall darkening of the back
  uniform float uSelfShadow;   // darkening towards the vertical part of the roll
  uniform float uHighlight;
  uniform float uHlPos;        // highlight centre, curl angle in units of π
  uniform float uHlWidth;      // highlight width, units of π
  varying vec2 vUv;
  varying vec2 vXY;

  // x from the spine on the screen, on a picture w wide, from the side its band is on: the cloth, the Joint and the
  // spine's shade go with the printed band, which a Back cover may have on its left (#425)
  float fromBand(float x, float w) {
    return uBackBoard * uBackLeft > 0.5 ? x + w : x;
  }

  void main() {
    // the Cover's front has its own shape (#198), and so has the Back cover, the back Board's back; their insides, as
    // every Page, the Board's: as wide as the right one (#207)
    bool backBoard = uBackBoard > 0.5;
    bool cover = uSpine > 0.0 && gl_FrontFacing != backBoard;
    float w = cover ? uCoverW : uRect.x;
    float a = inOutline(vXY, w, cover ? uCorner : vec2(0.0, uCorner.y));
    // how much of the pixel lies on the End card, which the host's own element draws under the canvas, turning with the
    // Board: its frame has a hole there. It has no edge at the spine
    float in3 = min(1.0 - vXY.x, min(vXY.y, uSize.y - vXY.y));
    float onCard = backBoard && gl_FrontFacing ? clamp(0.5 + in3 / max(fwidth(in3), 1e-6), 0.0, 1.0) : 0.0;
    vec2 seen = vec2(gl_FrontFacing ? vXY.x : -vXY.x, vXY.y); // turned, it lies left of the spine
    vec2 dx = dFdx(seen);
    vec2 dy = dFdy(seen);
    float d = dot(vXY - uP0, uN);
    float r = uR;
    float t = uStiff >= 0.0 ? uStiff : d <= 0.0 ? 0.0 : (r <= 0.0 ? PI : min(d / r, PI));
    vec3 c;
    float m;
    bool looks; // it has the look's tones: a Cover, or the Board round the Pages
    if (gl_FrontFacing) {
      c = backBoard ? board(seen.x) : texture2D(uFront, vUv).rgb;
      looks = cover || backBoard;
      m = 1.0 - uSelfShadow * (1.0 - cos(min(t, 0.5 * PI)));
      if (d <= 0.0 && uStiff < 0.0) m *= 1.0 - flapShadow(vXY, d, r);
    } else {
      // the back Page lies on the Page's place: round it, the Cover's back is the Board
      vec2 q = vec2(1.0 - max(vXY.x, 0.0), vXY.y / uSize.y); // the spine is never off the Page (underFragment, #207)
      // outside the onPage choice, as in underFragment (#187); the Back cover fills its whole outline, its spine on the right
      vec3 back = texture2D(uBack, backBoard ? vec2(1.0 - vUv.x, vUv.y) : q).rgb;
      looks = cover || (uHasBack > 0.5 && !inPage(q));
      c = backBoard ? back
        : uHasBack < 0.5 ? mix(texture2D(uFront, vUv).rgb, uPaper, uBackWhite)
        : inPage(q) ? back
        : board(seen.x);
      float nz = -cos(max(t, 0.5 * PI));
      // a real back page (spread) lying flat at t = π must match the resting page exactly
      float shade = uHasBack > 0.5 ? 0.0 : uBackShade;
      m = (1.0 - shade) * (1.0 - uSelfShadow * (1.0 - nz));
      float hw = max(uHlWidth, 1e-3);
      float h = (t / PI - uHlPos) / hw;
      float hEnd = (1.0 - uHlPos) / hw;
      m += uHighlight * max(exp(-h * h) - exp(-hEnd * hEnd), 0.0);
    }
    if (looks) {
      bool back = cover && backBoard;
      c = look(c, seen, w, cover, back ? fromBand(seen.x, w) : seen.x, back ? uBackSpineW : uSpineW, dx, dy);
    }
    gl_FragColor = vec4(c * m, a);
    #include <colorspace_fragment>
    if (onCard > 0.0) {
      // over the End card only the shade its frame has, as black in sRGB, as the browser blends it
      float shade = 1.0 - pow(min(m, 1.0), 1.0 / 2.2);
      float alpha = mix(a, shade, onCard);
      gl_FragColor = vec4(gl_FragColor.rgb * (1.0 - onCard) * a / max(alpha, 1e-6), alpha);
    }
  }
`;

// Flat page underneath (right stack top, or the left page in spread mode) in its Board, with the shadows of the
// active turn above it. Without a texture it draws only the shadow, over the DOM end card. A left Sheet
// with no back Page (uSeeThrough) draws its front see-through, as the turning sheet's back does at rest.
// The mesh is the Board's size; the Page lies at uPageX. The Cover is never drawn here: closed, it is a Sheet at rest.
export const underVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vXY;
  void main() {
    vUv = uv;
    vXY = position.xy; // from the spine: the Book may have moved over (#425)
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const underFragment = /* glsl */ `
  ${common}
  ${boardColour}
  ${shadows}
  uniform sampler2D uTex;
  uniform float uHasTex;
  uniform float uActive;
  uniform float uSeeThrough;
  uniform vec3 uPaper;
  uniform float uBackWhite;
  uniform float uBackShade;
  uniform float uFrame;  // draw the Board round the Page
  uniform float uPageX;  // the Page's left edge
  uniform float uFade;   // how much of it shows
  varying vec2 vUv;
  varying vec2 vXY;
  void main() {
    // with MSAA a pixel the spine crosses is shaded at its centre, which can lie a hair across the spine, off this
    // half: the spine side is never off the Page, or that pixel draws the Board and shows as a line (#207)
    vec2 q = vec2((uPageX < 0.0 ? min(vXY.x, 0.0) : max(vXY.x, 0.0)) - uPageX, vXY.y / uSize.y);
    float a = inOutline(vXY, uRect.x, uCorner);
    bool onPage = inPage(q);
    vec2 dx = dFdx(vXY);
    vec2 dy = dFdy(vXY);
    // read before any branch on onPage: where a 2x2 pixel block straddles the Page's edge (the spine), a read only
    // some of it makes has no mip level to go by, and draws the Page's blurred average as a line (#187)
    vec3 t = texture2D(uTex, uSeeThrough > 0.5 ? vec2(1.0 - q.x, q.y) : q).rgb;
    // a board's shadow falls on its whole outline, Board edge included, also where nothing lies yet (#206)
    if (!onPage && uFrame < 0.5 && uStiff < 0.0) discard;
    float s = 0.0;
    if (uActive > 0.5) {
      float d = dot(vXY - uP0, uN);
      float r = uR;
      s = uStiff >= 0.0 ? boardShadow(vXY.x) : d > 0.0 ? curlShadow(vXY, d, r) : flapShadow(vXY, d, r);
    }
    if (uFrame < 0.5 && !onPage) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, s * a);
    } else if (!onPage) {
      gl_FragColor = vec4(look(board(vXY.x), vXY, uRect.x, false, vXY.x, uSpineW, dx, dy) * (1.0 - s), a);
    } else if (uHasTex > 0.5) {
      vec3 c = uSeeThrough > 0.5 ? mix(t, uPaper, uBackWhite) * (1.0 - uBackShade) : t;
      gl_FragColor = vec4(c * (1.0 - s), a);
    } else {
      gl_FragColor = vec4(0.0, 0.0, 0.0, s * a);
    }
    gl_FragColor.a *= uFade;
    #include <colorspace_fragment>
  }
`;
