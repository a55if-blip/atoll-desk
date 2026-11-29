import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sun, Sunset, Moon, RotateCcw, ChevronDown, ChevronUp, Camera } from 'lucide-react';

type LightingPreset = 'midday' | 'golden' | 'twilight';
type CameraPreset = 'aerial' | 'deck' | 'seaplane' | 'sandbank';

interface MaldivesVilla3DProps {
  propertyName?: string;
  atollName?: string;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  aerial: { label: 'Atoll Overview', pos: [16, 10.5, 17], target: [0, 1.4, 0] },
  deck: { label: 'Villa Pool Deck', pos: [6.8, 3.6, 8.2], target: [0.2, 1.8, 0.2] },
  seaplane: { label: 'Seaplane Mooring', pos: [-11.5, 4.4, 11.5], target: [-5.4, 1.1, 4.5] },
  sandbank: { label: 'Palm Sandbank', pos: [14.5, 4.2, -9.5], target: [6.5, 1.6, -4.5] },
};

const LIGHTING_PRESETS: Record<
  LightingPreset,
  {
    label: string;
    sky: number;
    fog: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    exposure: number;
    lanternIntensity: number;
    waterColor: number;
  }
> = {
  midday: {
    label: 'Midday Lagoon',
    sky: 0xcbe8f6,
    fog: 0xd9eff9,
    sunColor: 0xfff8ea,
    sunIntensity: 2.4,
    sunPos: [14, 20, 10],
    hemiSky: 0xbfe7ff,
    hemiGround: 0x177c8a,
    hemiIntensity: 1.0,
    exposure: 1.05,
    lanternIntensity: 0.15,
    waterColor: 0x1697a6,
  },
  golden: {
    label: 'Golden Hour',
    sky: 0xf4c79c,
    fog: 0xf1cca8,
    sunColor: 0xffb36b,
    sunIntensity: 2.3,
    sunPos: [-18, 7.5, -10],
    hemiSky: 0xffd2a6,
    hemiGround: 0x1e5c6b,
    hemiIntensity: 0.78,
    exposure: 1.0,
    lanternIntensity: 1.4,
    waterColor: 0x187788,
  },
  twilight: {
    label: 'Twilight Lantern',
    sky: 0x13263d,
    fog: 0x162b45,
    sunColor: 0x8fb5e6,
    sunIntensity: 0.65,
    sunPos: [-12, 14, 14],
    hemiSky: 0x35537a,
    hemiGround: 0x0b1f2e,
    hemiIntensity: 0.55,
    exposure: 0.96,
    lanternIntensity: 3.4,
    waterColor: 0x0e475c,
  },
};

