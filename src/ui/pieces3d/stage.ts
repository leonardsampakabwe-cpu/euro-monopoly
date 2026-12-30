import {
  CircleGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, Scene, SphereGeometry, TorusGeometry, WebGLRenderer,
} from 'three';
import type { Piece } from '../../engine';
import { sideOf } from '../boardLayout';
import { buildPiece, disposeOf, type PieceModel } from './models';
import { Town, type OwnedTile } from './town';
import { between, COS, groundAt, SIN, tileCenter, type Point } from './view';

/** How far the picture reaches past the board, so flying pieces are not cut off. */
export const MARGIN = 9;
const PIECE_SIZE = 4;
const TILES = 40;

/** Puffs that a piece leaves behind. Rises by this many piece sizes per second. */
interface Trail {
  colors: string[];
  size: number;
  rise: number;
}

interface Style {
  size: number;
  /** Follows the tiles, or flies straight there. */
  flies: boolean;
  /** Milliseconds per tile, or for the whole flight. */
  pace: number;
  height: number;
  /** How far it leans forward in flight. */
  lean: number;
  /** `every` is in milliseconds. */
  trail: (Trail & { every: number }) | null;
}
const ground = (size: number, pace: number, trail: Style['trail']): Style => ({ size, flies: false, pace, height: 0, lean: 0, trail });
const DUST = ['#c9b48c', '#b8a27a', '#ddcfae'];
const BUILDING_DUST: Trail = { colors: [...DUST, '#f3ead3'], size: 0.62, rise: 0.7 };
const styles: Record<Piece, Style> = {
  ship: ground(0.94, 300, { colors: ['#ffffff', '#bfe2f5', '#8cc8ea'], size: 0.55, rise: 0.4, every: 55 }),
  penguin: ground(1.02, 215, { colors: ['#ffffff', '#d3ecf9', '#a5d6f0', '#7fc1e6'], size: 0.48, rise: 0.9, every: 40 }),
  horse: ground(0.98, 215, { colors: DUST, size: 0.5, rise: 1, every: 85 }),
  car: ground(0.98, 175, { colors: ['#8d969c', '#b7bec2', '#dfe3e5'], size: 0.55, rise: 1.6, every: 45 }),
  sleigh: ground(0.92, 235, { colors: ['#ffffff', '#ffffff', '#cfe8f7', '#f4c22b'], size: 0.32, rise: 1.2, every: 28 }),
  rocket: { size: 1.05, flies: true, pace: 2300, height: 21, lean: 1.05, trail: { colors: ['#ffffff', '#d5dade', '#ffc074'], size: 0.95, rise: -1.5, every: 26 } },
  balloon: { size: 1.02, flies: true, pace: 3100, height: 11, lean: 0.12, trail: null },
  dinosaur: ground(1.05, 290, { colors: DUST, size: 0.6, rise: 0.9, every: 100 }),
};

export interface PlacedPiece {
  id: string;
  piece: Piece;
  color: string;
  tile: number;
  inJail: boolean;
  /** Set right after a throw if the piece goes here first and is then sent on to `tile`. */
  stopover: number | null;
  isCurrent: boolean;
  /** Which of how many pieces on the same tile. */
  slot: number;
  together: number;
}

interface Trip {
  points: Point[];
  duration: number;
  /** Below zero while it waits to leave. */
  elapsed: number;
  /** Continues the trip before it, instead of being the next move. */
  continues: boolean;
  flight: Pick<Style, 'height' | 'lean'> | null;
}

interface Actor {
  style: Style;
  model: PieceModel;
  /** Moves over the board. Holds the base and the piece. */
  holder: Group;
  ring: Mesh;
  shadow: Mesh;
  tile: number;
  trips: Trip[];
  place: Point;
  offset: Point;
  offsetGoal: Point;
  size: number;
  sizeGoal: number;
  yaw: number;
  motion: number;
  distance: number;
  isCurrent: boolean;
  sinceTrail: number;
}

interface Puff {
  mesh: Mesh<SphereGeometry, MeshBasicMaterial>;
  life: number;
  age: number;
  size: number;
  rise: number;
  drift: Point;
}

