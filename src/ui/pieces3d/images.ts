import {
  Box3, Color, DirectionalLight, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer, type Group,
} from 'three';
import type { Piece } from '../../engine';
import { buildPiece } from './models';

const SIZE = 160;
/** Models are built with this color, to find the parts that take the color of a player. */
const MARKER = '#ff00ff';

interface Model {
  root: Group;
  playerPaint: MeshStandardMaterial[];
  /** The edges of the camera's view that fit the model. */
  view: { left: number; right: number; top: number; bottom: number };
}

interface Studio {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: OrthographicCamera;
  models: Map<Piece, Model>;
}

function openStudio(): Studio | null {
  try {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(SIZE, SIZE, false);
    const scene = new Scene();
    scene.add(new HemisphereLight('#ffffff', '#9fb0a4', 2));
    const sun = new DirectionalLight('#ffffff', 2.4);
    sun.position.set(-3, 8, 5);
    scene.add(sun);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(0, 14, 30);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    return { renderer, scene, camera, models: new Map() };
  } catch {
    return null;
  }
}

function prepare(piece: Piece, camera: OrthographicCamera): Model {
  const { root } = buildPiece(piece, MARKER);
  root.rotation.y = -0.45;
  root.updateMatrixWorld(true);
  const marker = new Color(MARKER);
  const playerPaint = new Set<MeshStandardMaterial>();
  const seen = new Box3();
  const toCamera = new Matrix4();
  const corner = new Vector3();
  root.traverseVisible((part) => {
    if (!(part instanceof Mesh)) return;
    if (part.material instanceof MeshStandardMaterial && part.material.color.equals(marker)) playerPaint.add(part.material);
    toCamera.multiplyMatrices(camera.matrixWorldInverse, part.matrixWorld);
    const { position } = part.geometry.attributes;
    for (let i = 0; i < position.count; i += 3) seen.expandByPoint(corner.fromBufferAttribute(position, i).applyMatrix4(toCamera));
  });
  const { x, y } = seen.getCenter(new Vector3());
  const half = (Math.max(seen.max.x - seen.min.x, seen.max.y - seen.min.y) / 2) * 1.06;
  return { root, playerPaint: [...playerPaint], view: { left: x - half, right: x + half, top: y + half, bottom: y - half } };
}

/** Undefined: not opened yet. Null: this browser cannot draw 3D. */
let studio: Studio | null | undefined;

function draw(piece: Piece, color: string): string | null {
  // Phones can take the 3D view away from a page in the background.
  if (studio?.renderer.getContext().isContextLost()) studio = undefined;
  if (studio === undefined) studio = openStudio();
  if (!studio) return null;
  const { renderer, scene, camera, models } = studio;
  const model = models.get(piece) ?? prepare(piece, camera);
  models.set(piece, model);
  for (const paint of model.playerPaint) paint.color.set(color);
  Object.assign(camera, model.view);
  camera.updateProjectionMatrix();
  scene.add(model.root);
  renderer.render(scene, camera);
  scene.remove(model.root);
  return renderer.domElement.toDataURL();
}

/** Turns a CSS variable such as var(--color-player-red) into its color. */
export function plainColor(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  return name ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : color;
}

const images = new Map<string, string | null>();
const waiting: { piece: Piece; color: string }[] = [];
const listeners = new Set<() => void>();
const keyOf = (piece: Piece, color: string) => `${piece} ${color}`;

/** A small picture of a piece for buttons and lists. Undefined until it is drawn, null if this browser cannot draw 3D. */
export const imageOf = (piece: Piece, color: string) => images.get(keyOf(piece, color));

export function onImageDrawn(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Draws a picture soon. One at a time, so the page keeps responding. */
export function requestImage(piece: Piece, color: string): void {
  if (images.has(keyOf(piece, color)) || waiting.some((next) => next.piece === piece && next.color === color)) return;
  waiting.push({ piece, color });
  if (waiting.length === 1) setTimeout(drawNext);
}

function drawNext(): void {
  const { piece, color } = waiting[0]!;
  images.set(keyOf(piece, color), draw(piece, plainColor(color)));
  waiting.shift();
  for (const listener of listeners) listener();
  if (waiting.length > 0) setTimeout(drawNext);
}
