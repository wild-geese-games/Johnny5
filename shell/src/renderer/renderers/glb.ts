/**
 * Path A renderer: shows the user's own exported character (.glb with ARKit
 * morph targets, e.g. a Humanoit rigged export) and drives its face.
 * The character file stays on the user's machine; nothing is bundled.
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Frame } from '../avatar';
import { ARKIT_52, isEyeBone, isHeadBone, isNeckBone, resolveBindings } from './bindings';
import { bodyPart, boneKey, type BodyPart, type Framing, framingView, POKE_STRENGTH, retargetTracks, type Spring, springAtRest, stepSpring } from './body';
import type { FaceRenderer } from './types';

interface MorphMesh { mesh: THREE.Mesh; bind: Map<string, number> }
/** A bone we turn: its rest local rotation and rest rotation relative to the character root. */
interface Driven { bone: THREE.Object3D; rest: THREE.Quaternion; restWorld: THREE.Quaternion }
/** A limb swinging after a click: spins about a world axis and springs back. */
interface Poke { bone: THREE.Object3D; axis: THREE.Vector3; spring: Spring }

export interface PickResult { part: BodyPart; side: 'left' | 'right' | null }

export class GlbRenderer implements FaceRenderer {
  readonly name = 'glb';
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(22, 1, 0.01, 50);
  private morphs: MorphMesh[] = [];
  private head?: Driven;
  private neck?: Driven;
  private eyes: Driven[] = [];
  private mixer?: THREE.AnimationMixer;
  private last = performance.now();
  private tmpQ = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  readonly coverage: { driven: string[]; missing: string[] } = { driven: [], missing: [] };
  private root?: THREE.Object3D;
  private bones: THREE.Object3D[] = [];
  private rests = new Map<THREE.Object3D, THREE.Quaternion>();
  private pokes: Poke[] = [];
  private framing: Framing = 'face';
  private zoom = 1;
  private idle: THREE.AnimationAction | null = null;
  private oneShot: THREE.AnimationAction | null = null;
  private raycaster = new THREE.Raycaster();

