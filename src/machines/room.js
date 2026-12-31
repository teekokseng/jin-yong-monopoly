// The room both dice machines stand in: one renderer, lights, coins, petals and advertising boards
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { billboards } from "./billboard.js";
import { createPachi } from "./pachiPlay.js";
import { wakeSound } from "./sound.js";
import { add, coinGeo, glow, gold, paint, studio } from "./wheelCabinet.js";
import { createWheel } from "./wheelPlay.js";

const TURN = Math.PI * 2;
const COINS = 220;
const PETALS = 40;
const lerp = (a, b, k) => a + (b - a) * k;

let ready = null;
export function machineRoom() {
  ready ??= build().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

async function build() {
  const canvas = document.createElement("canvas");
  canvas.className = "machine-canvas";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 8, 80);
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.62;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const key = new THREE.DirectionalLight("#fff4e6", 1.25);
  key.position.set(-3, 7, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 7, bottom: -6, near: 1, far: 22 });
  key.shadow.radius = 3;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  for (const [color, x, y] of [["#ff3a90", -4.5, 2], ["#3aa0ff", 4.5, 0]]) {
    const light = new THREE.PointLight(color, 20, 13);
    light.position.set(x, y, 3);
    scene.add(light);
  }

  // Back wall with soft lanterns, and slow rays
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(48, 30), new THREE.MeshBasicMaterial({ depthWrite: false, map: paint(1024, 640, (c, w, h) => {
    const q = c.createRadialGradient(w / 2, h * 0.45, 20, w / 2, h * 0.45, w * 0.55);
    q.addColorStop(0, "#7a2a9a");
    q.addColorStop(0.4, "#2c0f5e");
    q.addColorStop(1, "#070212");
    c.fillStyle = q;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      c.globalAlpha = 0.07 + rnd() * 0.15;
      c.fillStyle = ["#ff5a9a", "#ffc24a", "#5a8aff", "#ff7a4a", "#b05aff"][i % 5];
      c.beginPath();
      c.arc(rnd() * w, rnd() * h, 5 + rnd() * 20, 0, TURN);
      c.fill();
    }
  }) }));
  wall.position.z = -8;
  const rays = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), add(paint(1024, 1024, (c) => {
    c.translate(512, 512);
    for (let i = 0; i < 16; i++) {
      c.rotate(TURN / 16);
      const q = c.createRadialGradient(0, 0, 60, 0, 0, 510);
      q.addColorStop(0, "#ffd0f0");
      q.addColorStop(0.5, "#c05aff55");
      q.addColorStop(1, "#4020ff00");
      c.fillStyle = q;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, 510, -0.09, 0.09);
      c.fill();
    }
  }), "#fff", { opacity: 0.16 }));
  rays.position.set(0, 1.5, -5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 34).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: "#3a1470", roughness: 0.16, metalness: 0.6, clearcoat: 0.4, envMapIntensity: 0.35 }));
  floor.receiveShadow = true;
  scene.add(wall, rays, floor);
  const boards = billboards(scene);

  // Petals, and coins that leap from the tray or rain down
  const petals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, map: paint(64, 64, (c) => {
    const q = c.createLinearGradient(0, 0, 0, 64);
    q.addColorStop(0, "#fff0f6");
    q.addColorStop(1, "#ff7ab8");
    c.fillStyle = q;
    c.beginPath();
    c.moveTo(32, 60);
    c.bezierCurveTo(4, 40, 8, 6, 28, 6);
    c.lineTo(32, 14);
    c.lineTo(36, 6);
    c.bezierCurveTo(56, 6, 60, 40, 32, 60);
    c.fill();
  }) }), PETALS);
  petals.frustumCulled = false;
  const drift = Array.from({ length: PETALS }, (_, i) => ({ x: (rnd() - 0.5) * 16, y: rnd() * 13, z: i % 4 ? -3.4 + rnd() * 1.5 : 1 + rnd() * 1.6, v: 0.35 + rnd() * 0.35, p: rnd() * TURN }));
  const coinMat = new THREE.MeshStandardMaterial({ color: "#ffc83a", metalness: 0.75, roughness: 0.22, emissive: "#c06a00", emissiveIntensity: 0.6 });
  const flying = new THREE.InstancedMesh(coinGeo(), coinMat, COINS);
  flying.frustumCulled = false;
  scene.add(petals, flying);
  const coins = [];
  const dummy = new THREE.Object3D();
  let rain = 0;
  const starMap = glow("#ffffff", 1);

  const world = {
    scene,
    rnd,
    calm,
    // Coin heaps at a machine's feet and in its tray: [x, y, z, spreadX, height, count, scale]
    heap(group, piles) {
      const total = piles.reduce((sum, pile) => sum + pile[5], 0);
      const mesh = new THREE.InstancedMesh(coinGeo(), gold, total);
      let n = 0;
      for (const [x, y, z, spread, height, count, scale] of piles) {
        for (let i = 0; i < count; i++) {
          const a = rnd() * TURN;
          const q = Math.sqrt(rnd());
          dummy.position.set(x + Math.cos(a) * q * spread, y + rnd() * height * (1.1 - q), z + Math.sin(a) * q * Math.min(0.5, spread));
          dummy.rotation.set(rnd() * 1.6 + (scale > 1 ? 0.2 : -0.8), rnd() * 1.6 - 0.8, rnd() * TURN);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(n++, dummy.matrix);
        }
      }
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    },
    glints(group, points, z) {
      return points.map(([x, y], i) => {
        const star = new THREE.Sprite(add(starMap, i % 3 ? "#fff2c4" : "#ffffff"));
        star.position.set(x, y, z);
        group.add(star);
        return { star, p: i * 1.7, v: 0.5 + (i % 5) * 0.13 };
      });
    },
    burst(count, y, spread = 3) {
      for (let i = 0; i < count && coins.length < COINS; i++) coins.push({ x: (Math.random() - 0.5) * spread, y, z: 0.9 + Math.random() * 0.3, vx: (Math.random() - 0.5) * 5, vy: 6 + Math.random() * 8, vz: 0.6 + Math.random() * 2.2, a: Math.random() * TURN, b: Math.random() * TURN, s: 4 + Math.random() * 8, n: 0 });
    },
    rain(seconds) {
      rain = seconds;
    },
  };

  const machines = { wheel: createWheel(world), pachislot: await createPachi(world) };
  const show = (id) => {
    for (const [name, one] of Object.entries(machines)) one.group.visible = name === id;
  };

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.14, 0.45, 1.08);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let now = null;
  let raf = 0;
  let clock = 0;
  let quality = 1;
  let late = 0;
  let insets = { right: 0, bottom: 0 };
  let look = { x: 0, y: 0, d: 30 };
  // Leaning in would push a phone's advertising board off the top
  let still = calm;
  const mouse = { x: 0, y: 0, sx: 0, sy: 0, zoom: 0 };

  function fit() {
    if (!now) return;
    const w = Math.max(1, canvas.parentElement?.clientWidth || innerWidth);
    const h = Math.max(1, canvas.parentElement?.clientHeight || innerHeight);
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (w * h))) * quality;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    camera.aspect = w / h;
    const freeW = w - insets.right;
    const freeH = h - insets.bottom;
    const portrait = freeW < freeH;
    const { top, bottom, width } = now.size;
    const extra = portrait ? boards.bannerHeight : 0;
    still = calm || extra > 0;
    const tan = Math.tan((camera.fov / 2) * (Math.PI / 180));
    const d = Math.max(((top - bottom + extra + 0.35) / (2 * tan)) * (h / freeH), ((width + 0.3) / (2 * tan)) * (h / freeW));
    const unit = (2 * tan * d) / h;
    look = { d, x: (insets.right / 2) * unit, y: (top + extra + bottom) / 2 - (insets.bottom / 2) * unit };
    boards.place(portrait, (freeW * unit - width) / 2, width / 2, (top + bottom) / 2 + 1.2, top);
    floor.position.set(0, now.size.floor, 9);
    camera.updateProjectionMatrix();
  }

  function moveCoins(dt) {
    if (rain > 0) {
      rain -= dt;
      for (let i = 0; i < 3 && coins.length < COINS; i++) coins.push({ x: (Math.random() - 0.5) * 8, y: now.size.top + 1, z: 0.9 + Math.random() * 2, vx: 0, vy: -1, vz: 0, a: Math.random() * TURN, b: Math.random() * TURN, s: 4 + Math.random() * 8, n: 0 });
    }
    const ground = now.size.floor + 0.14;
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.vy -= 11 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.a += c.s * dt;
      if (c.y < ground && c.vy < 0) {
        c.vy *= -0.38;
        c.y = ground;
        c.vx *= 0.6;
        c.vz *= 0.6;
        c.n += 1;
      }
      if (c.n > 4) coins.splice(i, 1);
    }
    coins.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(c.a, c.b, c.a * 0.4);
      dummy.scale.setScalar(1.25);
      dummy.updateMatrix();
      flying.setMatrixAt(i, dummy.matrix);
    });
    flying.count = coins.length;
    flying.instanceMatrix.needsUpdate = true;
  }

  function movePetals(dt) {
    drift.forEach((p, i) => {
      p.y -= p.v * dt;
      if (p.y < -6) p.y = 7;
      dummy.position.set(p.x + Math.sin(clock * 0.6 + p.p) * 0.5, p.y, p.z);
      dummy.rotation.set(clock * 0.7 + p.p, clock * 0.5 + p.p, clock * 0.3);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      petals.setMatrixAt(i, dummy.matrix);
    });
    petals.instanceMatrix.needsUpdate = true;
  }

  function frame(dt) {
    clock += dt;
    const winning = now.frame(dt, clock);
    scene.environmentRotation.y = Math.sin(clock * 0.45) * 0.8;
    scene.environmentRotation.x = Math.sin(clock * 0.31) * 0.16;
    rays.rotation.z = clock * 0.05;
    rays.material.opacity = lerp(rays.material.opacity, winning ? 0.4 : 0.16, 0.04);
    boards.tick(clock);
    movePetals(dt);
    moveCoins(dt);
    for (const g of now.glints) {
      const q = Math.pow(Math.max(0, Math.sin(clock * g.v * 1.3 + g.p)), 10);
      g.star.scale.setScalar(0.05 + q * (winning ? 1.2 : 0.85));
      g.star.material.opacity = q;
      g.star.material.rotation = clock * 0.2 + g.p;
    }
    mouse.sx = lerp(mouse.sx, calm ? 0 : mouse.x, 0.05);
    mouse.sy = lerp(mouse.sy, calm ? 0 : mouse.y, 0.05);
    mouse.zoom = lerp(mouse.zoom, still ? 0 : now.zoom(), 0.05);
    camera.position.set(look.x + mouse.sx * 1.6, look.y + 0.6 - mouse.sy * 0.6, look.d * (1 - 0.05 * mouse.zoom));
    camera.lookAt(look.x, look.y, 0);
    composer.render(dt);
  }

  // A slow phone gets a softer picture instead of a jerky one
  function watchSpeed(dt) {
    if (document.hidden) return;
    late = dt > 0.026 ? late + dt : Math.max(0, late - dt * 2);
    if (late < 1.5) return;
    late = 0;
    if (quality > 0.55) {
      quality *= 0.75;
      fit();
    } else bloom.enabled = false;
  }

  let last = 0;
  function loop(time) {
    if (!now) return;
    const dt = Math.min(0.05, Math.max(0, (time - last) / 1000));
    last = time;
    watchSpeed(dt);
    frame(dt);
    raf = requestAnimationFrame(loop);
  }

  // Draw each machine once, tiny and unseen, so the first real frame has nothing left to prepare
  renderer.setSize(64, 64, false);
  composer.setSize(64, 64);
  camera.position.set(0, 0.5, 30);
  camera.lookAt(0, 0, 0);
  for (const id of Object.keys(machines)) {
    show(id);
    await renderer.compileAsync(scene, camera);
    composer.render(0);
    await new Promise((next) => setTimeout(next, 0));
  }

  addEventListener("resize", fit);
  addEventListener("pointermove", (event) => {
    mouse.x = (event.clientX / innerWidth) * 2 - 1;
    mouse.y = (event.clientY / innerHeight) * 2 - 1;
  });
  const ray = new THREE.Raycaster();
  const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const point = new THREE.Vector3();

  return {
    canvas,
    open(id, options) {
      now = machines[id];
      show(id);
      coins.length = 0;
      rain = 0;
      boards.shuffle();
      wakeSound();
      now.open(options);
      fit();
      cancelAnimationFrame(raf);
      last = performance.now();
      late = -0.8;
      raf = requestAnimationFrame(loop);
    },
    close() {
      cancelAnimationFrame(raf);
      now?.close();
      now = null;
    },
    setGoal: (goal, text) => now?.setGoal(goal, text),
    setGold: (on) => now?.setGold?.(on),
    setInsets(right, bottom) {
      insets = { right, bottom };
      fit();
    },
    pull: () => now?.pull(),
    stop: (reel) => now?.stop?.(reel),
    act: () => now?.act(),
    choose: (symbol) => now?.choose?.(symbol),
    tap(x, y) {
      if (!now) return;
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), camera);
      if (ray.ray.intersectPlane(front, point)) now.tap(point.x, point.y);
    },
    debug: () => ({ quality, calls: renderer.info.render.calls, textures: renderer.info.memory.textures, ...now?.debug() }),
  };
}
