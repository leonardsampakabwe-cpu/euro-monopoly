import {
  BoxGeometry, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, FrontSide, Group, LatheGeometry,
  MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry, type Material, type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Piece } from '../../engine';

// Every model stands on y = 0, looks towards +x, and is about 2 units long and 2 high.

/** What a model needs to know to move its parts. */
export interface Pose {
  /** Seconds. Drives waving, breathing and flickering. */
  time: number;
  /** 0 standing still, 1 at full speed. */
  motion: number;
  /** Distance travelled, in model units. Drives legs and wheels. */
  distance: number;
}

export interface PieceModel {
  root: Group;
  pose: (pose: Pose) => void;
}

const CREAM = '#fbf3df';
const WOOD = '#8a5a33';
const DARK = '#22262b';
const GOLD = '#e8b33a';
const STEEL = '#b9c2c9';

const paint = (color: string, options: { roughness?: number; metalness?: number; doubleSided?: boolean } = {}) =>
  new MeshStandardMaterial({
    color, roughness: options.roughness ?? 0.6, metalness: options.metalness ?? 0, side: options.doubleSided ? DoubleSide : FrontSide,
  });
const glow = (color: string, opacity = 1) => new MeshBasicMaterial({ color, transparent: opacity < 1, opacity });

type Place = [x: number, y: number, z: number];
function add(parent: Object3D, geometry: BufferGeometry, material: Material, [x, y, z]: Place = [0, 0, 0], turn: Place = [0, 0, 0]): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(...turn);
  parent.add(mesh);
  return mesh;
}
/** A part that turns around its own joint. */
function joint(parent: Object3D, [x, y, z]: Place): Group {
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}
const rounded = (x: number, y: number, z: number, radius = 0.08) => new RoundedBoxGeometry(x, y, z, 3, Math.min(radius, x / 2, y / 2, z / 2));
const ball = (radius: number) => new SphereGeometry(radius, 20, 14);
const rod = (top: number, bottom: number, height: number, sides = 16) => new CylinderGeometry(top, bottom, height, sides);

/** A side view (x, y) given some thickness, centered on z = 0. */
function slab(points: [number, number][], thickness: number, bevel = 0.05): BufferGeometry {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  const geometry = new ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 12,
  });
  geometry.translate(0, 0, -(thickness - bevel * 2) / 2);
  return geometry;
}

const swing = (distance: number, stride: number, offset = 0) => Math.sin((distance / stride) * Math.PI * 2 + offset);

