import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { ArrowRight, KeyRound } from 'lucide-react';
import { COMPANY_LEGAL_NAME } from '../data/xperiservPolicies.ts';

interface CheckoutHero3DProps {
  displayCurrency: 'INR' | 'USD';
  onChangeCurrency: (curr: 'INR' | 'USD') => void;
  onScrollToPricing: () => void;
  onOpenConnectPortal: () => void;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _targetRotX = { v: 0 };
const _targetRotY = { v: 0 };
const _tmpMatrix = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function createCardFaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  // Brushed obsidian-navy low-key architectural base
  const grad = ctx.createLinearGradient(0, 0, 1024, 640);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, '#0a1224');
  grad.addColorStop(1, '#13264b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle precision grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1.5;
  for (let x = 64; x < 1024; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }
  for (let y = 64; y < 640; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Diagonal cobalt specular sheen sweep
  const sheen = ctx.createLinearGradient(120, 0, 820, 640);
  sheen.addColorStop(0, 'rgba(59, 130, 246, 0)');
  sheen.addColorStop(0.45, 'rgba(59, 130, 246, 0.14)');
  sheen.addColorStop(0.55, 'rgba(147, 197, 253, 0.18)');
  sheen.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 1024, 640);

  // Glowing cobalt geometric arc accent
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(820, 210, 220, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(820, 210, 155, 0, Math.PI * 2);
  ctx.stroke();

  // Brand mark top-left
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.roundRect(76, 70, 56, 56, 14);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A', 104, 100);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 32px sans-serif';
  ctx.fillText('Allientic Checkout', 152, 92);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px monospace';
  ctx.fillText('MULTI-GATEWAY · WHITE-LABEL', 152, 122);

  // Top-right currency label
  ctx.textAlign = 'right';
  ctx.fillStyle = '#60a5fa';
  ctx.font = '600 22px monospace';
  ctx.fillText('INR / USD', 944, 102);

  // Subtle card number style reference (non-real display mask)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '500 30px monospace';
  ctx.fillText('PAYU INDIA   ·   ZOHO PAYMENTS', 76, 456);

  // Bottom bar
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(76, 502);
  ctx.lineTo(944, 502);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px monospace';
  ctx.fillText('API KEY VAULT', 76, 540);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 23px sans-serif';
  ctx.fillText('pay.yourdomain.com', 76, 574);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px monospace';
  ctx.fillText('RAILS ACTIVE', 944, 540);
  ctx.fillStyle = '#60a5fa';
  ctx.font = '600 23px monospace';
  ctx.fillText('REST · TLS 1.3', 944, 574);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 240);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.8)');
  grad.addColorStop(0.45, 'rgba(37, 99, 235, 0.18)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const CheckoutHero3D: React.FC<CheckoutHero3DProps> = ({
  displayCurrency,
  onChangeCurrency,
  onScrollToPricing,
  onOpenConnectPortal,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    let frameId = 0;
    let disposed = false;

    // Detect software WebGL strictly for rendering cost (identical scene content)
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param) || '');
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 440);

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const canvasEl = renderer.domElement;
    canvasEl.style.display = 'block';
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    const handleContextRestored = () => {
      if (!disposed) scheduleNext();
    };
    canvasEl.addEventListener('webglcontextlost', handleContextLost);
    canvasEl.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const bgHex = 0x070b14;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 9, 24);

    // Mandatory Studio Environment Reflections (RoomEnvironment, dialed low for dramatic shadows)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.28;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    // Start slightly higher & pulled back for smooth opening sweep
    const targetCamPos = new THREE.Vector3(0, 1.35, 8.2);
    camera.position.set(0, 2.8, 12.2);
    camera.lookAt(0, 0.2, 0);

    // Low-Key Dramatic Studio Lighting Rig (high key-to-fill contrast + cobalt rim separation)
    const hemiLight = new THREE.HemisphereLight(0x1e3a8a, 0x020617, 0.28);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 3.1);
    keyLight.position.set(6.5, 6.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
    keyLight.shadow.radius = 3;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3b82f6, 2.8);
    rimLight.position.set(-5.5, 3.2, -5.0);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x1d4ed8, 0.32);
    fillLight.position.set(-4.5, 1.0, 4.2);
    scene.add(fillLight);

    const rimGlow = new THREE.PointLight(0x2563eb, 4.5, 11, 2);
    rimGlow.position.set(1.6, 0.6, -2.4);
    scene.add(rimGlow);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0x60a5fa, 1.8, 5.0, 1.8);
      softbox.position.set(2.8, 3.8, 4.5);
      softbox.lookAt(1.8, 0.3, 0);
      scene.add(softbox);
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Shared disposable pools
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    // Subtle architectural floor plane + grid (offset to eliminate z-fighting)
    const floorGeo = new THREE.PlaneGeometry(42, 42);
    geometries.push(floorGeo);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0a101d,
      roughness: 0.78,
      metalness: 0.18,
    });
    materials.push(floorMat);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.05;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    const gridHelper = new THREE.GridHelper(32, 32, 0x1e293b, 0x111a2d);
    gridHelper.position.y = -2.02;
    scene.add(gridHelper);

    // Composite Hero Assembly Group (positioned cleanly to the right on wide desktop)
    const heroGroup = new THREE.Group();
    const isDesktop = width >= 960;
    heroGroup.position.set(isDesktop ? 2.25 : 0.0, isDesktop ? 0.25 : -0.15, 0);
    scene.add(heroGroup);

    // Grounded Contact Shadow directly beneath the hero assembly
    const shadowTex = createContactShadowTexture();
    textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(6.2, 6.2);
    geometries.push(shadowGeo);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
    });
    materials.push(shadowMat);
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(heroGroup.position.x, -1.98, 0);
    scene.add(contactShadow);

    // Part 1: Beveled Sculpted Glass Card Body
    const cardShape = createRoundedRectShape(3.55, 2.22, 0.22);
    const cardGeo = new THREE.ExtrudeGeometry(cardShape, {
      depth: 0.085,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.032,
      bevelThickness: 0.032,
    });
    cardGeo.center();
    geometries.push(cardGeo);

    const cardEdgeMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e3a8a,
      metalness: 0.28,
      roughness: 0.12,
      transmission: isSoftwareGl ? 0 : 0.62,
      transparent: true,
      opacity: isSoftwareGl ? 0.76 : 0.96,
      ior: 1.52,
      thickness: 0.6,
      attenuationColor: new THREE.Color(0x0f172a),
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    materials.push(cardEdgeMat);

    const cardGroup = new THREE.Group();
    const cardBody = new THREE.Mesh(cardGeo, cardEdgeMat);
    cardBody.castShadow = !isSoftwareGl;
    cardBody.receiveShadow = !isSoftwareGl;
    cardGroup.add(cardBody);

    // Part 2: Crisp Procedural Card Face Plate (SRGB CanvasTexture)
    const faceTex = createCardFaceTexture(maxAniso);
    textures.push(faceTex);
    const faceGeo = new THREE.PlaneGeometry(3.42, 2.1);
    geometries.push(faceGeo);
    const faceMat = new THREE.MeshPhysicalMaterial({
      map: faceTex,
      roughness: 0.24,
      metalness: 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    materials.push(faceMat);
    const frontFace = new THREE.Mesh(faceGeo, faceMat);
    frontFace.position.z = 0.08;
    cardGroup.add(frontFace);

    // Back metallic brushed plate (contrasting roughness & metalness)
    const backMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.88,
      roughness: 0.28,
      clearcoat: 0.4,
    });
    materials.push(backMat);
    const backFace = new THREE.Mesh(faceGeo, backMat);
    backFace.rotation.y = Math.PI;
    backFace.position.z = -0.08;
    cardGroup.add(backFace);

    // Part 3: Brushed Champagne-Gold EMV Smart Chip
    const chipShape = createRoundedRectShape(0.46, 0.36, 0.05);
    const chipGeo = new THREE.ExtrudeGeometry(chipShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      bevelSegments: 2,
    });
    chipGeo.center();
    geometries.push(chipGeo);
    const chipMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6c178,
      metalness: 0.96,
      roughness: 0.22,
      clearcoat: 0.5,
    });
    materials.push(chipMat);
    const chipMesh = new THREE.Mesh(chipGeo, chipMat);
    chipMesh.position.set(-1.12, 0.08, 0.092);
    cardGroup.add(chipMesh);

    // Part 4: Anodized Emerald Edge Accent Trim Bar
    const barGeo = new THREE.BoxGeometry(0.95, 0.045, 0.02);
    geometries.push(barGeo);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.65,
      roughness: 0.16,
      emissive: 0x2563eb,
      emissiveIntensity: 0.58,
    });
    materials.push(barMat);
    const accentBar = new THREE.Mesh(barGeo, barMat);
    accentBar.position.set(1.06, -0.32, 0.086);
    cardGroup.add(accentBar);

    heroGroup.add(cardGroup);

    // Part 5 & 6: Counter-Rotating Gateway Routing Rings (PayU + Zoho Rails)
    const ringOuterGeo = new THREE.TorusGeometry(2.58, 0.022, 18, 96);
    geometries.push(ringOuterGeo);
    const ringOuterMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.94,
      roughness: 0.2,
    });
    materials.push(ringOuterMat);
    const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
    ringOuter.rotation.x = Math.PI * 0.38;
    ringOuter.rotation.y = Math.PI * 0.12;
    heroGroup.add(ringOuter);

    const ringInnerGeo = new THREE.TorusGeometry(2.22, 0.018, 16, 96);
    geometries.push(ringInnerGeo);
    const ringInnerMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.82,
      roughness: 0.18,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.28,
    });
    materials.push(ringInnerMat);
    const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
    ringInner.rotation.x = -Math.PI * 0.26;
    ringInner.rotation.z = Math.PI * 0.15;
    heroGroup.add(ringInner);

    // Part 7: Precision Cobalt Octahedron Beacon Nodes on Outer Rail
    const nodeGeo = new THREE.OctahedronGeometry(0.11, 0);
    geometries.push(nodeGeo);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: 0x60a5fa,
      metalness: 0.38,
      roughness: 0.1,
      emissive: 0x2563eb,
      emissiveIntensity: 0.35,
      clearcoat: 1.0,
    });
    materials.push(nodeMat);
    const nodeA = new THREE.Mesh(nodeGeo, nodeMat);
    nodeA.position.set(2.58, 0, 0);
    ringOuter.add(nodeA);

    const nodeB = new THREE.Mesh(nodeGeo, nodeMat);
    nodeB.position.set(-2.58, 0, 0);
    ringOuter.add(nodeB);

    const nodeC = new THREE.Mesh(nodeGeo, chipMat);
    nodeC.position.set(0, 2.22, 0);
    ringInner.add(nodeC);

    // Part 8: Instanced Ambient Architectural Settlement Prisms (32 instances)
    const count = 32;
    const prismGeo = new THREE.OctahedronGeometry(0.055, 0);
    geometries.push(prismGeo);
    const prismMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.32,
    });
    materials.push(prismMat);
    const prisms = new THREE.InstancedMesh(prismGeo, prismMat, count);
    const palette = [0x2563eb, 0x60a5fa, 0x475569, 0x1e293b];
    const orbitData: { radius: number; angle: number; yBase: number; speed: number; scale: number }[] = [];
    for (let i = 0; i < count; i++) {
      const radius = 3.0 + (i % 5) * 0.45;
      const angle = (i / count) * Math.PI * 2;
      const yBase = ((i % 7) - 3) * 0.42;
      const speed = 0.08 + (i % 4) * 0.025;
      const scale = 0.7 + ((i * 37) % 100) / 140;
      orbitData.push({ radius, angle, yBase, speed, scale });
      prisms.setColorAt(i, new THREE.Color(palette[i % palette.length]));
      _tmpPos.set(Math.cos(angle) * radius, yBase, Math.sin(angle) * radius);
      _tmpScale.setScalar(scale);
      _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
      prisms.setMatrixAt(i, _tmpMatrix);
    }
    prisms.instanceMatrix.needsUpdate = true;
    if (prisms.instanceColor) prisms.instanceColor.needsUpdate = true;
    prisms.computeBoundingSphere();
    prisms.frustumCulled = false;
    heroGroup.add(prisms);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Subtle pointer parallax (never fights camera sweep)
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      _targetRotY.v = nx * 0.34;
      _targetRotX.v = ny * 0.2;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!renderer || !container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 440);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const wide = w >= 960;
      heroGroup.position.x = wide ? 2.25 : 0.0;
      heroGroup.position.y = wide ? 0.25 : -0.15;
      contactShadow.position.x = heroGroup.position.x;
    };
    window.addEventListener('resize', handleResize);

    // Software WebGL fence-synced pacing helper
    function afterDraw(cb: () => void) {
      if (!renderer || disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    const clock = new THREE.Clock();
    let elapsed = 0;

    function tick() {
      if (disposed || !renderer) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      elapsed += delta;

      // Smooth opening camera glide
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 3.2, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 3.2, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 2.8, delta);
      camera.lookAt(0, 0.15, 0);

      // Gentle levitation & parallax tilt on the sculpted card assembly
      if (!prefersReducedMotion) {
        cardGroup.position.y = Math.sin(elapsed * 1.15) * 0.16;
        cardGroup.rotation.y = THREE.MathUtils.damp(
          cardGroup.rotation.y,
          -0.28 + Math.sin(elapsed * 0.45) * 0.18 + _targetRotY.v,
          4.5,
          delta
        );
        cardGroup.rotation.x = THREE.MathUtils.damp(
          cardGroup.rotation.x,
          0.08 + Math.cos(elapsed * 0.55) * 0.05 + _targetRotX.v,
          4.5,
          delta
        );
        ringOuter.rotation.z += delta * 0.18;
        ringInner.rotation.y -= delta * 0.24;

        for (let i = 0; i < count; i++) {
          const d = orbitData[i];
          const a = d.angle + elapsed * d.speed;
          _tmpPos.set(
            Math.cos(a) * d.radius,
            d.yBase + Math.sin(elapsed * 0.8 + i) * 0.12,
            Math.sin(a) * d.radius
          );
          _tmpEuler.set(elapsed * 0.5 + i, elapsed * 0.4, 0);
          _tmpQuat.setFromEuler(_tmpEuler);
          _tmpScale.setScalar(d.scale);
          _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
          prisms.setMatrixAt(i, _tmpMatrix);
        }
        prisms.instanceMatrix.needsUpdate = true;
      }

      renderer.render(scene, camera);
      if (prefersReducedMotion) return;
      scheduleNext();
    }

    function scheduleNext() {
      if (disposed) return;
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      canvasEl.removeEventListener('webglcontextlost', handleContextLost);
      canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTex.dispose();
      renderer?.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, []);

  return (
    <section className="relative rounded-3xl overflow-hidden border border-slate-800/90 bg-[#070B14] min-h-[500px] lg:min-h-[560px] flex items-center shadow-[0_24px_60px_-28px_rgba(2,6,23,0.65)]">
      {/* Dedicated isolated WebGL canvas container (no React children, no backdrop-filter over canvas) */}
      {!webglFallback ? (
        <div
          ref={mountRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full z-0"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 bg-gradient-to-br from-[#070B14] via-[#0B1326] to-[#102145]"
        />
      )}

      {/* Subtle left-side readability scrim (solid gradient, zero backdrop-blur over WebGL) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 z-[1] pointer-events-none bg-gradient-to-r from-[#070B14]/95 via-[#070B14]/78 to-transparent lg:w-[66%]"
      />

      {/* Semantic Foreground Overlay */}
      <div className="relative z-10 w-full px-7 py-12 md:px-12 lg:px-14 lg:py-16">
        <div className="max-w-xl space-y-6">
          <div className="text-xs font-medium text-blue-400 tracking-wide">
            Allientic Checkout · By {COMPANY_LEGAL_NAME}
          </div>

          <h1 className="font-display text-[clamp(2.25rem,4.4vw,3.6rem)] font-semibold tracking-[-0.03em] text-white leading-[1.04]">
            Build branded payment pages in minutes
          </h1>

          <p className="text-[15px] md:text-base text-slate-300 leading-relaxed max-w-lg">
            Collect one-time and recurring payments through links, QR codes, or embedded pages using your own PayU India and Zoho Payments API keys — with white-label custom domains and simple INR &amp; USD pricing.
          </p>

          {/* Compact INR / USD Currency Segmented Switch */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div
              role="group"
              aria-label="Pricing currency"
              className="inline-flex items-center p-1 rounded-xl bg-slate-900/90 border border-slate-700/80 shadow-sm"
            >
              {(['INR', 'USD'] as const).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => onChangeCurrency(curr)}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    displayCurrency === curr
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {curr === 'INR' ? 'INR (₹)' : 'USD ($)'}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400">
              One-Time · Recurring · Custom Domain
            </span>
          </div>

          {/* One Primary CTA + One Secondary Action */}
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={onOpenConnectPortal}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors shadow-[0_12px_28px_-10px_rgba(59,130,246,0.65)] whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-4 h-4" />
              <span>Get Started</span>
            </button>
            <button
              type="button"
              onClick={onScrollToPricing}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <span>View Pricing</span>
              <ArrowRight className="w-4 h-4 text-blue-400" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