  private lights: { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; edge: THREE.DirectionalLight; back: THREE.DirectionalLight } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    // Match the Studio: plain sRGB output, no tone mapping or environment
    // map, so skin keeps the colour and contrast it has in the editor.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap was removed from three.js; PCF uses shadow.radius for soft edges.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.addPortraitLights();
  }

  /**
   * The Studio's portrait light rig (Humanoit src/studio/rig-light.js, MIT):
   * a warm key from the upper left with soft shadows, a cool fill, a warm rim
   * and a back light, over a soft sky/ground ambient.
   */
  private addPortraitLights() {
    const hemi = new THREE.HemisphereLight(0xf3f6ff, 0xffdfd6, 0.91);
    const dir = (color: number, intensity: number) => {
      const l = new THREE.DirectionalLight(color, intensity);
      this.scene.add(l, l.target);
      return l;
    };
    const key = dir(0xfff5ee, 3.18);
    const fill = dir(0xd3e3ff, 0.57);
    const edge = dir(0xffebdc, 2.42);
    const back = dir(0xdbe5ff, 1.23);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.normalBias = 0.00195;
    key.shadow.bias = -0.000115;
    key.shadow.radius = 4;
    key.shadow.intensity = 0.76;
    this.scene.add(hemi);
    this.lights = { key, fill, edge, back };
  }

  /** Place the rig around the head, as the Studio places it around its target. */
  private aimLights(target: THREE.Vector3, span: number) {
    if (!this.lights) return;
    const { key, fill, edge, back } = this.lights;
    // Portrait key: the Studio's key offset turned 6 degrees at 34 degrees elevation.
    const keyOffset = new THREE.Vector3(-2.45, 3.2, 3.25);
    const r = keyOffset.length();
    const flat = Math.hypot(keyOffset.x, keyOffset.z);
    const e = THREE.MathUtils.degToRad(34);
    keyOffset.set((keyOffset.x / flat) * r * Math.cos(e), r * Math.sin(e), (keyOffset.z / flat) * r * Math.cos(e));
    keyOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(6));
    const place = (l: THREE.DirectionalLight, offset: THREE.Vector3) => {
      l.position.copy(target).add(offset);
      l.target.position.copy(target);
      l.target.updateMatrixWorld();
    };
    place(key, keyOffset);
    place(fill, new THREE.Vector3(3.4, 0.9, 2.85));
    place(edge, new THREE.Vector3(2.2, 1.4, -3.3));
    place(back, new THREE.Vector3(-2, 2, -2.9));
    // Tight shadow frustum around head and shoulders keeps shadows sharp.
    const half = span * 1.2;
    Object.assign(key.shadow.camera, { left: -half, right: half, bottom: -half, top: half, near: 0.1, far: 12 });
    key.shadow.camera.updateProjectionMatrix();
  }

  async load(data: ArrayBuffer, morphMap: Record<string, string>) {
    const gltf = await new GLTFLoader().parseAsync(data, '');
    const root = gltf.scene;
    this.scene.add(root);
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.anisotropy = maxAniso;
        }
      }
      if (m.isMesh && m.morphTargetDictionary && m.morphTargetInfluences) {
        const names = Object.entries(m.morphTargetDictionary).sort((a, b) => a[1] - b[1]).map(([n]) => n);
        const bind = resolveBindings(ARKIT_52, names, morphMap);
        if (bind.size) this.morphs.push({ mesh: m, bind });
      }
      if ((o as THREE.Bone).isBone || o.type === 'Object3D') {
        const n = o.name.toLowerCase();
        const drive = (): Driven => ({ bone: o, rest: o.quaternion.clone(), restWorld: new THREE.Quaternion() });
        if (!this.head && isHeadBone(n)) this.head = drive();
        if (!this.neck && isNeckBone(n)) this.neck = drive();
        if (isEyeBone(n) && this.eyes.length < 2) this.eyes.push(drive());
      }
      if ((o as THREE.Bone).isBone) {
        this.bones.push(o);
        this.rests.set(o, o.quaternion.clone());
      }
    });
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.oneShot) {
        this.oneShot.fadeOut(0.35);
        this.oneShot = null;
        this.idle?.reset().fadeIn(0.35).play();
      }
    });
    // Bone axes differ between rigs (Mixamo vs MetaHuman), so we rotate in the
    // character's own frame: remember each bone's rest rotation in that frame.
    root.updateMatrixWorld(true);
    const rootInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const d of [this.head, this.neck, ...this.eyes]) if (d) d.restWorld.copy(rootInv).multiply(d.bone.getWorldQuaternion(new THREE.Quaternion()));
    const driven = new Set(this.morphs.flatMap((m) => [...m.bind.keys()]));
    this.coverage.driven = [...driven];
    this.coverage.missing = ARKIT_52.filter((n) => !driven.has(n));
    if (!driven.size) console.warn('[johnny5] the character has no ARKit morph targets; the face will not move');
    if (this.coverage.missing.length) console.info('[johnny5] channels the character lacks:', this.coverage.missing.join(', '));

    const idle = gltf.animations.find((a) => /idle|breath/i.test(a.name));
    if (idle) this.setIdle(idle);
    this.frame();
  }

  setFraming(framing: Framing, zoom = this.zoom) {
    this.framing = framing;
    this.zoom = Math.max(0.5, Math.min(2.5, zoom));
    this.frame();
  }

  /** Mouse-wheel zoom on top of the chosen framing. */
  zoomBy(factor: number) {
    this.setFraming(this.framing, this.zoom * factor);
  }

  /** Reads an animation file (GLB or FBX) and fits its tracks to this character. */
  async loadAnimation(data: ArrayBuffer, ext: string): Promise<THREE.AnimationClip | null> {
    let clips: THREE.AnimationClip[];
    if (ext === 'fbx') clips = new FBXLoader().parse(data, '').animations;
    else clips = (await new GLTFLoader().parseAsync(data, '')).animations;
    const clip = clips.find((c) => c.duration > 0);
    if (!clip) return null;
    clip.tracks = retargetTracks(clip.tracks, this.bones.map((b) => b.name));
    return clip.tracks.length ? clip : null;
  }

  /** Loop a clip whenever nothing else plays; null returns to the still pose. */
  setIdle(clip: THREE.AnimationClip | null) {
    if (!this.mixer) return;
    const next = clip ? this.mixer.clipAction(clip) : null;
    if (this.idle && this.idle !== next) this.idle.fadeOut(0.4);
    this.idle = next;
    if (next && !this.oneShot) next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.4).play();
  }

  /** Play a clip once, then go back to the idle loop. */
  playOnce(clip: THREE.AnimationClip) {
    if (!this.mixer) return;
    const a = this.mixer.clipAction(clip);
    this.oneShot?.fadeOut(0.25);
    this.idle?.fadeOut(0.3);
    a.reset().setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.fadeIn(0.3).play();
    this.oneShot = a;
  }

  /**
   * What is under the pointer (x, y in -1..1, y up). Arms, hands and the body
   * swing as if pushed; the caller reacts to eyes and the head.
   */
  pick(x: number, y: number): PickResult | null {
    if (!this.root) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = this.raycaster.intersectObject(this.root, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
    if (!hit) return null;
    if (/eye/i.test(hit.object.name) && !/brow|lash|lid/i.test(hit.object.name)) return { part: 'eye', side: null };
    // The nearest bone segment (bone to its first child bone) owns the hit.
    let best: THREE.Object3D | null = null;
    let bestD = Infinity;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const seg = new THREE.Line3();
    const closest = new THREE.Vector3();
    for (const bone of this.bones) {
      bone.getWorldPosition(a);
      const child = bone.children.find((c) => (c as THREE.Bone).isBone);
      if (child) child.getWorldPosition(b);
      else b.copy(a);
      seg.set(a, b).closestPointToPoint(hit.point, true, closest);
      const d = closest.distanceTo(hit.point);
      if (d < bestD) {
        bestD = d;
        best = bone;
      }
    }
    if (!best) return null;
    let part = bodyPart(best.name);
    // Eyes sit in the head; a click within 2.5 cm of an eye counts as the eye.
    if (part === 'head' || part === 'neck') {
      const e = new THREE.Vector3();
      for (const eye of this.eyes) if (eye.bone.getWorldPosition(e).distanceTo(hit.point) < 0.025) part = 'eye';
    }
    const side = /left/i.test(best.name) ? 'left' : /right/i.test(best.name) ? 'right' : null;
    const strength = POKE_STRENGTH[part];
    if (strength > 0) {
      const center = new THREE.Box3().setFromObject(this.root).getCenter(new THREE.Vector3());
      // +1 when the hit is on the viewer's right of the body.
      const out = Math.sign(hit.point.x - center.x) || 1;
      let bone: THREE.Object3D = best;
      let axis: THREE.Vector3;
      if (part === 'arm' || part === 'hand') {
        // Swing the whole arm out sideways from the shoulder, like a nudge.
        for (let b: THREE.Object3D | null = best; b; b = b.parent) {
          if (/^(left|right)arm$/.test(boneKey(b.name))) {
            bone = b;
            break;
          }
        }
        // The character faces +Z (towards the camera): turning about -Z
        // moves a hanging arm on the viewer's left further left, and so on.
        axis = new THREE.Vector3(0, 0, out);
      } else {
        // Anything else rocks gently away from the viewer.
        bone.getWorldPosition(a);
        const along = hit.point.clone().sub(a);
        axis = new THREE.Vector3().crossVectors(along.lengthSq() > 1e-8 ? along : new THREE.Vector3(0, 1, 0), this.raycaster.ray.direction).normalize();
      }
      if (axis.lengthSq() > 0.5) {
        const existing = this.pokes.find((p) => p.bone === bone);
        if (existing) {
          existing.axis.copy(axis);
          existing.spring.velocity += strength;
        } else this.pokes.push({ bone, axis, spring: { angle: 0, velocity: strength } });
      }
    }
    return { part, side };
  }

  /** Point the camera at the chosen part of the character (glTF faces +Z). */
  private frame() {
    const root = this.root;
    if (!root) return;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    const height = box.max.y - box.min.y;
    const headPos = this.head ? this.head.bone.getWorldPosition(new THREE.Vector3()) : null;
    const view = framingView({ framing: this.framing, height, floorY: box.min.y, headY: headPos ? headPos.y : null });
    const span = view.span / this.zoom;
    const target = new THREE.Vector3(headPos && this.framing !== 'full' ? headPos.x : center.x, view.targetY, headPos ? headPos.z : center.z);
    const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(target.x, target.y + span * 0.03, target.z + dist);
    this.camera.near = Math.max(0.01, dist / 100);
    this.camera.far = dist * 20 + 10;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(target);
    this.aimLights(target, Math.max(span, 0.45));
  }

  resize(width: number, height: number) {
    // Render at twice the screen resolution (capped) for clean edges on hair and lashes.
    this.renderer.setPixelRatio(Math.min(2, Math.max(window.devicePixelRatio || 1, 1) * 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  render({ weights, head, gaze }: Frame) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // Start each frame from the rest pose; an animation then sets what it
    // animates, and head turns and pokes are added on top.
    for (const [bone, rest] of this.rests) bone.quaternion.copy(rest);
    for (const d of [this.head, this.neck, ...this.eyes]) if (d) d.bone.quaternion.copy(d.rest);
    this.mixer?.update(dt);
    for (const { mesh, bind } of this.morphs) {
      const inf = mesh.morphTargetInfluences!;
      for (const [ch, idx] of bind) inf[idx] = weights[ch] ?? 0;
    }
    // yaw > 0 turns towards the viewer's right, pitch > 0 looks up, roll > 0
    // tilts the top of the head towards the viewer's right. The character
    // faces +Z, so these are rotations about the root's Y, X and Z axes,
    // re-expressed in each bone's own frame: local = rest * W^-1 * D * W.
    const apply = (b: Driven | undefined, yaw: number, pitch: number, roll: number) => {
      if (!b) return;
      this.tmpE.set(-pitch, yaw, -roll);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpQ2.copy(b.restWorld).invert().multiply(this.tmpQ).multiply(b.restWorld);
      b.bone.quaternion.multiply(this.tmpQ2);
    };
    // Split head motion between neck and head so it bends naturally.
    apply(this.neck, head.yaw * 0.4, head.pitch * 0.4, head.roll * 0.4);
    apply(this.head, head.yaw * (this.neck ? 0.6 : 1), head.pitch * (this.neck ? 0.6 : 1), head.roll * (this.neck ? 0.6 : 1));
    // Eye bones only when the mesh lacks eye-look morphs.
    if (!this.coverage.driven.includes('eyeLookOutLeft')) for (const e of this.eyes) apply(e, gaze.x * 0.35, gaze.y * 0.25, 0);
    this.applyPokes(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Swing poked bones: rotate about a world axis, re-expressed in the bone's frame. */
  private applyPokes(dt: number) {
    if (!this.pokes.length || !this.root) return;
    this.root.updateMatrixWorld(true);
    const w = new THREE.Quaternion();
    const d = new THREE.Quaternion();
    for (const p of this.pokes) {
      p.spring = stepSpring(p.spring, dt);
      p.bone.getWorldQuaternion(w);
      d.setFromAxisAngle(p.axis, p.spring.angle);
      // local' = local * W^-1 * D * W turns the bone by D in world space.
      p.bone.quaternion.multiply(w.clone().invert().multiply(d).multiply(w));
      p.bone.updateMatrixWorld(true);
    }
    this.pokes = this.pokes.filter((p) => !springAtRest(p.spring));
  }

  dispose() {
    this.renderer.dispose();
  }
}
