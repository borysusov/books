// Core entry point: framework-free page-turn viewer and its maths.
export type { ImageVariant, PageSource } from './core/textures';
export { fitPage, openAt, pagesShown, type Box, type Open } from './core/frame';
export { Viewer, type PointerKind, type Rect, type ViewerOptions } from './core/viewer';
export { DEFAULTS, GROUPS, sanitize, type BoolKey, type NumKey, type Params } from './core/config';
export { TurnController, type Stage, type Target, type Turn, type VerticalDrag } from './core/gesture';
export * from './core/math';
export { isSettled, stepSpring, type Spring } from './core/spring';
