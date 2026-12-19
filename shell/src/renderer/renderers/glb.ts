/**
 * Path A renderer: shows the user's own exported character (.glb with ARKit
 * morph targets, e.g. a Humanoit rigged export) and drives its face.
 * The character file stays on the user's machine; nothing is bundled.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Frame } from '../avatar';
import { ARKIT_52, isEyeBone, isHeadBone, isNeckBone, resolveBindings } from './bindings';
import type { FaceRenderer } from './types';

interface MorphMesh { mesh: THREE.Mesh; bind: Map<string, number> }

export class GlbRenderer implements FaceRenderer {
  readonly name = 'glb';
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(22, 1, 0.01, 50);
  private morphs: MorphMesh[] = [];
  private head?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  private neck?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  private eyes: { bone: THREE.Object3D; rest: THREE.Quaternion }[] = [];
  private mixer?: THREE.AnimationMixer;
  private last = performance.now();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  readonly coverage: { driven: string[]; missing: string[] } = { driven: [], missing: [] };

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: false });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(0.6, 1.2, 1.4);
    const rim = new THREE.DirectionalLight(0xbcd4ff, 0.9);
    rim.position.set(-1, 1, -1.2);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x404040, 0.4));
  }

  async load(data: ArrayBuffer, morphMap: Record<string, string>) {
    const gltf = await new GLTFLoader().parseAsync(data, '');
    const root = gltf.scene;
    this.scene.add(root);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.morphTargetDictionary && m.morphTargetInfluences) {
        const names = Object.entries(m.morphTargetDictionary).sort((a, b) => a[1] - b[1]).map(([n]) => n);
        const bind = resolveBindings(ARKIT_52, names, morphMap);
        if (bind.size) this.morphs.push({ mesh: m, bind });
      }
      if ((o as THREE.Bone).isBone || o.type === 'Object3D') {
        const n = o.name.toLowerCase();
        if (!this.head && isHeadBone(n)) this.head = { bone: o, rest: o.quaternion.clone() };
        if (!this.neck && isNeckBone(n)) this.neck = { bone: o, rest: o.quaternion.clone() };
        if (isEyeBone(n) && this.eyes.length < 2) this.eyes.push({ bone: o, rest: o.quaternion.clone() });
      }
    });
    const driven = new Set(this.morphs.flatMap((m) => [...m.bind.keys()]));
    this.coverage.driven = [...driven];
    this.coverage.missing = ARKIT_52.filter((n) => !driven.has(n));
    if (!driven.size) console.warn('[johnny5] the character has no ARKit morph targets; the face will not move');
    if (this.coverage.missing.length) console.info('[johnny5] channels the character lacks:', this.coverage.missing.join(', '));

    const idle = gltf.animations.find((a) => /idle|breath/i.test(a.name));
    if (idle) {
      this.mixer = new THREE.AnimationMixer(root);
      this.mixer.clipAction(idle).play();
    }
    this.frame(root);
  }

  /** Put the camera in front of the face (glTF faces +Z). */
  private frame(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    const target = new THREE.Vector3();
    if (this.head) this.head.bone.getWorldPosition(target);
    else new THREE.Box3().setFromObject(root).getCenter(target);
    const box = new THREE.Box3().setFromObject(root);
    const height = box.max.y - box.min.y;
    // A human head is about 1/7.5 of body height; frame head and shoulders.
    const span = this.head ? Math.max(0.35, height / 4.5) : height * 1.1;
    const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    target.y -= this.head ? span * 0.12 : 0;
    this.camera.position.set(target.x, target.y + span * 0.05, target.z + dist);
    this.camera.lookAt(target);
  }

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  render({ weights, head, gaze }: Frame) {
    const now = performance.now();
    this.mixer?.update(Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    for (const { mesh, bind } of this.morphs) {
      const inf = mesh.morphTargetInfluences!;
      for (const [ch, idx] of bind) inf[idx] = weights[ch] ?? 0;
    }
    const apply = (b: { bone: THREE.Object3D; rest: THREE.Quaternion } | undefined, yaw: number, pitch: number, roll: number) => {
      if (!b) return;
      this.tmpE.set(-pitch, yaw, -roll);
      b.bone.quaternion.copy(b.rest).multiply(this.tmpQ.setFromEuler(this.tmpE));
    };
    // Split head motion between neck and head so it bends naturally.
    apply(this.neck, head.yaw * 0.4, head.pitch * 0.4, head.roll * 0.4);
    apply(this.head, head.yaw * (this.neck ? 0.6 : 1), head.pitch * (this.neck ? 0.6 : 1), head.roll * (this.neck ? 0.6 : 1));
    // Eye bones only when the mesh lacks eye-look morphs.
    if (!this.coverage.driven.includes('eyeLookOutLeft')) for (const e of this.eyes) apply(e, gaze.x * 0.35, gaze.y * 0.25, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