/** Where a piece stands on a shared tile, and how much smaller it gets. */
function standing({ tile, slot, together }: PlacedPiece): { offset: Point; size: number } {
  const isCorner = tile % 10 === 0;
  // Corners have more room. On the top side flags and buildings are in front of the pieces, so those stand further back.
  const room = isCorner ? 1.35 : 1;
  const back = sideOf(tile) === 'top' && !isCorner ? 2 : 0;
  if (together === 1) return { offset: [0, 1.8 - back], size: 1 };
  if (together === 2) return { offset: [(slot === 0 ? -2.2 : 2.2) * room, (slot === 0 ? 0 : 2.8) - back], size: 0.74 };
  if (together <= 4) return { offset: [(slot % 2 === 0 ? -2.1 : 2.1) * room, (slot < 2 ? -1.2 : 3.4) - back], size: 0.6 };
  return { offset: [((slot % 3) - 1) * 2.8 * room, (Math.floor(slot / 3) * 3 - 1.8) * room - back], size: 0.44 };
}

/** At rest a piece turns half towards the viewer, so you can see what it is. */
const restYaw = (tile: number) => {
  const side = sideOf(tile);
  return Math.atan2(-0.6, side === 'left' || side === 'top' ? 1 : -1);
};
const ease = (from: number, to: number, value: number) => MathUtils.smoothstep(value, from, to);

function tripTo(style: Style, from: number, to: number, toJail: boolean, continues: boolean): Trip {
  const elapsed = continues ? -450 : 0;
  if (toJail || style.flies) {
    const flight = style.flies ? style : { height: 14, lean: 0 };
    return { points: [tileCenter(from), tileCenter(to)], duration: style.flies ? style.pace : 1300, elapsed, continues, flight };
  }
  const ahead = (to - from + TILES) % TILES;
  // A card can send a player a few tiles back.
  const step = ahead > TILES - 4 ? -1 : 1;
  const count = step === 1 ? ahead : TILES - ahead;
  const points = Array.from({ length: count + 1 }, (_, i) => tileCenter((from + i * step + TILES) % TILES));
  return { points, duration: MathUtils.clamp(500 + count * style.pace, 900, 4200), elapsed, continues, flight: null };
}