function ship(color: string): PieceModel {
  const root = new Group();
  const hull = joint(root, [0, 0.12, 0]);
  const outline = new Shape();
  outline.moveTo(-1, -0.3);
  outline.quadraticCurveTo(-0.2, -0.52, 0.45, -0.36);
  outline.quadraticCurveTo(0.85, -0.22, 1.1, 0);
  outline.quadraticCurveTo(0.85, 0.22, 0.45, 0.36);
  outline.quadraticCurveTo(-0.2, 0.52, -1, 0.3);
  outline.closePath();
  /** The outline as a layer between two heights, narrower at the bottom by `keel`. */
  const layer = (from: number, to: number, size: number, keel = 1) => {
    const geometry = new ExtrudeGeometry(outline, { depth: to - from, bevelEnabled: false, curveSegments: 14 });
    geometry.rotateX(-Math.PI / 2);
    const { position } = geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      const narrow = position!.getY(i) < 0.001 ? keel : 1;
      position!.setXYZ(i, position!.getX(i) * size * (1 - (1 - narrow) * 0.45), position!.getY(i) + from, position!.getZ(i) * size * narrow);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  add(hull, layer(0, 0.42, 1, 0.45), paint(color));
  add(hull, layer(0.42, 0.52, 1.04), paint(CREAM));
  add(hull, layer(0.52, 0.55, 0.92), paint(WOOD));
  add(hull, rounded(0.46, 0.3, 0.56, 0.05), paint(color), [-0.72, 0.68, 0]);
  add(hull, rounded(0.52, 0.06, 0.62, 0.03), paint(CREAM), [-0.72, 0.85, 0]);
  for (const z of [-0.14, 0.14]) add(hull, ball(0.055), paint(GOLD), [-0.98, 0.68, z]);
  add(hull, rod(0.025, 0.035, 0.6), paint(WOOD), [1.2, 0.68, 0], [0, 0, -1.1]);

  const sails: Object3D[] = [];
  const sail = (width: number, height: number, x: number, y: number) => {
    const geometry = new PlaneGeometry(width, height, 10, 8);
    const { position } = geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      const across = position!.getX(i) / width;
      const up = position!.getY(i) / height;
      position!.setX(i, position!.getX(i) * (1 - up * 0.22));
      position!.setZ(i, 0.3 * Math.cos(across * Math.PI) * (0.6 + 0.4 * Math.cos(up * Math.PI)));
    }
    geometry.rotateY(Math.PI / 2);
    geometry.computeVertexNormals();
    const holder = joint(hull, [x, y, 0]);
    holder.rotation.y = -0.45;
    sails.push(add(holder, geometry, paint(CREAM, { doubleSided: true, roughness: 0.9 })));
    add(holder, rod(0.022, 0.022, width * 0.82, 8), paint(WOOD), [0, height / 2, 0], [Math.PI / 2, 0, 0]);
  };
  add(hull, rod(0.03, 0.045, 1.65), paint(WOOD), [0.12, 1.3, 0]);
  add(hull, rod(0.03, 0.04, 1.2), paint(WOOD), [-0.52, 1.35, 0]);
  sail(1.05, 0.72, 0.16, 1.02);
  sail(0.78, 0.5, 0.16, 1.68);
  sail(0.8, 0.6, -0.48, 1.42);
  const flag = joint(hull, [0.12, 2.08, 0]);
  add(flag, slab([[0, 0.12], [-0.42, 0], [0, -0.12]], 0.03, 0), paint(color, { doubleSided: true }));

  const water = add(root, new CylinderGeometry(1.25, 1.35, 0.06, 32), new MeshStandardMaterial({ color: '#3d9bd1', transparent: true, opacity: 0, roughness: 0.2 }), [0, 0.05, 0]);
  return {
    root,
    pose({ time, motion }) {
      hull.rotation.z = Math.sin(time * 4.5) * 0.12 * motion + Math.sin(time * 1.6) * 0.025;
      hull.rotation.x = Math.sin(time * 3.1) * 0.13 * motion + Math.sin(time * 1.1) * 0.03;
      hull.position.y = 0.12 + Math.abs(Math.sin(time * 4.5)) * 0.12 * motion;
      for (const canvas of sails) canvas.scale.x = 0.55 + motion * (0.75 + Math.sin(time * 9) * 0.08);
      flag.rotation.y = Math.sin(time * (3 + motion * 9)) * 0.4;
      (water.material as MeshStandardMaterial).opacity = motion * 0.7;
      water.visible = motion > 0.02;
      water.scale.set(1.15 + Math.sin(time * 6) * 0.06, 1, 0.75 + Math.cos(time * 6) * 0.05);
    },
  };
}

