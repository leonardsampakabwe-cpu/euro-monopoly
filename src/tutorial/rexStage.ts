import {
  CircleGeometry, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, SphereGeometry, TorusGeometry, WebGLRenderer,
} from 'three';
import { buildPiece, disposeOf, type PieceModel } from '../ui/pieces3d/models';
import type { Mood } from './show';

export interface Acting {
  mood: Mood;
  speaking: boolean;
  /** Walks in from the side when this becomes true. */
  here: boolean;
}

const RED = '#c8362b';

/** The part of the T. rex that sits at this place on its parent. See dinosaur() in ui/pieces3d/models.ts. */
function jointAt(root: Group, x: number, y: number): Group | null {
  let found: Group | null = null;
  root.traverse((part) => {
    if (part instanceof Group && Math.abs(part.position.x - x) < 0.001 && Math.abs(part.position.y - y) < 0.001 && part !== root) found ??= part;
  });
  return found;
}

function hat(): Group {
  const straw = new MeshStandardMaterial({ color: '#f3dfa9', roughness: 0.9 });
  const band = new MeshStandardMaterial({ color: RED, roughness: 0.7 });
  const group = new Group();
  const brim = new Mesh(new CylinderGeometry(0.44, 0.47, 0.04, 36), straw);
  const top = new Mesh(new SphereGeometry(0.27, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), straw);
  const ribbon = new Mesh(new TorusGeometry(0.272, 0.035, 10, 36), band);
  ribbon.rotation.x = Math.PI / 2;
  ribbon.position.y = 0.05;
  group.add(brim, top, ribbon);
  return group;
}

/** The little flag that every tour guide holds up. */
function guideFlag(): { root: Group; cloth: Mesh } {
  const root = new Group();
  const stick = new Mesh(new CylinderGeometry(0.022, 0.022, 1.9, 10), new MeshStandardMaterial({ color: '#7b4824' }));
  stick.position.y = 0.8;
  const cloth = new Mesh(new PlaneGeometry(0.62, 0.38, 10, 1).translate(0.31, 0, 0), new MeshStandardMaterial({ color: '#f4c22b', emissive: '#f4c22b', emissiveIntensity: 0.4, side: DoubleSide, roughness: 0.8 }));
  cloth.position.y = 1.54;
  const tip = new Mesh(new ConeGeometry(0.045, 0.1, 10), new MeshStandardMaterial({ color: RED }));
  tip.position.y = 1.8;
  root.add(stick, cloth, tip);
  return { root, cloth };
}

/** Draws Rex, large, in his own picture. He walks in, talks, and shows what he feels. */
export class RexStage {
  acting: Acting = { mood: 'calm', speaking: false, here: false };
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(28, 1, 0.1, 60);
  private readonly model: PieceModel;
  private readonly holder = new Group();
  private readonly head: Group | null;
  private readonly jaw: Group | null;
  private readonly flag = guideFlag();
  private readonly resize: ResizeObserver;
  private frame = 0;
  private last = 0;
  private time = 0;
  private x = -6;
  private distance = 0;
  private talk = 0;
  private jump = 0;
  private shake = 0;
  private lean = 0;
  private droop = 0;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
    host.append(this.renderer.domElement);
    this.scene.add(new HemisphereLight('#ffffff', '#7d9186', 2.1));
    const sun = new DirectionalLight('#ffffff', 2.6);
    sun.position.set(3, 6, 6);
    this.scene.add(sun);
    this.model = buildPiece('dinosaur', '#ee7d1f');
    this.head = jointAt(this.model.root, 0.34, 0.42);
    this.jaw = jointAt(this.model.root, 0.02, 0.12);
    const straw = hat();
    straw.position.set(0.04, 0.55, 0);
    straw.rotation.z = 0.12;
    this.head?.add(straw);
    // In the hand on the far side, leaning out, so that it never hides his face.
    this.flag.root.position.set(0.62, 0.86, -0.3);
    this.model.root.add(this.flag.root);
    const shadow = new Mesh(new CircleGeometry(0.95, 36), new MeshBasicMaterial({ color: '#0b1f19', transparent: true, opacity: 0.35 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.25, 0.8, 1);
    this.holder.add(this.model.root, shadow);
    this.scene.add(this.holder);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
    this.frame = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    disposeOf(this.scene as unknown as Group);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private fit(): void {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    // Room for 2.9 up and 2.5 across.
    const reach = Math.max(2.9, 2.5 / this.camera.aspect) / 2;
    const away = reach / Math.tan(MathUtils.degToRad(14));
    this.camera.position.set(0, 1.25 + away * 0.16, away);
    this.camera.lookAt(0, 1.22, 0);
    this.camera.updateProjectionMatrix();
  }

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = MathUtils.clamp(now - this.last, 0, 50) / 1000;
    this.last = now;
    this.time += dt;
    const { time } = this;
    const { mood, speaking, here } = this.acting;
    const goal = here ? 0 : -6;
    const before = this.x;
    this.x = MathUtils.damp(this.x, goal, Math.abs(goal - this.x) > 1.2 ? 1.1 : 3, dt);
    const walked = Math.abs(this.x - before);
    this.distance += walked * 1.6;
    const walking = MathUtils.clamp((walked / Math.max(dt, 0.001)) * 0.8, 0, 1);

    this.talk = MathUtils.damp(this.talk, speaking ? 1 : 0, 14, dt);
    this.jump = MathUtils.damp(this.jump, mood === 'happy' && speaking ? 1 : 0, 5, dt);
    this.shake = MathUtils.damp(this.shake, mood === 'wow' ? 1 : 0, 6, dt);
    this.lean = MathUtils.damp(this.lean, mood === 'sly' ? 1 : 0, 5, dt);
    this.droop = MathUtils.damp(this.droop, mood === 'sad' ? 1 : 0, 4, dt);

    this.model.pose({ time, motion: Math.max(walking, this.jump * 0.35), distance: this.distance });
    // Syllables come and go, so the mouth does not open and close like a machine.
    const syllable = Math.abs(Math.sin(time * 9.5)) * (0.55 + 0.45 * Math.sin(time * 3.7));
    if (this.jaw) this.jaw.rotation.z = -0.1 - this.talk * syllable * 0.55 - this.shake * (1 - this.talk) * 0.35;
    if (this.head) {
      this.head.rotation.z += this.talk * Math.sin(time * 4.6) * 0.06 - this.droop * 0.42 + this.shake * 0.14;
      this.head.rotation.x = this.lean * 0.3 + Math.sin(time * 1.2) * 0.04;
      this.head.rotation.y = -this.lean * 0.25 + Math.sin(time * 0.9) * 0.1;
    }
    this.flag.root.rotation.z = -0.2 + Math.sin(time * (2 + this.jump * 8)) * (0.05 + this.jump * 0.22);
    this.flag.cloth.rotation.y = Math.sin(time * 4) * 0.35;
    this.holder.position.x = this.x;
    this.model.root.position.y = Math.abs(Math.sin(time * 6)) * 0.2 * this.jump;
    // Looks where he walks, then turns towards the viewer and the board.
    this.model.root.rotation.y = MathUtils.lerp(-0.72, -0.1, walking) + this.shake * Math.sin(time * 26) * 0.03;
    this.model.root.rotation.z = this.shake * 0.1;
    this.renderer.render(this.scene, this.camera);
  };
}
