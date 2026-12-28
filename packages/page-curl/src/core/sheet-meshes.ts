// The two kinds of mesh a Book is drawn with: the Pages that lie underneath, and a Sheet on top. The shaders (shaders.ts)
// bend and shade them, by the uniforms here.

import {
  AddEquation,
  Color,
  DoubleSide,
  Mesh,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  ZeroFactor,
  type Texture,
} from 'three';
import { sheetFragment, sheetVertex, underFragment, underVertex } from './shaders';

const uniforms = () => ({
  uP0: { value: new Vector2(1e4, 0) },
  uN: { value: new Vector2(1, 0) },
  uR: { value: 0.1 },
  uSize: { value: new Vector2(1, 1) },
  uLift: { value: 0 },
  uStiff: { value: -1 },
  uFront: { value: null as Texture | null },
  uBack: { value: null as Texture | null },
  uHasBack: { value: 0 },
  uPaper: { value: new Vector3(1, 1, 1) },
  uBackWhite: { value: 0 },
  uSelfShadow: { value: 0 },
  uHighlight: { value: 0 },
  uTex: { value: null as Texture | null },
  uHasTex: { value: 0 },
  uActive: { value: 0 },
  uSeeThrough: { value: 0 },
  uBoard: { value: new Color() },
  uSpineColour: { value: new Color() },
  uSpineW: { value: 0 },
  uCorner: { value: new Vector2() },
  uRect: { value: new Vector3() },
  uCoverW: { value: 1 },
  uInsideW: { value: 1 },
  uBackSpineW: { value: 0 },
  uBackLeft: { value: 0 },
  uBackBoard: { value: 0 },
  uPx: { value: 1 },
  uEdge: { value: null as Texture | null },
  uLinen: { value: null as Texture | null },
  uSpine: { value: 0 },
  uFrame: { value: 0 },
  uPageX: { value: 0 },
  uFade: { value: 1 },
});
export type Uniforms = ReturnType<typeof uniforms>;

/** What the shaders of `mesh`, one of the two below, are given. */
export const uniformsOf = (mesh: SheetMesh): Uniforms => mesh.material.uniforms as unknown as Uniforms;

export type SheetMesh = Mesh<PlaneGeometry, ShaderMaterial>;

/**
 * three.js skips a mesh whose flat shape is off the screen, but the shader Turns a Sheet to the other side of the
 * spine: a phone's camera on a wide Book's Back cover saw no Board there (#426).
 */
const alwaysDrawn = <M extends Mesh>(m: M): M => {
  m.frustumCulled = false;
  return m;
};

export const underMesh = () =>
  alwaysDrawn(
    new Mesh(
      new PlaneGeometry(1, 1),
      new ShaderMaterial({
        vertexShader: underVertex,
        fragmentShader: underFragment,
        uniforms: uniforms(),
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    ),
  );
// transparent: the Cover's rounded corners blend into what lies below
export const sheetMesh = (geo: PlaneGeometry) =>
  alwaysDrawn(
    new Mesh(
      geo,
      new ShaderMaterial({
        vertexShader: sheetVertex,
        fragmentShader: sheetFragment,
        uniforms: uniforms(),
        side: DoubleSide,
        transparent: true,
        // what `CustomBlending` does (`draw`): the Sheet in place of what is under it, not over it
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: ZeroFactor,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: ZeroFactor,
      }),
    ),
  );
