import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Microscópio 3D da página inicial, modelado em código (sem arquivos de modelo).
 * As peças se encaixam na abertura, depois o microscópio gira devagar, troca de objetiva
 * e responde ao arrasto e ao movimento do ponteiro. A marca Simumed vai gravada no braço e na base.
 */

type Part = { obj: THREE.Object3D; home: THREE.Vector3; from: THREE.Vector3; spin: number; delay: number };

const TEAL = 0x46d6c2;

function brandTexture(vertical: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d")!;
  const draw = () => {
    g.clearRect(0, 0, c.width, c.height);
    // marca: quadrado com traço de ECG + "simu" + "med"
    g.fillStyle = "#0a1a2f";
    g.beginPath();
    g.roundRect(40, 48, 160, 160, 38);
    g.fill();
    g.strokeStyle = "#12a396";
    g.lineWidth = 14;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    const pts = [[68, 136], [96, 136], [108, 108], [128, 160], [142, 124], [152, 136], [176, 136]];
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.font = "800 150px 'Plus Jakarta Sans Variable', 'Inter Variable', sans-serif";
    g.textBaseline = "middle";
    g.fillStyle = "#0a1a2f";
    g.fillText("simu", 236, 132);
    const w = g.measureText("simu").width;
    g.fillStyle = "#0b7a72";
    g.fillText("med", 236 + w, 132);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (vertical) {
    tex.center.set(0.5, 0.5);
  }
  // redesenha quando a fonte do logotipo terminar de carregar
  document.fonts?.load("800 150px 'Plus Jakarta Sans Variable'").then(() => {
    draw();
    tex.needsUpdate = true;
  });
  return tex;
}

function softShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grad.addColorStop(0, "rgba(0,0,0,0.55)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, "rgba(70,214,194,0.55)");
  grad.addColorStop(0.45, "rgba(70,214,194,0.16)");
  grad.addColorStop(1, "rgba(70,214,194,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function mountMicroscope(canvas: HTMLCanvasElement, opts: { reduceMotion: boolean }): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 3.4, 12.2);
  camera.lookAt(0, 2.25, 0);

  scene.add(new THREE.HemisphereLight(0xdfefff, 0x0a1a2f, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(4, 8, 6);
  scene.add(key);
  const rim = new THREE.PointLight(TEAL, 40, 14, 2);
  rim.position.set(-3.2, 3.5, -2.5);
  scene.add(rim);

  // materiais
  const enamel = new THREE.MeshPhysicalMaterial({ color: 0xf1f4f8, roughness: 0.32, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x173a63, roughness: 0.38, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2533, roughness: 0.55, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe5ec, roughness: 0.16, metalness: 1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141c27, roughness: 0.85 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xcfeaf5, roughness: 0.05, transparent: true, opacity: 0.45 });
  const specimen = new THREE.MeshStandardMaterial({ color: 0xe0699c, emissive: 0x6b1f45, roughness: 0.6 });
  const led = new THREE.MeshBasicMaterial({ color: 0xbff7ee });
  const beamMat = new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

  const model = new THREE.Group();
  scene.add(model);
  const parts: Part[] = [];
  const add = (obj: THREE.Object3D, from: [number, number, number], delay: number, spin = 0) => {
    model.add(obj);
    parts.push({ obj, home: obj.position.clone(), from: new THREE.Vector3(...from), spin, delay });
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    return m;
  };

  // base com iluminador e marca na frente
  const base = new THREE.Group();
  base.add(mesh(new RoundedBoxGeometry(3.4, 0.55, 2.7, 5, 0.1), enamel, 0, 0.275, 0.05));
  base.add(mesh(new RoundedBoxGeometry(3.0, 0.08, 2.3, 3, 0.04), navy, 0, 0.58, 0.05));
  base.add(mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.1, 40), chrome, 0, 0.66, 0.3));
  base.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 40), led, 0, 0.72, 0.3));
  const frontLogo = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.36), new THREE.MeshBasicMaterial({ map: brandTexture(false), transparent: true }));
  frontLogo.position.set(0, 0.27, 1.405);
  base.add(frontLogo);
  add(base, [0, -2.2, 0], 0);

  // braço (perfil em C extrudado) com a marca nas laterais
  const s = new THREE.Shape();
  s.moveTo(-1.2, 0.55);
  s.lineTo(-0.5, 0.55);
  s.lineTo(-0.5, 2.9);
  s.quadraticCurveTo(-0.5, 3.3, -0.1, 3.3);
  s.lineTo(0.15, 3.3);
  s.lineTo(0.15, 3.95);
  s.lineTo(-0.4, 3.95);
  s.quadraticCurveTo(-1.2, 3.95, -1.2, 3.1);
  s.lineTo(-1.2, 0.55);
  const armGeo = new THREE.ExtrudeGeometry(s, { depth: 0.62, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4, curveSegments: 24 });
  armGeo.translate(0, 0, -0.31);
  const arm = new THREE.Group();
  const armMesh = new THREE.Mesh(armGeo, enamel);
  armMesh.rotation.y = -Math.PI / 2;
  arm.add(armMesh);
  const sideTex = brandTexture(true);
  for (const side of [1, -1]) {
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: sideTex, transparent: true }));
    logo.position.set(side * 0.38, 2.3, -0.85);
    logo.rotation.set(0, (side * Math.PI) / 2, Math.PI / 2);
    arm.add(logo);
  }
  // botões de foco
  for (const side of [1, -1]) {
    const coarse = mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 36), navy, side * 0.47, 1.0, -0.85);
    coarse.rotation.z = Math.PI / 2;
    const fine = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 28), chrome, side * 0.62, 1.0, -0.85);
    fine.rotation.z = Math.PI / 2;
    arm.add(coarse, fine);
  }
  add(arm, [0, 0, -3.2], 0.12);

  // platina com lâmina e amostra
  const stage = new THREE.Group();
  stage.add(mesh(new THREE.BoxGeometry(0.55, 0.35, 0.75), dark, 0, 1.95, -0.3));
  stage.add(mesh(new RoundedBoxGeometry(2.0, 0.11, 1.75, 3, 0.04), dark, 0, 2.08, 0.3));
  stage.add(mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.36, 32), dark, 0, 1.78, 0.3));
  stage.add(mesh(new THREE.BoxGeometry(1.25, 0.022, 0.42), glass, 0, 2.147, 0.42));
  stage.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.008, 32), specimen, 0, 2.162, 0.42));
  for (const side of [1, -1]) {
    const clip = mesh(new THREE.BoxGeometry(0.55, 0.03, 0.08), chrome, side * 0.55, 2.17, 0.62);
    clip.rotation.y = side * 0.25;
    stage.add(clip);
  }
  add(stage, [2.6, 0.6, 1.2], 0.24);

  // feixe de luz do iluminador até a lâmina
  const beam = mesh(new THREE.CylinderGeometry(0.1, 0.2, 1.4, 32, 1, true), beamMat, 0, 1.38, 0.3);
  model.add(beam);

  // cabeça binocular
  const head = new THREE.Group();
  head.add(mesh(new RoundedBoxGeometry(0.95, 0.6, 1.15, 4, 0.14), enamel, 0, 4.22, -0.12));
  const tubes = new THREE.Group();
  tubes.position.set(0, 4.45, 0.15);
  tubes.rotation.x = -Math.PI / 4.2;
  tubes.add(mesh(new RoundedBoxGeometry(0.85, 0.22, 0.4, 3, 0.08), enamel, 0, 0.05, 0));
  for (const side of [1, -1]) {
    tubes.add(mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.95, 28), dark, side * 0.22, 0.55, 0));
    const cup = mesh(new THREE.TorusGeometry(0.115, 0.045, 14, 32), rubber, side * 0.22, 1.03, 0);
    cup.rotation.x = Math.PI / 2;
    tubes.add(cup);
  }
  head.add(tubes);
  add(head, [0, 3.2, 0], 0.36);

  // revólver com as objetivas (cores padrão 4×, 10×, 40×, 100×)
  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 3.27, 0.22);
  turretPivot.rotation.x = 0.18;
  const turret = new THREE.Group();
  turret.add(mesh(new THREE.CylinderGeometry(0.44, 0.36, 0.2, 40), chrome, 0, 0, 0));
  const bands = [0xd64545, 0xe8c547, 0x3b82f6, 0xf5f7fa];
  bands.forEach((color, i) => {
    const a = (i / bands.length) * Math.PI * 2;
    const len = 0.38 + i * 0.08;
    const obj = new THREE.Group();
    obj.position.set(Math.sin(a) * 0.24, -0.1 - len / 2, Math.cos(a) * 0.24);
    obj.add(mesh(new THREE.CylinderGeometry(0.085, 0.11, len, 24), chrome));
    obj.add(mesh(new THREE.CylinderGeometry(0.113, 0.113, 0.05, 24), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }), 0, len * 0.18, 0));
    turret.add(obj);
  });
  turretPivot.add(turret);
  const turretPart = new THREE.Group();
  turretPart.add(turretPivot);
  add(turretPart, [-2.4, 1.2, 1.4], 0.48, Math.PI);

  // sombra suave e brilho de fundo
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: softShadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  scene.add(shadow);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(5.6, 5.6, 1);
  glow.position.set(0, 2.3, -2.5);
  scene.add(glow);

  // partículas (células) subindo devagar
  const N = 90;
  const pos = new Float32Array(N * 3);
  const seeds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 7;
    pos[i * 3 + 1] = Math.random() * 5.5;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 5 - 0.5;
    seeds[i] = 0.15 + Math.random() * 0.35;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: TEAL, size: 0.05, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(particles);

  // interação
  let yaw = -0.55;
  let yawVel = 0;
  let dragging = false;
  let lastX = 0;
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  const onDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    tilt.tx = ((e.clientY - r.top) / r.height - 0.5) * 0.18;
    tilt.ty = ((e.clientX - r.left) / r.width - 0.5) * 0.3;
    if (dragging) {
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      yaw += dx * 0.01;
      yawVel = dx * 0.01 * 60;
      // sem animação contínua, redesenha só quando a pessoa arrasta
      if (opts.reduceMotion) render(0);
    }
  };
  const onUp = () => (dragging = false);
  const onLeave = () => {
    tilt.tx = 0;
    tilt.ty = 0;
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);

  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // em telas estreitas afasta a câmera para caber o microscópio inteiro
    camera.position.z = w / h < 0.9 ? 14.5 : 12.2;
    camera.updateProjectionMatrix();
    if (opts.reduceMotion) render(0);
  };

  const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
  const INTRO = opts.reduceMotion ? 0 : 1.6;
  let turretAngle = 0;
  let turretTarget = 0;
  let nextSwitch = 3.5;

  const render = (t: number) => {
    // abertura: peças chegam e encaixam
    for (const p of parts) {
      const k = INTRO ? ease((t - p.delay) / (INTRO - 0.4)) : 1;
      p.obj.position.copy(p.home).addScaledVector(p.from, 1 - k);
      p.obj.rotation.y = p.spin * (1 - k);
    }
    beamMat.opacity = (INTRO ? ease((t - 1.2) / 0.5) : 1) * (0.2 + 0.05 * Math.sin(t * 2.2));
    model.rotation.y = yaw + tilt.y;
    model.rotation.x = tilt.x;
    model.position.y = Math.sin(t * 0.9) * 0.06;
    turret.rotation.y = turretAngle;
    renderer.render(scene, camera);
  };

  let raf = 0;
  let start = 0;
  let last = 0;
  let visible = true;
  const frame = (now: number) => {
    if (!start) start = now;
    const t = (now - start) / 1000;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (!dragging) {
      yaw += yawVel * dt;
      yawVel *= Math.pow(0.04, dt);
      if (t > INTRO) yaw += 0.22 * dt;
    }
    tilt.x += (tilt.tx - tilt.x) * Math.min(1, dt * 4);
    tilt.y += (tilt.ty - tilt.y) * Math.min(1, dt * 4);
    if (t > nextSwitch) {
      turretTarget += Math.PI / 2;
      nextSwitch = t + 4;
    }
    turretAngle += (turretTarget - turretAngle) * Math.min(1, dt * 5);
    const arr = pGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < N; i++) {
      arr[i * 3 + 1] += seeds[i] * dt;
      if (arr[i * 3 + 1] > 5.6) arr[i * 3 + 1] = 0;
    }
    pGeo.attributes.position.needsUpdate = true;
    render(t);
    raf = requestAnimationFrame(frame);
  };
  const play = () => {
    if (opts.reduceMotion || raf || !visible || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) play();
    else stop();
  });
  io.observe(canvas);
  const onVis = () => (document.hidden ? stop() : play());
  document.addEventListener("visibilitychange", onVis);
  resize();
  if (opts.reduceMotion) render(0);
  else play();

  return () => {
    stop();
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("pointerleave", onLeave);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((mat) => {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      });
    });
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
}