/** Waits on its feet, and slides over the board on its belly. */
function penguin(color: string): PieceModel {
  const root = new Group();
  const coat = paint('#26364a', { roughness: 0.55 });
  const white = paint('#ffffff', { roughness: 0.7 });
  const orange = paint('#f59a23', { roughness: 0.5 });
  const black = paint(DARK, { roughness: 0.2 });
  const wool = paint(color, { roughness: 0.95 });
  const fluff = paint(CREAM, { roughness: 1 });
  const egg = (x: number, y: number, z: number) => ball(1).scale(x, y, z);
  // Finer, so the edge between dark and white is smooth.
  const smoothEgg = (x: number, y: number, z: number) => new SphereGeometry(1, 48, 36).scale(x, y, z);

  const body = joint(root, [0, 0.74, 0]);
  add(body, smoothEgg(0.48, 0.64, 0.5), coat);
  add(body, smoothEgg(0.42, 0.54, 0.41), white, [0.11, -0.05, 0]);
  add(body, new ConeGeometry(0.13, 0.34, 12), coat, [-0.42, -0.46, 0], [0, 0, 2.2]);
  const feet = [-1, 1].map((side) => {
    const foot = joint(body, [0.06, -0.6, side * 0.22]);
    add(foot, rounded(0.42, 0.11, 0.27, 0.05), orange, [0.12, -0.07, 0]);
    for (const toe of [-0.09, 0, 0.09]) add(foot, ball(0.055), orange, [0.33, -0.08, toe]);
    return { foot, side };
  });

  const head = joint(body, [0.02, 0.5, 0]);
  add(head, smoothEgg(0.4, 0.4, 0.4), coat, [0, 0.22, 0]);
  for (const side of [-1, 1]) {
    add(head, smoothEgg(0.22, 0.24, 0.2), white, [0.19, 0.2, side * 0.14]);
    add(head, ball(0.066), black, [0.385, 0.27, side * 0.15]);
    add(head, ball(0.022), white, [0.435, 0.3, side * 0.135]);
    add(head, egg(0.03, 0.045, 0.06), paint('#f7a8a8'), [0.34, 0.12, side * 0.24]);
  }
  add(head, new ConeGeometry(0.1, 0.3, 14).scale(1, 1, 1.25), orange, [0.5, 0.16, 0], [0, 0, -Math.PI / 2 - 0.12]);
  const hat = joint(head, [-0.04, 0.34, 0]);
  hat.rotation.z = 0.16;
  add(hat, new SphereGeometry(0.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.02, 1), wool, [0, 0.05, 0]);
  add(hat, new TorusGeometry(0.385, 0.075, 10, 28), fluff, [0, 0.06, 0], [Math.PI / 2, 0, 0]);
  add(hat, ball(0.13), fluff, [0, 0.52, 0]);

  add(body, new TorusGeometry(0.36, 0.105, 12, 28), wool, [0.02, 0.45, 0], [Math.PI / 2, 0, 0]);
  const scarf = [0, 1].map((index) => {
    const end = joint(body, [-0.37, 0.42, -0.11 + index * 0.2]);
    add(end, rounded(0.07, 0.5, 0.17, 0.03), wool, [-0.05, -0.24, 0]);
    add(end, rounded(0.075, 0.09, 0.175, 0.03), fluff, [-0.05, -0.47, 0]);
    return end;
  });
  const wings = [-1, 1].map((side) => {
    const wing = joint(body, [0, 0.3, side * 0.45]);
    add(wing, egg(0.17, 0.4, 0.065), coat, [0, -0.32, side * 0.03]);
    return { wing, side };
  });
  return {
    root,
    pose({ time, motion, distance }) {
      // Down on the belly soon after leaving, and up again just before it stops.
      const slide = MathUtils.smoothstep(motion, 0.12, 0.75);
      const waddle = Math.sin(time * 13) * Math.sin(Math.PI * Math.min(1, motion)) * 0.16;
      const hop = Math.abs(swing(distance, 5)) * slide;
      body.rotation.set(swing(distance, 4.4) * 0.2 * slide + waddle + Math.sin(time * 1.5) * 0.035 * (1 - slide), 0, -1.42 * slide + swing(distance, 2.5) * 0.06 * slide);
      body.position.set(-0.28 * slide, 0.74 - 0.27 * slide + hop * 0.16, 0);
      // Keeps looking ahead while it lies down.
      head.rotation.z = 1.12 * slide + Math.sin(time * 1.3) * 0.05;
      head.rotation.y = Math.sin(time * 0.8) * 0.28 * (1 - slide);
      for (const { wing, side } of wings) {
        wing.rotation.x = side * -(0.28 + Math.sin(time * 2.4) * 0.12 * (1 - slide) + slide * (0.75 + Math.sin(time * 15) * 0.3));
        wing.rotation.z = -0.25 * slide;
      }
      for (const { foot, side } of feet) {
        foot.rotation.z = -1.1 * slide + Math.sin(time * 16 + side) * 0.3 * slide;
      }
      scarf.forEach((end, index) => {
        end.rotation.z = -0.36 - slide * (0.55 + Math.sin(time * 14 + index) * 0.22);
        end.rotation.x = Math.sin(time * (1.7 + slide * 9) + index * 1.4) * (0.08 + slide * 0.2);
      });
    },
  };
}

