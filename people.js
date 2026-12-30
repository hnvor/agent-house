// People and animals: look, pose, gait, what they are doing
import { THREE, SHAFT, LH, fy, cx, colAt } from './gfx.js';
import { got, PEOPLE, DOGS, CHICKEN } from './items.js';
import { fuseRig } from './batch.js';
import { clone } from './lib/addons/utils/SkeletonUtils.js';
const LANE = 4.05,
  X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  q1 = new THREE.Quaternion(),
  q2 = new THREE.Quaternion(),
  q3 = new THREE.Quaternion(),
  v1 = new THREE.Vector3();
export const HAIR = ['#3a2620', '#8a4b26', '#d9a441', '#23232e', '#b5452c', '#6b4b8f'],
  SHIRT = ['#e2574c', '#3f8fd0', '#f0b63c', '#4fae7c', '#8b6fd0', '#f08a5a', '#e9e6df', '#38507a'];
const SKIN = ['#f2c4a0', '#e0a57c', '#b57a52', '#8a5a3c'];
const CLOTH = {
  'c/kZ3DmIoGip': 'White',
  'c/gKLBoRsyKe': 'Purple',
  'c/JFrLIKqvCH': 'Tie',
  'c/7pn3R6hPvE': 'Brown',
  'c/Yg2bQZO6Hj': 'Worker_Vest',
  'c/nIItLV9nxS': 'LimeGreen',
  'c/qJ2gsTUBHL': 'White',
};

function rig(name, h, headK = 1) {
  const src = got(name),
    o = clone(src.scene),
    g = new THREE.Group(),
    mats = new Map(),
    bones = {};
  const box = new THREE.Box3().setFromObject(src.scene),
    size = box.getSize(new THREE.Vector3());
  o.scale.multiplyScalar(h / size.y);
  g.add(o);
  o.traverse(m => {
    if (m.isBone) bones[m.name.replace(/[^\w]/g, '')] = m;
    if (m.isMesh) {
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      const one = a => {
        if (!mats.has(a.name)) mats.set(a.name, Object.assign(a.clone(), { roughness: 0.75, metalness: 0 }));
        return mats.get(a.name);
      };
      m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
    }
  });
  if (headK !== 1 && bones.Head) bones.Head.scale.setScalar(headK);
  const mixer = new THREE.AnimationMixer(o),
    acts = {};
  for (const c of src.animations) {
    const n = c.name.split('|').at(-1);
    acts[n] ??= mixer.clipAction(
      headK !== 1
        ? new THREE.AnimationClip(
            c.name,
            c.duration,
            c.tracks.filter(t => !/Head\.scale/.test(t.name)),
          )
        : c,
    );
  }
  return { g, o, bones, mats, mixer, acts, now: null };
}
const turn = (bone, axis, a) => {
  if (!bone) return;
  bone.parent.getWorldQuaternion(q1);
  q2.setFromAxisAngle(axis, a);
  q3.copy(q1).invert().multiply(q2).multiply(q1);
  bone.quaternion.premultiply(q3);
};