/** Draws all pieces, flags and buildings above the board and moves them. Knows nothing about React or the rules. */
export class Stage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: OrthographicCamera;
  private readonly actors = new Map<string, Actor>();
  private readonly puffs: Puff[] = [];
  private readonly puffShape = new SphereGeometry(1, 10, 8);
  private readonly town = new Town((place, size, amount) => this.cloud(place, size, amount));
  private readonly resize: ResizeObserver;
  private animate = true;
  private frame = 0;
  private last = 0;
  private time = 0;
  private zoom = 1;
  private started = false;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
    // Phones can drop the 3D view of a page in the background and give it back later.
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.request());
    host.append(this.renderer.domElement);
    const reach = 50 + MARGIN;
    this.camera = new OrthographicCamera(-reach, reach, reach, -reach, 1, 800);
    this.camera.position.set(0, SIN * 400, COS * 400);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(new HemisphereLight('#ffffff', '#9fb0a4', 2));
    const sun = new DirectionalLight('#ffffff', 2.4);
    sun.position.set(-3, 8, 5);
    this.scene.add(sun, this.town.root);
    this.addPuff();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
  }

  update(pieces: PlacedPiece[], owned: OwnedTile[], animate: boolean): void {
    this.animate = animate;
    // While the page is in the background nobody sees the moves, so do not save them up.
    const jump = !animate || document.hidden;
    for (const [id, actor] of this.actors) {
      if (pieces.some((piece) => piece.id === id)) continue;
      this.scene.remove(actor.holder);
      disposeOf(actor.holder);
      this.actors.delete(id);
    }
    const known = this.actors.size;
    for (const piece of pieces) {
      const actor = this.actors.get(piece.id) ?? this.addActor(piece);
      const { offset, size } = standing(piece);
      actor.offsetGoal = offset;
      actor.sizeGoal = size;
      actor.isCurrent = piece.isCurrent;
      actor.ring.visible = piece.isCurrent;
      const { stopover } = piece;
      if (stopover !== null) actor.trips.push(tripTo(actor.style, actor.tile, stopover, false, false));
      const from = stopover ?? actor.tile;
      if (piece.tile !== from) actor.trips.push(tripTo(actor.style, from, piece.tile, piece.inJail, stopover !== null));
      actor.tile = piece.tile;
      if (jump) {
        actor.trips = [];
        actor.place = tileCenter(actor.tile);
        actor.offset = offset;
        actor.size = size;
        actor.yaw = restYaw(actor.tile);
        actor.motion = 0;
        actor.model.pose({ time: 0, motion: 0, distance: actor.distance });
      }
    }
    // What is already there when a game opens was not built just now.
    this.town.update(owned, jump || !this.started);
    this.started = true;
    if (jump) for (const puff of this.puffs) puff.mesh.visible = false;
    // Also prepares flames and smoke, which are hidden until the first move.
    if (this.actors.size > known) this.renderer.compile(this.scene, this.camera);
    this.request();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    disposeOf(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private addActor(placed: PlacedPiece): Actor {
    const { id, piece, color, tile, isCurrent } = placed;
    const holder = new Group();
    const model = buildPiece(piece, color);
    const base = new Mesh(new CylinderGeometry(0.84, 0.9, 0.12, 40), new MeshStandardMaterial({ color, roughness: 0.4 }));
    base.position.y = 0.06;
    const ring = new Mesh(new TorusGeometry(0.97, 0.09, 10, 48), new MeshStandardMaterial({ color: '#f4c22b', roughness: 0.4, emissive: '#7a5a00' }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.07;
    const shadow = new Mesh(new CircleGeometry(1.05, 32), new MeshBasicMaterial({ color: '#14241e', transparent: true, opacity: 0.2, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.14, 0.01, 0.12);
    holder.add(base, ring, shadow, model.root);
    this.scene.add(holder);
    const { offset, size } = standing(placed);
    const actor: Actor = {
      style: styles[piece], model, holder, ring, shadow, tile, trips: [], place: tileCenter(tile), offset, offsetGoal: offset, size, sizeGoal: size,
      yaw: restYaw(tile), motion: 0, distance: 0, isCurrent, sinceTrail: 0,
    };
    this.actors.set(id, actor);
    return actor;
  }

  private fit(): void {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0) return;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setSize(clientWidth, clientHeight, false);
    // On a phone the tiles are tiny, so pieces are larger compared to the board.
    this.zoom = MathUtils.clamp(560 / clientWidth, 1, 1.35);
    this.request();
  }

  private request(): void {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const passed = now - this.last;
    const busy = this.town.busy || [...this.actors.values()].some((actor) => actor.trips.length > 0 || actor.motion > 0.01) || this.puffs.some((puff) => puff.mesh.visible);
    // Breathing and waving does not need every frame.
    if (this.animate && !busy && passed < 30) return this.request();
    this.last = now;
    // After a pause (another tab was open) go on from where it stopped.
    const dt = MathUtils.clamp(passed, 0, 50) / 1000;
    this.time += dt;
    for (const actor of this.actors.values()) this.moveActor(actor, dt);
    this.town.move(dt, this.time);
    for (const puff of this.puffs) this.movePuff(puff, dt);
    this.renderer.render(this.scene, this.camera);
    if (this.animate && this.actors.size > 0) this.request();
  };

  private moveActor(actor: Actor, dt: number): void {
    const { style, model, holder } = actor;
    const settle = this.animate ? 1 - Math.exp(-dt * 7) : 1;
    actor.offset = between(actor.offset, actor.offsetGoal, settle);
    actor.size = MathUtils.lerp(actor.size, actor.sizeGoal, settle);

    const trip = actor.trips[0];
    let altitude = 0;
    let lean = 0;
    let motionGoal = 0;
    let yawGoal = restYaw(actor.tile);
    if (trip) {
      // Catches up when the next move is already waiting.
      const late = actor.trips.some((next, index) => index > 0 && !next.continues);
      trip.elapsed += dt * 1000 * (late ? 2.5 : 1);
      const t = MathUtils.clamp(trip.elapsed / trip.duration, 0, 1);
      const before = actor.place;
      const [from, to] = [trip.points[0]!, trip.points.at(-1)!];
      if (trip.flight) {
        const along = ease(0.16, 0.84, t);
        actor.place = between(from, to, along);
        altitude = trip.flight.height * ease(0.05, 0.4, t) * (1 - ease(0.6, 0.97, t));
        lean = trip.flight.lean * Math.sin(Math.PI * along) * (along < 0.5 ? 1 : 0.55);
        motionGoal = t > 0 && t < 0.95 ? 1 : 0;
        if (t > 0) yawGoal = headingOf(from, to);
      } else {
        // Speeds up, keeps going, slows down.
        const along = (t * 0.55 + ease(0, 1, t) * 0.45) * (trip.points.length - 1);
        const index = Math.min(trip.points.length - 2, Math.floor(along));
        const [a, b] = [trip.points[index]!, trip.points[index + 1]!];
        actor.place = between(a, b, along - index);
        motionGoal = t > 0 && t < 0.93 ? 1 : 0;
        if (t > 0) yawGoal = headingOf(a, b);
      }
      actor.distance += Math.hypot(actor.place[0] - before[0], actor.place[1] - before[1]) / (PIECE_SIZE * style.size * this.zoom);
      if (t >= 1) actor.trips.shift();
    }
    actor.motion = MathUtils.damp(actor.motion, motionGoal, 11, dt);
    const turn = MathUtils.euclideanModulo(yawGoal - actor.yaw + Math.PI, Math.PI * 2) - Math.PI;
    actor.yaw += turn * (this.animate ? 1 - Math.exp(-dt * 10) : 1);

    const scale = PIECE_SIZE * this.zoom * actor.size;
    const { x, z } = groundAt([actor.place[0] + actor.offset[0], actor.place[1] + actor.offset[1]]);
    holder.position.set(x, 0, z);
    holder.scale.setScalar(scale);
    model.root.position.y = 0.12 + altitude / scale;
    model.root.scale.setScalar(style.size);
    model.root.rotation.set(0, actor.yaw, 0);
    model.root.rotateZ(-lean);
    const lift = Math.min(1, altitude / 12);
    (actor.shadow.material as MeshBasicMaterial).opacity = 0.2 * (1 - lift * 0.6);
    // Only the piece whose turn it is breathes. The others wait.
    if (actor.isCurrent || actor.motion > 0.01) model.pose({ time: this.time, motion: actor.motion, distance: actor.distance });

    actor.sinceTrail += dt * 1000;
    if (style.trail && trip && actor.motion > 0.35 && actor.sinceTrail > style.trail.every) {
      actor.sinceTrail = 0;
      // Behind the piece, or under it for a rocket.
      const back = style.flies ? 0 : 0.95;
      this.puff(style.trail, x - Math.cos(actor.yaw) * back * scale, altitude + (style.flies ? 0.2 : 0.25 * scale), z + Math.sin(actor.yaw) * back * scale, scale);
    }
  }

  private addPuff(): Puff {
    const mesh = new Mesh(this.puffShape, new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    mesh.visible = false;
    this.scene.add(mesh);
    const puff: Puff = { mesh, life: 0, age: 0, size: 0, rise: 0, drift: [0, 0] };
    this.puffs.push(puff);
    return puff;
  }

  /** Dust that spreads out in a ring. */
  private cloud(place: Point, size: number, amount: number): void {
    const { x, z } = groundAt(place);
    for (let i = 0; i < amount; i++) {
      const angle = ((i + Math.random()) / amount) * Math.PI * 2;
      const [outX, outZ] = [Math.cos(angle) * size, Math.sin(angle) * size];
      this.puff(BUILDING_DUST, x + outX * 0.55, size * 0.12, z + outZ * 0.55, size, [outX * 1.5, outZ * 1.5]);
    }
  }

  private puff(trail: Trail, x: number, y: number, z: number, scale: number, drift?: Point): void {
    const puff = this.puffs.find(({ mesh }) => !mesh.visible) ?? this.addPuff();
    const spread = () => (Math.random() - 0.5) * scale * 0.7;
    puff.mesh.visible = true;
    puff.mesh.material.color.set(trail.colors[Math.floor(Math.random() * trail.colors.length)]!);
    puff.mesh.position.set(x + spread(), y, z + spread());
    puff.age = 0;
    puff.life = 0.55 + Math.random() * 0.4;
    puff.size = trail.size * scale * 0.42 * (0.7 + Math.random() * 0.6);
    puff.rise = trail.rise * scale;
    puff.drift = drift ?? [spread() * 1.5, spread() * 1.5];
  }

  private movePuff(puff: Puff, dt: number): void {
    if (!puff.mesh.visible) return;
    puff.age += dt;
    const t = puff.age / puff.life;
    if (t >= 1) {
      puff.mesh.visible = false;
      return;
    }
    puff.mesh.position.x += puff.drift[0] * dt;
    puff.mesh.position.y = Math.max(0.1, puff.mesh.position.y + puff.rise * dt * (1 - t));
    puff.mesh.position.z += puff.drift[1] * dt;
    puff.mesh.scale.setScalar(puff.size * (0.5 + t * 0.9));
    puff.mesh.material.opacity = 0.85 * (1 - t);
  }
}

function headingOf([ax, ay]: Point, [bx, by]: Point): number {
  return Math.atan2(-(by - ay) / SIN, bx - ax);
}