function horse(color: string): PieceModel {
  const root = new Group();
  const coat = paint('#8d552d', { roughness: 0.75 });
  const mane = paint('#2f1d12', { roughness: 0.95 });
  const skin = paint('#c98e63');
  const jacket = paint(color);
  const jeans = paint('#2c4468');
  const hatPaint = paint('#5b3a20', { roughness: 0.9 });
  const body = joint(root, [0, 0.92, 0]);
  add(body, new CapsuleGeometry(0.27, 0.72, 8, 18), coat, [0, 0, 0], [0, 0, Math.PI / 2]);
  const neck = joint(body, [0.5, 0.12, 0]);
  add(neck, rod(0.13, 0.21, 0.66), coat, [0.13, 0.24, 0], [0, 0, -0.5]);
  add(neck, rounded(0.12, 0.72, 0.07, 0.03), mane, [-0.02, 0.32, 0], [0, 0, -0.5]);
  const head = joint(neck, [0.32, 0.54, 0]);
  add(head, rounded(0.52, 0.25, 0.23, 0.1), coat, [0.15, -0.05, 0], [0, 0, -0.55]);
  add(head, rounded(0.17, 0.2, 0.21, 0.07), mane, [0.34, -0.17, 0], [0, 0, -0.55]);
  add(head, rounded(0.3, 0.05, 0.08, 0.02), paint(CREAM), [0.2, 0.08, 0], [0, 0, -0.55]);
  for (const side of [-1, 1]) {
    add(head, new ConeGeometry(0.05, 0.17, 8), coat, [-0.04, 0.2, side * 0.08]);
    add(head, ball(0.032), paint(DARK), [0.12, 0.05, side * 0.115]);
  }
  const tail = joint(body, [-0.6, 0.1, 0]);
  add(tail, new CapsuleGeometry(0.075, 0.44, 6, 10), mane, [-0.13, -0.2, 0], [0, 0, -0.45]);
  const legs = ([[0.4, 0.14, 0], [0.4, -0.14, 0.7], [-0.42, 0.14, Math.PI], [-0.42, -0.14, Math.PI + 0.7]] as const).map(([x, z, offset]) => {
    const upper = joint(root, [x, 0.8, z]);
    add(upper, rod(0.105, 0.07, 0.42), coat, [0, -0.19, 0]);
    const lower = joint(upper, [0, -0.38, 0]);
    add(lower, rod(0.06, 0.05, 0.36), coat, [0, -0.17, 0]);
    add(lower, rod(0.065, 0.085, 0.1), mane, [0.01, -0.37, 0]);
    return { upper, lower, offset };
  });

  add(body, rounded(0.46, 0.1, 0.52, 0.05), paint(CREAM), [-0.05, 0.25, 0]);
  const rider = joint(body, [-0.05, 0.32, 0]);
  for (const side of [-1, 1]) {
    add(rider, new CapsuleGeometry(0.085, 0.3, 6, 10), jeans, [0.08, -0.08, side * 0.28], [side * -0.25, 0, 0.6]);
    add(rider, new CapsuleGeometry(0.07, 0.24, 6, 10), jeans, [0.14, -0.38, side * 0.35], [0, 0, -0.1]);
    add(rider, rounded(0.24, 0.11, 0.12, 0.04), mane, [0.2, -0.56, side * 0.35]);
  }
  const torso = joint(rider, [0, 0.02, 0]);
  add(torso, new CapsuleGeometry(0.185, 0.3, 8, 16), jacket, [0, 0.28, 0]);
  add(torso, ball(0.19), skin, [0.02, 0.74, 0]);
  add(torso, ball(0.04), skin, [0.215, 0.72, 0]);
  for (const side of [-1, 1]) add(torso, ball(0.026), paint(DARK), [0.19, 0.775, side * 0.07]);
  add(torso, new TorusGeometry(0.12, 0.05, 8, 16), paint(CREAM), [0.01, 0.55, 0], [Math.PI / 2, 0, 0]);
  const hat = joint(torso, [-0.01, 0.86, 0]);
  hat.rotation.z = 0.14;
  add(hat, rod(0.27, 0.27, 0.035, 24), hatPaint);
  add(hat, rod(0.14, 0.19, 0.22, 20), hatPaint, [0, 0.12, 0]);
  add(hat, rod(0.192, 0.195, 0.05, 20), jacket, [0, 0.045, 0]);
  add(torso, new CapsuleGeometry(0.06, 0.34, 6, 10), jacket, [0.2, 0.34, 0.17], [0, 0.2, 1.15]);
  // The free arm goes up and swings while riding.
  const arm = joint(torso, [0, 0.46, -0.2]);
  add(arm, new CapsuleGeometry(0.06, 0.32, 6, 10), jacket, [0, -0.17, 0]);
  add(arm, ball(0.07), skin, [0, -0.4, 0]);
  return {
    root,
    pose({ time, motion, distance }) {
      const jump = Math.abs(swing(distance, 4.8)) * motion;
      body.position.y = 0.92 + jump * 0.2;
      body.rotation.z = swing(distance, 2.4, 0.6) * 0.15 * motion;
      neck.rotation.z = -body.rotation.z * 1.3 + Math.sin(time * 1.2) * 0.04;
      tail.rotation.z = -motion * 0.9 + Math.sin(time * 2) * 0.08;
      tail.rotation.x = Math.sin(time * 2.6) * 0.25;
      torso.rotation.z = -body.rotation.z - motion * 0.18;
      rider.position.y = 0.32 + jump * 0.08;
      arm.rotation.x = motion * (2.6 + Math.sin(time * 10) * 0.35);
      for (const { upper, lower, offset } of legs) {
        upper.position.y = 0.8 + jump * 0.2;
        upper.rotation.z = swing(distance, 2.4, offset) * 0.85 * motion;
        lower.rotation.z = -Math.max(0, swing(distance, 2.4, offset - 1.4)) * 1.25 * motion;
      }
    },
  };
}