export class Actor {
  constructor(world, kind, look = 0) {
    this.w = world;
    this.kind = kind;
    this.r =
      kind === 'person'
        ? rig(PEOPLE[look % PEOPLE.length], 2.2, 1.7)
        : kind === 'dog'
          ? rig(DOGS[look % DOGS.length], 1.05)
          : rig(CHICKEN, 0.72);
    this.root = this.r.g;
    this.l = 0;
    this.path = [];
    this.speed = kind === 'person' ? 2.7 : kind === 'dog' ? 3.2 : 1.1;
    this.pose = 'stand';
    this.wait = 1 + Math.random() * 3;
    this.face = 0;
    this.phase = Math.random() * 9;
    this.happy = 0;
    if (kind === 'person') {
      const m = this.r.mats,
        set = (n, c) => m.get(n)?.color.set(c);
      const pick = (a, k) => a[(look * k + 3) % a.length];
      for (const n of ['Hair', 'Hair_Brown', 'Hair_Blond']) set(n, pick(HAIR, 5));
      set('Eyebrows', '#3a2620');
      set('Skin', pick(SKIN, 3));
      set('Skin_Darker', pick(SKIN, 3));
      set(CLOTH[PEOPLE[look % PEOPLE.length]], pick(SHIRT, 7));
    }
    if (kind === 'dog' && look) {
      const m = this.r.mats;
      m.get('Main')?.color.set('#6b3a24');
      m.get('Main_Light')?.color.set('#f6ecdc');
    }
    fuseRig(this.root);
    this.root.updateMatrixWorld(true);
    this.root.traverse(m => {
      if (m.isSkinnedMesh) {
        m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.2).applyMatrix4(
          m.matrixWorld.clone().invert(),
        );
        m.frustumCulled = true;
      }
    });
    /* whoever is off screen is not drawn */ this.play('Idle');
    world.scene.add(this.root);
    this.root.userData.actor = this;
  }
  play(n, fade = 0.25, speed = 1) {
    const a = this.r.acts[n] ?? this.r.acts.Idle;
    if (!a || this.r.now === a) {
      if (a) a.timeScale = speed;
      return;
    }
    a.reset().setEffectiveWeight(1).play();
    a.timeScale = speed;
    if (this.r.now) a.crossFadeFrom(this.r.now, fade);
    this.r.now = a;
  }
  put(l, x, z) {
    this.l = l;
    this.up = false;
    this.path = [];
    this.root.position.set(x, fy(l), z);
  }
  go(l, x, z, then) {
    // the corridor at the front edge is always clear; between floors they take the lift
    this.pose = 'stand';
    const p = this.root.position,
      path = [],
      far = this.up || l !== this.l,
      out = Object.assign([0, LANE], { out: true });
    if (!this.up) p.y = fy(this.l);
    if (this.up) path.push({ lift: l }, out);
    else if (far) path.push([p.x, LANE], [0, LANE], { call: true }, [0, 2], { lift: l }, out);
    else if (Math.abs(p.x - x) > 2.5) path.push([p.x, LANE]);
    if (far || Math.abs(p.x - x) > 2.5) path.push([x, LANE]);
    path.push([x, z]);
    this.path = path;
    this.then = then;
  }
  sit(x, y, z, r, rest) {
    this.up = false;
    this.path = [];
    this.pose = rest ? 'rest' : 'sit';
    this.root.position.set(x, fy(this.l) + y, z);
    this.face = r;
    this.play('Idle');
  }
  update(dt) {
    const p = this.root.position;
    this.happy = Math.max(0, this.happy - dt);
    let moving = false;
    if (this.path.length) {
      const t = this.path[0];
      moving = true;
      if (t.call) {
        moving = false;
        this.face = Math.PI;
        if (this.w.call(this, p.y)) this.path.shift();
      } else if (t.lift != null) {
        const y = fy(t.lift),
          s = 6.5 * dt;
        moving = false;
        this.up = true;
        this.face = 0;
        if (Math.abs(p.y - y) <= s) {
          p.y = y;
          this.l = t.lift;
          this.up = false;
          this.path.shift();
        } else p.y += Math.sign(y - p.y) * s;
        this.w.move(this, p.y);
      } else {
        const dx = t[0] - p.x,
          dz = t[1] - p.z,
          d = Math.hypot(dx, dz),
          s = this.speed * dt * (this.path.length > 3 && this.kind === 'person' ? 1.35 : 1);
        if (d > 0.05) this.face = Math.atan2(dx, dz);
        if (d <= s) {
          p.x = t[0];
          p.z = t[1];
          this.path.shift();
        } else {
          p.x += (dx / d) * s;
          p.z += (dz / d) * s;
        }
      }
      if (!this.path.length) {
        const f = this.then;
        this.then = null;
        f?.();
        moving = this.path.length > 0;
      }
    } else this.think?.(dt);
    if (this.pose === 'stand')
      this.play(
        moving
          ? this.kind === 'chicken'
            ? 'Run'
            : 'Walk'
          : this.happy
            ? this.kind === 'person'
              ? 'Wave'
              : this.kind === 'dog'
                ? 'Idle_2'
                : 'Idle_Peck'
            : (this.anim ?? 'Idle'),
        0.25,
        moving ? (this.kind === 'person' ? 1.25 : 1) : 1,
      );
    q1.setFromAxisAngle(Y, this.face);
    this.root.quaternion.slerp(q1, Math.min(1, dt * 10));
    this.r.mixer.update(dt);
    const b = this.r.bones;
    if (this.kind === 'person' && this.pose !== 'stand') {
      // the models have no sitting animation, so legs and arms are bent here
      this.root.updateMatrixWorld(true);
      v1.copy(X).applyQuaternion(this.root.quaternion);
      const t = performance.now() / 1000 + this.phase,
        typing = this.pose === 'sit' && this.typing;
      for (const s of ['L', 'R']) {
        turn(b['UpperLeg' + s], v1, -1.5);
        b['UpperLeg' + s]?.updateMatrixWorld(true);
        turn(b['LowerLeg' + s], v1, 1.5);
        const k = s === 'L' ? 0 : 1.7;
        if (typing) {
          turn(b['UpperArm' + s], v1, -0.75);
          b['UpperArm' + s]?.updateMatrixWorld(true);
          turn(b['LowerArm' + s], v1, -0.75 + Math.sin(t * 13 + k) * 0.1);
        } else {
          turn(b['UpperArm' + s], v1, -0.45);
          b['UpperArm' + s]?.updateMatrixWorld(true);
          turn(b['LowerArm' + s], v1, -0.5);
        }
      }
      turn(b.Head, v1, typing ? 0.1 + Math.sin(t * 0.8) * 0.05 : Math.sin(t * 0.5) * 0.06);
    }
  }
  remove() {
    this.w.free(this);
    this.w.scene.remove(this.root);
  }
}