export function MaldivesVilla3D({
  propertyName = 'Maldives Overwater Pool Villa',
  atollName = 'North Malé Atoll Architectural Preview',
}: MaldivesVilla3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [lighting, setLighting] = useState<LightingPreset>('midday');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('aerial');
  const [dockOpen, setDockOpen] = useState(true);
  const [contextLost, setContextLost] = useState(false);

  const controlsApiRef = useRef<{
    applyLighting: (preset: LightingPreset) => void;
    flyTo: (preset: CameraPreset) => void;
    reset: () => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 560;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setContextLost(true);
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Software Rasterizer/i.test(gpuStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHTING_PRESETS.midday.exposure;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(LIGHTING_PRESETS.midday.sky);
    scene.fog = new THREE.FogExp2(LIGHTING_PRESETS.midday.fog, 0.0115);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 220);
    camera.position.set(...CAMERA_PRESETS.aerial.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minDistance = 5.5;
    controls.maxDistance = 42;
    controls.target.set(...CAMERA_PRESETS.aerial.target);

    // Lighting rig
    const hemiLight = new THREE.HemisphereLight(
      LIGHTING_PRESETS.midday.hemiSky,
      LIGHTING_PRESETS.midday.hemiGround,
      LIGHTING_PRESETS.midday.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      LIGHTING_PRESETS.midday.sunColor,
      LIGHTING_PRESETS.midday.sunIntensity
    );
    sunLight.position.set(...LIGHTING_PRESETS.midday.sunPos);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.left = -22;
      sunLight.shadow.camera.right = 22;
      sunLight.shadow.camera.top = 22;
      sunLight.shadow.camera.bottom = -22;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    const lanternLights: THREE.PointLight[] = [];
    const addLantern = (x: number, y: number, z: number) => {
      const l = new THREE.PointLight(0xffb86b, LIGHTING_PRESETS.midday.lanternIntensity, 10, 1.8);
      l.position.set(x, y, z);
      scene.add(l);
      lanternLights.push(l);
    };

    // Shared PBR materials
    const teakMat = new THREE.MeshStandardMaterial({ color: 0x8f623d, roughness: 0.78, metalness: 0.04 });
    const darkTimberMat = new THREE.MeshStandardMaterial({ color: 0x563923, roughness: 0.85, metalness: 0.05 });
    const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.65, metalness: 0.02 });
    const thatchMat = new THREE.MeshStandardMaterial({ color: 0x9b8259, roughness: 0.94, metalness: 0.0 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe7f0,
      roughness: 0.08,
      metalness: 0.1,
      transmission: 0.55,
      transparent: true,
      opacity: 0.78,
    });
    const poolWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x22c8d8,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.88,
    });
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.9 });
    const tealAccentMat = new THREE.MeshStandardMaterial({ color: 0x0f6a75, roughness: 0.45, metalness: 0.15 });
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xefe2c2, roughness: 0.92, metalness: 0.0 });
    const coralFloorMat = new THREE.MeshStandardMaterial({ color: 0x197f8f, roughness: 0.95 });

    // Lagoon seabed & animated turquoise ocean surface
    const seabed = new THREE.Mesh(new THREE.CircleGeometry(90, 48), coralFloorMat);
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.y = -1.6;
    scene.add(seabed);

    const waterGeo = new THREE.PlaneGeometry(140, 140, 44, 44);
    waterGeo.rotateX(-Math.PI / 2);
    const baseWaterY = new Float32Array(waterGeo.attributes.position.count);
    for (let i = 0; i < waterGeo.attributes.position.count; i++) {
      baseWaterY[i] = waterGeo.attributes.position.getY(i);
    }
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: LIGHTING_PRESETS.midday.waterColor,
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 0.85,
      clearcoatRoughness: 0.15,
      transparent: true,
      opacity: 0.82,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.receiveShadow = !isSoftwareGl;
    scene.add(waterMesh);

    // 1. Overwater Pool Villa Group (composite architecture)
    const villaGroup = new THREE.Group();

    // Timber pilings anchored into lagoon
    const pilingGeo = new THREE.CylinderGeometry(0.14, 0.16, 2.8, 10);
    const pilingCoords: [number, number][] = [
      [-4.2, -3.2], [0, -3.2], [4.2, -3.2],
      [-4.2, 0], [4.2, 0],
      [-4.2, 3.6], [0, 3.6], [4.2, 3.6],
    ];
    for (const [px, pz] of pilingCoords) {
      const piling = new THREE.Mesh(pilingGeo, darkTimberMat);
      piling.position.set(px, -0.35, pz);
      villaGroup.add(piling);
    }

    // Main sun deck platform
    const deck = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.34, 8.2), teakMat);
    deck.position.set(0, 1.05, 0.3);
    deck.castShadow = !isSoftwareGl;
    deck.receiveShadow = !isSoftwareGl;
    villaGroup.add(deck);

    // Infinity plunge pool inset on front deck
    const poolRim = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.42, 2.5), plasterMat);
    poolRim.position.set(-1.5, 1.12, 2.7);
    villaGroup.add(poolRim);

    const poolSurface = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 2.15), poolWaterMat);
    poolSurface.position.set(-1.5, 1.32, 2.7);
    villaGroup.add(poolSurface);

    // Overwater hammock net frame
    const netFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 1.6), darkTimberMat);
    netFrame.position.set(2.5, 1.15, 2.9);
    villaGroup.add(netFrame);
    const netMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 1.35),
      new THREE.MeshStandardMaterial({ color: 0xe9e4d8, wireframe: true })
    );
    netMesh.rotation.x = -Math.PI / 2;
    netMesh.position.set(2.5, 1.2, 2.9);
    villaGroup.add(netMesh);

    // Lagoon ladder steps descending into ocean
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.25), teakMat);
      step.position.set(3.9, 0.9 - i * 0.32, 4.4 + i * 0.14);
      villaGroup.add(step);
    }

    // Main Pavilion Structure (Plaster walls + Panoramic sliding glass)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.8, 0.28), plasterMat);
    backWall.position.set(0, 2.6, -2.55);
    backWall.castShadow = !isSoftwareGl;
    villaGroup.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.8, 3.6), plasterMat);
    leftWall.position.set(-3.46, 2.6, -0.85);
    villaGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.8, 3.6), plasterMat);
    rightWall.position.set(3.46, 2.6, -0.85);
    villaGroup.add(rightWall);

    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(6.6, 2.55, 0.1), glassMat);
    frontGlass.position.set(0, 2.5, 0.85);
    villaGroup.add(frontGlass);

    // Interior king bed & warm interior glow
    const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.45, 2.2), darkTimberMat);
    bedBase.position.set(0, 1.45, -1.1);
    villaGroup.add(bedBase);
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.3, 2.05), fabricMat);
    mattress.position.set(0, 1.78, -1.1);
    villaGroup.add(mattress);
    const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.08, 0.72), tealAccentMat);
    throwBlanket.position.set(0, 1.94, -0.45);
    villaGroup.add(throwBlanket);

    // Traditional Maldivian Steep Pitched Thatch Roof (composite eaves + ridge)
    const roofLower = new THREE.Mesh(new THREE.ConeGeometry(6.1, 2.5, 4), thatchMat);
    roofLower.rotation.y = Math.PI / 4;
    roofLower.scale.set(1.06, 1, 0.74);
    roofLower.position.set(0, 5.1, -0.8);
    roofLower.castShadow = !isSoftwareGl;
    villaGroup.add(roofLower);

    const roofRidge = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 0.34), darkTimberMat);
    roofRidge.position.set(0, 6.28, -0.8);
    villaGroup.add(roofRidge);

    // Sun loungers + side umbrella on deck
    for (const lx of [1.8, 3.1]) {
      const lounger = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 2.0), teakMat);
      lounger.position.set(lx, 1.34, 1.35);
      villaGroup.add(lounger);
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.1, 1.85), fabricMat);
      cushion.position.set(lx, 1.48, 1.35);
      villaGroup.add(cushion);
    }

    // Warm architectural lanterns
    const lanternPositions: [number, number, number][] = [
      [-3.7, 1.65, 1.2],
      [3.7, 1.65, 1.2],
      [0, 3.2, -0.6],
    ];
    for (const [lx, ly, lz] of lanternPositions) {
      const bulb = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8),
        new THREE.MeshStandardMaterial({
          color: 0xffdfaa,
          emissive: 0xffa74d,
          emissiveIntensity: 0.9,
        })
      );
      bulb.position.set(lx, ly, lz);
      villaGroup.add(bulb);
      addLantern(lx, ly, lz);
    }
    scene.add(villaGroup);

    // 2. Timber Arrival Jetty Walkway Group
    const jettyGroup = new THREE.Group();
    const walkway = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 13.5), teakMat);
    walkway.position.set(0, 0.96, -10.4);
    walkway.receiveShadow = !isSoftwareGl;
    jettyGroup.add(walkway);

    for (let z = -4.5; z >= -16.5; z -= 2.4) {
      for (const side of [-0.72, 0.72]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.4, 8), darkTimberMat);
        post.position.set(side, 0.15, z);
        jettyGroup.add(post);
      }
    }
    scene.add(jettyGroup);

    // 3. Coral Sandbank Island & Leaning Coconut Palms Group
    const sandbankGroup = new THREE.Group();
    sandbankGroup.position.set(7.6, 0, -5.2);

    const sandMound = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.2, 0.9, 24), sandMat);
    sandMound.position.y = 0.08;
    sandMound.receiveShadow = !isSoftwareGl;
    sandbankGroup.add(sandMound);

    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7d4d, roughness: 0.72 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7b5b3e, roughness: 0.9 });

    const createPalm = (px: number, pz: number, leanX: number, scale: number) => {
      const palm = new THREE.Group();
      palm.position.set(px, 0.45, pz);
      for (let seg = 0; seg < 6; seg++) {
        const rBot = (0.19 - seg * 0.018) * scale;
        const rTop = (0.17 - seg * 0.018) * scale;
        const trunkSeg = new THREE.Mesh(
          new THREE.CylinderGeometry(rTop, rBot, 0.75 * scale, 8),
          trunkMat
        );
        trunkSeg.position.set(seg * leanX * 0.18, seg * 0.68 * scale, 0);
        trunkSeg.rotation.z = -leanX * 0.12 * seg;
        palm.add(trunkSeg);
      }
      const crownX = 5 * leanX * 0.18;
      const crownY = 5.4 * 0.68 * scale;
      for (let f = 0; f < 7; f++) {
        const angle = (f / 7) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.BoxGeometry(0.32 * scale, 0.05, 2.1 * scale), leafMat);
        frond.position.set(
          crownX + Math.sin(angle) * 0.9 * scale,
          crownY - 0.12 * scale,
          Math.cos(angle) * 0.9 * scale
        );
        frond.rotation.y = angle;
        frond.rotation.x = 0.38;
        palm.add(frond);
      }
      return palm;
    };

    sandbankGroup.add(createPalm(-0.9, -0.5, 0.65, 1.15));
    sandbankGroup.add(createPalm(1.1, 0.8, -0.45, 0.92));
    sandbankGroup.add(createPalm(0.3, -1.3, 0.35, 0.8));
    scene.add(sandbankGroup);

    // 4. Moored Maldives Twin-Otter Seaplane Group
    const seaplaneGroup = new THREE.Group();
    seaplaneGroup.position.set(-6.8, 0.25, 5.2);
    seaplaneGroup.rotation.y = 0.65;

    const whitePlaneMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.25 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.35, metalness: 0.2 });

    // Twin pontoons
    for (const px of [-0.75, 0.75]) {
      const pontoon = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 2.8, 6, 12), whitePlaneMat);
      pontoon.rotation.x = Math.PI / 2;
      pontoon.position.set(px, 0.05, 0);
      seaplaneGroup.add(pontoon);
    }
    // Fuselage
    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 2.8, 8, 16), whitePlaneMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.set(0, 0.85, 0.1);
    seaplaneGroup.add(fuselage);

    // High wing + teal stripe
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 0.95), whitePlaneMat);
    wing.position.set(0, 1.32, 0.15);
    seaplaneGroup.add(wing);

    const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(5.22, 0.13, 0.22), stripeMat);
    wingStripe.position.set(0, 1.33, 0.35);
    seaplaneGroup.add(wingStripe);

    // Tail fin & horizontal stabilizer
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.72), stripeMat);
    tailFin.position.set(0, 1.45, -1.45);
    seaplaneGroup.add(tailFin);

    const tailWing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.42), whitePlaneMat);
    tailWing.position.set(0, 1.15, -1.5);
    seaplaneGroup.add(tailWing);

    // Engine nacelles
    for (const ex of [-1.25, 1.25]) {
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.75, 10), stripeMat);
      engine.rotation.x = Math.PI / 2;
      engine.position.set(ex, 1.22, 0.55);
      seaplaneGroup.add(engine);
    }
    scene.add(seaplaneGroup);

    // Camera transition state
    let targetCamPos: THREE.Vector3 | null = null;
    let targetLookAt: THREE.Vector3 | null = null;

    controlsApiRef.current = {
      applyLighting: (preset: LightingPreset) => {
        const cfg = LIGHTING_PRESETS[preset];
        scene.background = new THREE.Color(cfg.sky);
        scene.fog = new THREE.FogExp2(cfg.fog, 0.0115);
        sunLight.color.setHex(cfg.sunColor);
        sunLight.intensity = cfg.sunIntensity;
        sunLight.position.set(...cfg.sunPos);
        hemiLight.color.setHex(cfg.hemiSky);
        hemiLight.groundColor.setHex(cfg.hemiGround);
        hemiLight.intensity = cfg.hemiIntensity;
        renderer.toneMappingExposure = cfg.exposure;
        waterMat.color.setHex(cfg.waterColor);
        lanternLights.forEach((l) => {
          l.intensity = cfg.lanternIntensity;
        });
      },
      flyTo: (preset: CameraPreset) => {
        const c = CAMERA_PRESETS[preset];
        targetCamPos = new THREE.Vector3(...c.pos);
        targetLookAt = new THREE.Vector3(...c.target);
      },
      reset: () => {
        const c = CAMERA_PRESETS.aerial;
        targetCamPos = new THREE.Vector3(...c.pos);
        targetLookAt = new THREE.Vector3(...c.target);
      },
    };

    const handleUserInteract = () => {
      targetCamPos = null;
      targetLookAt = null;
    };
    controls.addEventListener('start', handleUserInteract);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation loop with software WebGL pacing
    let rafId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const animate = () => {
      if (disposed) return;
      const elapsed = clock.getElapsedTime();

      // Gentle lagoon wave undulation
      const posAttr = waterGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        const wave =
          Math.sin(vx * 0.28 + elapsed * 1.1) * 0.065 +
          Math.cos(vz * 0.24 + elapsed * 0.85) * 0.055;
        posAttr.setY(i, baseWaterY[i] + wave);
      }
      posAttr.needsUpdate = true;

      // Subtle seaplane float bobbing
      seaplaneGroup.position.y = 0.24 + Math.sin(elapsed * 1.35) * 0.055;
      seaplaneGroup.rotation.z = Math.sin(elapsed * 0.9) * 0.025;

      // Smooth camera flight preset lerp
      if (targetCamPos && targetLookAt) {
        camera.position.lerp(targetCamPos, 0.08);
        controls.target.lerp(targetLookAt, 0.08);
        if (
          camera.position.distanceTo(targetCamPos) < 0.06 &&
          controls.target.distanceTo(targetLookAt) < 0.06
        ) {
          targetCamPos = null;
          targetLookAt = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(animate);
        }, 45);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', handleUserInteract);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
      controlsApiRef.current = null;
    };
  }, []);

  const handleSelectLighting = (preset: LightingPreset) => {
    setLighting(preset);
    controlsApiRef.current?.applyLighting(preset);
  };

  const handleSelectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    controlsApiRef.current?.flyTo(preset);
  };

  const handleResetView = () => {
    setCameraPreset('aerial');
    controlsApiRef.current?.reset();
  };

  return (
    <div className="bg-slate-950 border border-slate-200 rounded-xl overflow-hidden relative h-[580px] flex flex-col">
      {/* Top Left Minimal Title Overlay (solid opaque backing, zero backdrop-filter) */}
      <div className="absolute top-4 left-4 z-10 bg-slate-950/92 border border-slate-800 rounded-lg px-4 py-2.5 pointer-events-none">
        <p className="text-xs font-medium text-teal-300">{atollName}</p>
        <h3 className="text-sm font-semibold text-white mt-0.5">{propertyName}</h3>
        <p className="text-[11px] text-slate-400 mt-0.5">
          Drag to orbit · Scroll to zoom · Right-drag to pan
        </p>
      </div>

      {/* 3D Canvas Viewport */}
      {contextLost ? (
        <div className="flex-1 flex flex-col items-center justify-center bg-slate-900 text-slate-200 p-8 text-center space-y-2">
          <p className="text-sm font-semibold">3D WebGL context unavailable</p>
          <p className="text-xs text-slate-400 max-w-md">
            Your browser suspended WebGL rendering. Reload the tab or switch to the Maldives Atoll Map tab to continue.
          </p>
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-full flex-1" />
      )}

      {/* Collapsible Bottom Control Dock (solid opaque surface, zero backdrop-filter) */}
      <div className="absolute bottom-4 left-4 right-4 z-10 flex justify-center pointer-events-none">
        <div className="pointer-events-auto bg-slate-950/95 border border-slate-800 rounded-xl px-4 py-2.5 text-white max-w-4xl w-full">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <Camera className="w-3.5 h-3.5 text-teal-400" />
              <span>3D Villa Inspection Controls</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetView}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => setDockOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors"
                aria-label={dockOpen ? 'Collapse 3D controls' : 'Expand 3D controls'}
              >
                {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                <span>{dockOpen ? 'Hide' : 'Controls'}</span>
              </button>
            </div>
          </div>

          {dockOpen && (
            <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
              {/* Camera Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Camera:</span>
                {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectCamera(key)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      cameraPreset === key
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    {CAMERA_PRESETS[key].label}
                  </button>
                ))}
              </div>

              {/* Lighting Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Time of Day:</span>
                {(
                  [
                    ['midday', 'Midday', Sun],
                    ['golden', 'Golden Hour', Sunset],
                    ['twilight', 'Twilight', Moon],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectLighting(key)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      lighting === key
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