function car(color: string): PieceModel {
  const root = new Group();
  const shell = paint(color, { roughness: 0.25, metalness: 0.25 });
  const glass = paint('#17222e', { roughness: 0.1, metalness: 0.4 });
  const black = paint(DARK);
  const white = paint('#ffffff', { roughness: 0.3 });
  const body = joint(root, [0, 0, 0]);
  add(body, slab([[-1.08, 0.3], [-1.1, 0.68], [-0.72, 0.74], [0.32, 0.68], [0.95, 0.52], [1.14, 0.38], [1.1, 0.24], [-1, 0.24]], 0.96, 0.08), shell);
  add(body, slab([[-0.78, 0.72], [-0.42, 1.02], [0.06, 1.03], [0.5, 0.66]], 0.76, 0.06), glass);
  add(body, slab([[-0.42, 1.05], [-0.36, 1.09], [0, 1.09], [0.04, 1.05]], 0.7, 0.03), shell);
  for (const z of [-0.13, 0.13]) {
    add(body, slab([[0.42, 0.79], [1.02, 0.61], [1.2, 0.44], [1.18, 0.42], [1, 0.56], [0.42, 0.74]], 0.13, 0), white, [0, 0, z]);
    add(body, rounded(0.36, 0.03, 0.13, 0.01), white, [-0.18, 1.125, z]);
  }
  add(body, rounded(0.26, 0.05, 1.04, 0.02), shell, [-1.02, 1, 0], [0, 0, 0.12]);
  for (const z of [-0.36, 0.36]) {
    add(body, rounded(0.07, 0.26, 0.05, 0.02), black, [-0.98, 0.87, z]);
    add(body, rounded(0.14, 0.09, 0.2, 0.04), glow('#fff3b0'), [1.08, 0.5, z]);
    add(body, rounded(0.05, 0.09, 0.24, 0.02), glow('#ff4433'), [-1.17, 0.57, z]);
    add(body, rod(0.05, 0.05, 0.14), paint(STEEL, { metalness: 0.7, roughness: 0.3 }), [-1.16, 0.3, z * 0.5], [0, 0, Math.PI / 2]);
  }
  add(body, rounded(0.3, 0.08, 0.92, 0.03), black, [1.06, 0.24, 0]);
  const flames = [-0.18, 0.18].map((z) => add(body, new ConeGeometry(0.07, 0.42, 10), glow('#ff9a2a'), [-1.4, 0.3, z], [0, 0, Math.PI / 2]));
  const wheels = ([[0.66, 0.45], [0.66, -0.45], [-0.66, 0.45], [-0.66, -0.45]] as const).map(([x, z]) => {
    const wheel = joint(root, [x, 0.27, z]);
    add(wheel, rod(0.27, 0.27, 0.22, 24), black, [0, 0, 0], [Math.PI / 2, 0, 0]);
    add(wheel, rod(0.16, 0.16, 0.24, 16), paint(STEEL, { metalness: 0.6, roughness: 0.3 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
    for (const turn of [0, Math.PI / 2]) add(wheel, new BoxGeometry(0.3, 0.05, 0.25), black, [0, 0, 0], [0, 0, turn]);
    return wheel;
  });
  return {
    root,
    pose({ time, motion, distance }) {
      body.rotation.z = motion * 0.05 + Math.sin(time * 26) * 0.012 * motion;
      body.position.y = Math.abs(Math.sin(time * 17)) * 0.03 * motion;
      for (const wheel of wheels) wheel.rotation.z = -distance / 0.27;
      for (const flame of flames) {
        flame.visible = motion > 0.35;
        flame.scale.setScalar(0.7 + Math.abs(Math.sin(time * 31 + flame.position.z * 9)) * 0.7);
      }
    },
  };
}

function sleigh(color: string): PieceModel {
  const root = new Group();
  const body = joint(root, [0, 0, 0]);
  const wood = paint(color, { roughness: 0.4 });
  const gold = paint(GOLD, { roughness: 0.3, metalness: 0.5 });
  const side = new Shape();
  side.moveTo(-0.95, 1.42);
  side.quadraticCurveTo(-1.18, 0.85, -0.78, 0.42);
  side.lineTo(0.5, 0.42);
  side.quadraticCurveTo(1.02, 0.5, 1.02, 1.12);
  side.quadraticCurveTo(0.78, 0.78, 0.42, 0.8);
  side.quadraticCurveTo(-0.05, 0.86, -0.32, 0.98);
  side.quadraticCurveTo(-0.62, 1.12, -0.95, 1.42);
  for (const z of [-0.42, 0.42]) {
    const panel = new ExtrudeGeometry(side, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 14 });
    panel.translate(0, 0, z - 0.03);
    add(body, panel, wood);
    const rim = new CatmullRomCurve3([[-0.95, 1.43], [-0.62, 1.14], [-0.32, 1], [0.05, 0.86], [0.42, 0.82], [0.78, 0.86], [1.02, 1.14]].map(([x, y]) => new Vector3(x, y, z)));
    add(body, new TubeGeometry(rim, 30, 0.045, 8), gold);
    const runner = new CatmullRomCurve3([[-1.1, 0.14], [-0.6, 0.09], [0.3, 0.09], [0.95, 0.14], [1.28, 0.42], [1.2, 0.72], [1.02, 0.62]].map(([x, y]) => new Vector3(x, y, z)));
    add(body, new TubeGeometry(runner, 40, 0.05, 8), gold);
    for (const x of [-0.6, 0.35]) add(body, rod(0.035, 0.035, 0.36, 8), gold, [x, 0.26, z]);
  }
  add(body, rounded(1.3, 0.08, 0.84, 0.03), wood, [-0.14, 0.46, 0]);
  add(body, slab([[-1, 1.38], [-1.08, 0.95], [-0.82, 0.46], [-0.72, 0.5], [-0.95, 0.95], [-0.88, 1.32]], 0.84, 0.02), wood);
  add(body, slab([[0.5, 0.44], [0.9, 0.56], [0.98, 1.04], [0.9, 1], [0.82, 0.66], [0.5, 0.52]], 0.84, 0.02), wood);
  add(body, rounded(0.5, 0.18, 0.78, 0.07), paint(CREAM, { roughness: 1 }), [-0.58, 0.72, 0]);

  const gifts: Group[] = [];
  const gift = (size: Place, at: Place, box: string, ribbon: string, turn: number) => {
    const group = joint(body, at);
    group.rotation.y = turn;
    add(group, rounded(...size, 0.03), paint(box));
    add(group, new BoxGeometry(size[0] * 1.03, size[1] * 1.03, 0.08), paint(ribbon));
    add(group, new BoxGeometry(0.08, size[1] * 1.03, size[2] * 1.03), paint(ribbon));
    for (const turned of [-0.6, 0.6]) add(group, new TorusGeometry(0.08, 0.025, 6, 12), paint(ribbon), [0, size[1] / 2 + 0.06, turned * 0.1], [0, turned, 0]);
    gifts.push(group);
  };
  gift([0.42, 0.4, 0.42], [0.12, 0.72, 0.16], '#2f8f5b', GOLD, 0.2);
  gift([0.36, 0.32, 0.34], [0.14, 0.68, -0.22], CREAM, '#c2372c', -0.3);
  gift([0.32, 0.3, 0.32], [-0.1, 1.04, 0], '#3a6fc4', CREAM, 0.6);
  gift([0.26, 0.24, 0.26], [0.24, 1.02, 0.02], GOLD, '#c2372c', 0.1);
  const heights = gifts.map((group) => group.position.y);
  return {
    root,
    pose({ time, motion }) {
      body.rotation.z = motion * (0.12 + Math.sin(time * 5) * 0.07);
      body.position.y = motion * (0.28 + Math.sin(time * 5) * 0.1);
      gifts.forEach((group, index) => { group.position.y = heights[index]! + Math.abs(Math.sin(time * 11 + index * 1.7)) * 0.1 * motion; });
    },
  };
}

function rocket(color: string): PieceModel {
  const root = new Group();
  const body = joint(root, [0, 0, 0]);
  const profile = [[0.2, 0.32], [0.34, 0.45], [0.41, 0.8], [0.4, 1.2], [0.31, 1.58]].map(([x, y]) => new Vector2(x, y));
  add(body, new LatheGeometry(profile, 28), paint('#f4f6f7', { roughness: 0.35, doubleSided: true }));
  add(body, new LatheGeometry([[0.315, 1.56], [0.22, 1.82], [0.1, 2.05], [0.001, 2.18]].map(([x, y]) => new Vector2(x, y)), 28), paint(color, { doubleSided: true }));
  add(body, new TorusGeometry(0.405, 0.03, 8, 28), paint(color), [0, 0.72, 0], [Math.PI / 2, 0, 0]);
  add(body, rod(0.17, 0.25, 0.2, 20), paint('#59636c', { metalness: 0.5, roughness: 0.4 }), [0, 0.26, 0]);
  for (const turn of [0.5, 0.5 + (Math.PI * 2) / 3, 0.5 + (Math.PI * 4) / 3]) {
    const fin = joint(body, [0, 0, 0]);
    fin.rotation.y = turn;
    add(fin, slab([[0.32, 0.85], [0.62, 0.55], [0.78, 0], [0.64, 0.02], [0.52, 0.28], [0.26, 0.38]], 0.1, 0.03), paint(color));
    const porthole = joint(body, [0, 1.16, 0]);
    porthole.rotation.y = turn + Math.PI / 3;
    add(porthole, new TorusGeometry(0.135, 0.04, 8, 20), paint(STEEL, { metalness: 0.6, roughness: 0.3 }), [0.39, 0, 0], [0, Math.PI / 2, 0]);
    add(porthole, rod(0.12, 0.12, 0.05, 20), paint('#4fb3e8', { roughness: 0.1 }), [0.38, 0, 0], [0, 0, Math.PI / 2]);
  }
  const fire = joint(body, [0, 0.2, 0]);
  add(fire, new ConeGeometry(0.22, 1.1, 16), glow('#ff7a1a', 0.9), [0, -0.5, 0], [Math.PI, 0, 0]);
  add(fire, new ConeGeometry(0.12, 0.7, 16), glow('#ffe26a'), [0, -0.32, 0], [Math.PI, 0, 0]);
  return {
    root,
    pose({ time, motion }) {
      fire.visible = motion > 0.03;
      fire.scale.set(0.75 + motion * 0.35, motion * (0.85 + Math.sin(time * 38) * 0.18 + Math.sin(time * 23) * 0.12), 0.75 + motion * 0.35);
      body.position.x = Math.sin(time * 60) * 0.018 * motion;
    },
  };
}

function balloon(color: string): PieceModel {
  const root = new Group();
  const body = joint(root, [0, 0.12, 0]);
  const envelope = joint(body, [0, 1.62, 0]);
  const stripes = 12;
  const materials = [paint(color, { roughness: 0.7 }), paint(CREAM, { roughness: 0.7 })];
  const profile = [[0.17, -0.86], [0.34, -0.66], [0.6, -0.34], [0.76, 0], [0.74, 0.32], [0.56, 0.6], [0.3, 0.77], [0.001, 0.83]].map(([x, y]) => new Vector2(x, y));
  for (let index = 0; index < stripes; index++) {
    add(envelope, new LatheGeometry(profile, 4, (index / stripes) * Math.PI * 2, (Math.PI * 2) / stripes), materials[index % 2]!);
  }
  add(envelope, new TorusGeometry(0.18, 0.03, 8, 20), paint(GOLD), [0, -0.86, 0], [Math.PI / 2, 0, 0]);
  add(body, rounded(0.44, 0.34, 0.44, 0.06), paint('#a86f3d', { roughness: 1 }), [0, 0.18, 0]);
  add(body, rounded(0.5, 0.07, 0.5, 0.03), paint(WOOD), [0, 0.36, 0]);
  for (const x of [-0.19, 0.19]) {
    for (const z of [-0.19, 0.19]) add(body, rod(0.014, 0.014, 0.42, 6), paint(DARK), [x * 0.95, 0.57, z * 0.95]);
    add(body, ball(0.07), paint('#d8c08d', { roughness: 1 }), [x * 1.25, 0.22, 0.24]);
  }
  const flame = add(body, new ConeGeometry(0.09, 0.36, 12), glow('#ffa52e'), [0, 0.66, 0]);
  return {
    root,
    pose({ time, motion }) {
      body.position.y = 0.12 + Math.sin(time * 1.5) * 0.05;
      body.rotation.z = Math.sin(time * 1.9) * (0.03 + motion * 0.12);
      body.rotation.x = Math.cos(time * 1.4) * (0.02 + motion * 0.07);
      envelope.rotation.y = time * 0.15;
      flame.visible = motion > 0.05;
      flame.scale.setScalar(0.7 + Math.abs(Math.sin(time * 14)) * 0.6);
    },
  };
}

function dinosaur(color: string): PieceModel {
  const root = new Group();
  const hide = paint(color, { roughness: 0.75 });
  const belly = paint('#f3e2b3', { roughness: 0.85 });
  const spike = paint(GOLD);
  const white = paint('#ffffff', { roughness: 0.4 });
  const body = joint(root, [-0.05, 0.98, 0]);
  add(body, new CapsuleGeometry(0.36, 0.4, 10, 20), hide, [0, 0, 0], [0, 0, -0.85]);
  add(body, new CapsuleGeometry(0.3, 0.32, 10, 18), belly, [0.12, -0.09, 0], [0, 0, -0.85]);

  const tail: Group[] = [];
  let parent: Object3D = body;
  for (const [index, [radius, next]] of ([[0.27, 0.2], [0.2, 0.13], [0.13, 0.07], [0.07, 0.01]] as const).entries()) {
    const part = joint(parent, index === 0 ? [-0.24, -0.12, 0] : [-0.3, 0, 0]);
    if (index === 0) part.rotation.z = 0.12;
    add(part, rod(next, radius, 0.34, 14), hide, [-0.15, 0, 0], [0, 0, Math.PI / 2]);
    add(part, ball(radius * 0.99), hide);
    if (index < 3) add(part, new ConeGeometry(0.07, 0.16, 8), spike, [-0.12, radius + 0.02, 0]);
    tail.push(part);
    parent = part;
  }
  for (const [x, y] of [[-0.2, 0.36], [-0.02, 0.5], [0.12, 0.66]] as const) add(body, new ConeGeometry(0.08, 0.2, 8), spike, [x - 0.08, y - 0.02, 0], [0, 0, 0.7]);

  const head = joint(body, [0.34, 0.42, 0]);
  add(head, rod(0.22, 0.29, 0.36, 16), hide, [-0.08, -0.06, 0], [0, 0, -0.35]);
  add(head, rounded(0.74, 0.36, 0.48, 0.13), hide, [0.24, 0.28, 0]);
  add(head, rounded(0.3, 0.16, 0.44, 0.07), hide, [0.08, 0.46, 0]);
  const jaw = joint(head, [0.02, 0.12, 0]);
  add(jaw, rounded(0.6, 0.13, 0.4, 0.05), hide, [0.27, -0.03, 0]);
  add(jaw, rounded(0.42, 0.04, 0.26, 0.02), paint('#d65a63'), [0.3, 0.045, 0]);
  for (const side of [-1, 1]) {
    add(head, ball(0.085), white, [0.18, 0.44, side * 0.2]);
    add(head, ball(0.045), paint(DARK), [0.235, 0.455, side * 0.245]);
    add(head, ball(0.025), paint(DARK), [0.6, 0.38, side * 0.1]);
    for (const x of [0.32, 0.43, 0.54]) add(head, new ConeGeometry(0.03, 0.09, 6), white, [x, 0.08, side * 0.19], [Math.PI, 0, 0]);
  }
  const arms = [-1, 1].map((side) => {
    const arm = joint(body, [0.38, 0.06, side * 0.27]);
    add(arm, new CapsuleGeometry(0.05, 0.16, 6, 8), hide, [0.08, -0.06, 0], [0, 0, 0.9]);
    add(arm, ball(0.05), belly, [0.18, -0.13, 0]);
    return arm;
  });
  const legs = [-1, 1].map((side) => {
    const leg = joint(root, [-0.08, 0.86, side * 0.27]);
    add(leg, new CapsuleGeometry(0.2, 0.18, 8, 14), hide, [0.02, -0.12, 0], [0, 0, 0.25]);
    add(leg, rod(0.12, 0.1, 0.44, 12), hide, [0, -0.52, 0]);
    add(leg, rounded(0.42, 0.16, 0.28, 0.07), hide, [0.1, -0.78, 0]);
    for (const z of [-0.09, 0, 0.09]) add(leg, new ConeGeometry(0.035, 0.1, 6), white, [0.33, -0.8, z], [0, 0, -Math.PI / 2]);
    return { leg, offset: side === 1 ? 0 : Math.PI };
  });
  return {
    root,
    pose({ time, motion, distance }) {
      const step = swing(distance, 2.6);
      const stomp = Math.abs(Math.cos((distance / 2.6) * Math.PI * 2)) * motion;
      body.position.y = 0.98 + stomp * 0.12;
      body.rotation.x = step * 0.14 * motion;
      head.rotation.z = Math.sin(time * 1.3) * 0.04 + stomp * 0.14;
      jaw.rotation.z = -(0.12 + Math.sin(time * 1.7) * 0.05) - motion * (0.28 + Math.sin(time * 8) * 0.18);
      tail.forEach((part, index) => { part.rotation.y = Math.sin(time * (1.6 + motion * 5) - index * 0.7) * (0.12 + motion * 0.16); });
      for (const arm of arms) arm.rotation.z = Math.sin(time * (2 + motion * 12)) * (0.1 + motion * 0.35);
      for (const { leg, offset } of legs) {
        leg.rotation.z = swing(distance, 2.6, offset) * 0.62 * motion;
        leg.position.y = 0.86 + Math.max(0, Math.cos((distance / 2.6) * Math.PI * 2 + offset)) * 0.2 * motion;
      }
    },
  };
}

const builders: Record<Piece, (color: string) => PieceModel> = { ship, penguin, horse, car, sleigh, rocket, balloon, dinosaur };

/** Builds a piece. `color` is a normal CSS color, not a variable. */
export function buildPiece(piece: Piece, color: string): PieceModel {
  const model = builders[piece](color);
  model.pose({ time: 0, motion: 0, distance: 0 });
  return model;
}

export function disposeOf(object: Object3D): void {
  object.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    (part.geometry as BufferGeometry).dispose();
    (part.material as Material).dispose();
  });
}
