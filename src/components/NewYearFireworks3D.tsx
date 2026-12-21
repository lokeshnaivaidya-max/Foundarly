import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import {
  CORE_FIREWORK_PATTERNS,
  FIREWORK_PALETTES,
  FireworkPattern,
  LIGHT_MODE_FIREWORK_PALETTES,
  SalvoShellPlan,
  computeTrailTail,
  createFinaleSalvoPlan,
  createOpeningSalvoPlan,
  generateBurstVectors,
} from '@/utils/fireworksEngine';

export interface NewYearFireworks3DHandle {
  launchAtScreenPoint: (clientX: number, clientY: number, options?: { instant?: boolean; scale?: number }) => void;
  burstAtScreenPoint: (clientX: number, clientY: number, scale?: number) => void;
  triggerFinaleSalvo: () => void;
}

export interface NewYearFireworks3DProps {
  /** 'celebration' runs full cinematic opening + finale; 'ambient' runs atmospheric site-wide interactive sky */
  mode?: 'celebration' | 'ambient';
  /** Adapts blending & pigment palette when ambient sky sits over frosted white surfaces */
  themeMode?: 'dark' | 'light';
  /** Reduces automatic salvo density while greeting text is displayed in Phase 2 */
  softenCadence?: boolean;
  /** Shot progression controls the real 3D camera, without restarting WebGL. */
  cinematicPhase?: 'fireworks' | 'new-year-greeting' | 'main-website';
  onBurst?: (totalBursts: number) => void;
  onLaunch?: (totalLaunches: number) => void;
  onWebGLError?: () => void;
  onReady?: () => void;
  className?: string;
}

interface RocketSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  elapsed: number;
  duration: number;
  trailTimer: number;
  pattern: FireworkPattern;
  paletteIndex: number;
  scale: number;
}

interface ScheduledLaunch {
  triggerAt: number;
  plan: SalvoShellPlan;
}

// Reusable module-scope math objects (zero GC in animation loop)
const _scratchColor = new THREE.Color();
const _scratchColor2 = new THREE.Color();
const _flashColor = new THREE.Color();

const FIREWORK_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aStrobe;
  attribute float aKind;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    vColor = color;
    float twinkle = 1.0;
    if (aStrobe > 0.5) {
      twinkle = 0.83 + 0.17 * sin(uTime * 7.0 + position.x * 6.7 + position.y * 5.3 + position.z * 3.1);
    }
    vAlpha = clamp(aAlpha * twinkle, 0.0, 1.0);
    vKind = aKind;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPosition.z, 1.0);
    float maxPt = aKind > 1.5 ? 115.0 * uViewportScale : 17.0 * uViewportScale;
    float sizeFactor = aKind > 1.5 ? 250.0 : 185.0;
    gl_PointSize = min(aSize * uPixelRatio * uViewportScale * (sizeFactor / dist), maxPt * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FIREWORK_FRAGMENT_SHADER = /* glsl */ `
  uniform float uLightMode;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    // Kind 2 = ultra-soft atmospheric sky flash (never a hard blob)
    if (vKind > 1.5) {
      float sheen = pow(max(0.0, 1.0 - d), 3.6);
      float flashAlpha = sheen * vAlpha * (uLightMode > 0.5 ? 0.08 : 0.14);
      vec3 flashCol = uLightMode > 0.5 ? vColor : vColor * sheen * 0.85;
      gl_FragColor = vec4(flashCol, flashAlpha);
      return;
    }

    // Kind 0 = razor-sharp incandescent aerial spark, Kind 1 = delicate ember/trail
    float core = exp(-d * d * (vKind > 0.5 ? 18.0 : 22.0));
    float halo = exp(-d * d * (vKind > 0.5 ? 4.8 : 4.2)) * (vKind > 0.5 ? 0.24 : 0.34);
    float intensity = core + halo;

    if (uLightMode > 0.5) {
      // Un-darkened pigment alpha for NormalBlending over frosted white (no black halo smudges)
      float pigmentAlpha = clamp(intensity * vAlpha * (vKind > 0.5 ? 0.42 : 0.68), 0.0, 0.82);
      gl_FragColor = vec4(vColor, pigmentAlpha);
      return;
    }

    vec3 richColor = mix(vColor, vec3(0.91, 0.97, 1.0), core * (vKind > 0.5 ? 0.14 : 0.26));
    float alpha = clamp(intensity * vAlpha * (vKind > 0.5 ? 0.72 : 0.9), 0.0, 0.96);
    gl_FragColor = vec4(richColor * (core * 1.12 + halo * 0.82), alpha);
  }
`;

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    float shimmer = 0.45 + 0.55 * sin(uTime * 1.25 + aPhase);
    vAlpha = shimmer;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (280.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;
    float glow = pow(1.0 - d, 2.2);
    gl_FragColor = vec4(vColor, glow * vAlpha * 0.9);
  }
`;

// Celebration-only dynamic midnight sky & atmospheric cloud illumination shader
const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec2 uFlashPos[6];
  uniform vec3 uFlashColor[6];
  uniform float uFlashStrength[6];
  varying vec2 vUv;
  void main() {
    vec2 uv = vUv;
    vec3 sky = mix(vec3(.044,.091,.145), vec3(.006,.016,.037), smoothstep(.04,1.0,uv.y));
    float frost = exp(-dot((uv-vec2(.19,.38))*vec2(2.3,2.8),(uv-vec2(.19,.38))*vec2(2.3,2.8)));
    float blue = exp(-dot((uv-vec2(.83,.61))*vec2(2.5,3.0),(uv-vec2(.83,.61))*vec2(2.5,3.0)));
    sky += vec3(.015,.034,.055)*frost + vec3(.014,.027,.043)*blue;
    for(int i=0;i<6;i++){
      vec2 d = (uv-uFlashPos[i])*vec2(1.6,1.0);
      float bloom = exp(-dot(d,d)*22.0) * uFlashStrength[i];
      sky += uFlashColor[i] * bloom * .16;
    }
    float horizonY = (uv.y-.095)*22.0;
    float horizon = exp(-horizonY*horizonY);
    sky += vec3(.024,.052,.083)*horizon*.45;
    gl_FragColor=vec4(sky,1.0);
  }
`;

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const NewYearFireworks3D = forwardRef<NewYearFireworks3DHandle, NewYearFireworks3DProps>(
  function NewYearFireworks3D(
    { mode = 'celebration', themeMode = 'dark', softenCadence = false, cinematicPhase = 'fireworks', onBurst, onLaunch, onWebGLError, onReady, className = '' },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement>(null);
    const callbacksRef = useRef({ onBurst, onLaunch, onWebGLError, onReady });
    callbacksRef.current = { onBurst, onLaunch, onWebGLError, onReady };
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const softenRef = useRef(softenCadence);
    softenRef.current = softenCadence;
    const shotRef = useRef(cinematicPhase);
    shotRef.current = cinematicPhase;
    const isLightAmbient = mode === 'ambient' && themeMode === 'light';

    const apiRef = useRef<NewYearFireworks3DHandle | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        launchAtScreenPoint: (clientX, clientY, options) => {
          apiRef.current?.launchAtScreenPoint(clientX, clientY, options);
        },
        burstAtScreenPoint: (clientX, clientY, scale) => {
          apiRef.current?.burstAtScreenPoint(clientX, clientY, scale);
        },
        triggerFinaleSalvo: () => {
          apiRef.current?.triggerFinaleSalvo();
        },
      }),
      []
    );

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isCelebration = modeRef.current === 'celebration';
      const isSoftwareGl = detectSoftwareWebGL();
      // Software-rendered WebGL can freeze the greeting; use the immediate CSS fallback instead.
      if (isSoftwareGl) {
        callbacksRef.current.onWebGLError?.();
        return;
      }
      const compact = window.innerWidth < 768;
      const MAX_PARTICLES = isCelebration ? (compact ? 2400 : 4800) : (compact ? 1000 : 2000);
      const MAX_STREAKS = isCelebration ? (compact ? 650 : 1350) : (compact ? 250 : 450);
      const MAX_ROCKETS = isCelebration ? 20 : 8;
      const STAR_COUNT = isCelebration ? (compact ? 150 : 260) : 48;
      const PLANE_Z = -2;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          alpha: true,
          powerPreference: 'high-performance',
        });
      } catch {
        callbacksRef.current.onWebGLError?.();
        return;
      }

      const pixelRatio = Math.min(window.devicePixelRatio || 1, isCelebration && !compact ? 1.35 : 1);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(pixelRatio);

      const width = Math.max(container.clientWidth || window.innerWidth, 1);
      const height = Math.max(container.clientHeight || window.innerHeight, 1);
      const computeViewportScale = (w: number) => Math.min(1.05, Math.max(0.62, w / 1120));
      renderer.setSize(width, height);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.pointerEvents = 'none';
      renderer.domElement.setAttribute(
        'data-testid',
        isCelebration ? 'newyear-fireworks-canvas' : 'newyear-ambient-fireworks-canvas'
      );
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x030612, 0.008);

      const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 180);
      camera.position.set(0, 1.5, 25);
      camera.lookAt(0, 1.5, 0);

      const handleContextLost = (event: Event) => {
        event.preventDefault();
        callbacksRef.current.onWebGLError?.();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      // 0. Celebration-only dynamic midnight sky dome & reflective water horizon plane
      const MAX_FLASH_SLOTS = 6;
      const flashPositions = Array.from({ length: MAX_FLASH_SLOTS }, () => new THREE.Vector2(0.5, 0.5));
      const flashColors = Array.from({ length: MAX_FLASH_SLOTS }, () => new THREE.Vector3(.78, .91, 1));
      const flashStrengths = new Float32Array(MAX_FLASH_SLOTS);
      let flashCursor = 0;

      let skyGeo: THREE.PlaneGeometry | null = null;
      let skyMat: THREE.ShaderMaterial | null = null;
      let skyMesh: THREE.Mesh | null = null;

      const updateSkyPlaneSize = () => {
        if (!skyMesh) return;
        const skyZ = -58;
        const dist = camera.position.z - skyZ;
        const planeH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist * 2.15;
        const planeW = planeH * camera.aspect * 1.06;
        skyMesh.scale.set(planeW, planeH, 1);
        skyMesh.position.set(0, camera.position.y, skyZ);
      };

      if (isCelebration) {
        skyGeo = new THREE.PlaneGeometry(1, 1);
        skyMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uFlashPos: { value: flashPositions },
            uFlashColor: { value: flashColors },
            uFlashStrength: { value: flashStrengths },
          },
          vertexShader: SKY_VERTEX_SHADER,
          fragmentShader: SKY_FRAGMENT_SHADER,
          depthWrite: false,
          depthTest: false,
        });
        skyMesh = new THREE.Mesh(skyGeo, skyMat);
        skyMesh.renderOrder = -10;
        skyMesh.frustumCulled = false;
        updateSkyPlaneSize();
        scene.add(skyMesh);
      }

      const recordSkyFlash = (wx: number, wy: number, wz: number, r: number, g: number, b: number, strength: number) => {
        if (!isCelebration) return;
        const dist = Math.max(camera.position.z - wz, 8);
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
        const halfW = halfH * camera.aspect;
        const uvX = Math.max(0.02, Math.min(0.98, 0.5 + (wx / (halfW * 2))));
        const uvY = Math.max(0.2, Math.min(0.96, 0.5 + ((wy - camera.position.y) / (halfH * 2))));
        const slot = flashCursor;
        flashCursor = (flashCursor + 1) % MAX_FLASH_SLOTS;
        flashPositions[slot].set(uvX, uvY);
        flashColors[slot].set(r, g, b);
        flashStrengths[slot] = Math.min(1.0, strength);
      };

      // 1. Starfield & champagne-silver atmospheric dust
      const starPositions = new Float32Array(STAR_COUNT * 3);
      const starColors = new Float32Array(STAR_COUNT * 3);
      const starSizes = new Float32Array(STAR_COUNT);
      const starPhases = new Float32Array(STAR_COUNT);

      for (let i = 0; i < STAR_COUNT; i++) {
        starPositions[i * 3] = (Math.random() - 0.5) * 96;
        starPositions[i * 3 + 1] = (Math.random() - 0.35) * 58;
        starPositions[i * 3 + 2] = -12 - Math.random() * 48;

        const isIceDust = i % 3 === 0;
        _scratchColor.setHex(isIceDust ? 0xc0def7 : 0xe2e8f0);
        starColors[i * 3] = _scratchColor.r;
        starColors[i * 3 + 1] = _scratchColor.g;
        starColors[i * 3 + 2] = _scratchColor.b;

        starSizes[i] = isIceDust ? 1.5 + Math.random() * 2.0 : 0.85 + Math.random() * 1.45;
        starPhases[i] = Math.random() * Math.PI * 2;
      }

      const starGeometry = new THREE.BufferGeometry();
      starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
      starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
      starGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
      starGeometry.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));

      const starMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: pixelRatio },
        },
        vertexShader: STAR_VERTEX_SHADER,
        fragmentShader: STAR_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
      });

      const starField = new THREE.Points(starGeometry, starMaterial);
      starField.visible = !isLightAmbient;
      scene.add(starField);

      // 2. Pre-allocated particle pool for bright luminous spark heads, embers & detonation flashes
      const pPos = new Float32Array(MAX_PARTICLES * 3);
      const pVel = new Float32Array(MAX_PARTICLES * 3);
      const pColor = new Float32Array(MAX_PARTICLES * 3);
      const pSize = new Float32Array(MAX_PARTICLES);
      const pAlpha = new Float32Array(MAX_PARTICLES);
      const pLife = new Float32Array(MAX_PARTICLES);
      const pMaxLife = new Float32Array(MAX_PARTICLES);
      const pDrag = new Float32Array(MAX_PARTICLES);
      const pGravity = new Float32Array(MAX_PARTICLES);
      const pStrobe = new Float32Array(MAX_PARTICLES);
      const pKind = new Float32Array(MAX_PARTICLES);
      const pHasTrail = new Uint8Array(MAX_PARTICLES);
      const pHasCrackle = new Uint8Array(MAX_PARTICLES);
      const pTrailCooldown = new Float32Array(MAX_PARTICLES);
      const pStreakSlot = new Int32Array(MAX_PARTICLES).fill(-1);

      const fwGeometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pPos, 3);
      const colAttr = new THREE.BufferAttribute(pColor, 3);
      const sizeAttr = new THREE.BufferAttribute(pSize, 1);
      const alphaAttr = new THREE.BufferAttribute(pAlpha, 1);
      const strobeAttr = new THREE.BufferAttribute(pStrobe, 1);
      const kindAttr = new THREE.BufferAttribute(pKind, 1);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      colAttr.setUsage(THREE.DynamicDrawUsage);
      sizeAttr.setUsage(THREE.DynamicDrawUsage);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      strobeAttr.setUsage(THREE.DynamicDrawUsage);
      kindAttr.setUsage(THREE.DynamicDrawUsage);

      fwGeometry.setAttribute('position', posAttr);
      fwGeometry.setAttribute('color', colAttr);
      fwGeometry.setAttribute('aSize', sizeAttr);
      fwGeometry.setAttribute('aAlpha', alphaAttr);
      fwGeometry.setAttribute('aStrobe', strobeAttr);
      fwGeometry.setAttribute('aKind', kindAttr);

      const fwMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: pixelRatio },
          uViewportScale: { value: computeViewportScale(width) },
          uLightMode: { value: isLightAmbient ? 1.0 : 0.0 },
        },
        vertexShader: FIREWORK_VERTEX_SHADER,
        fragmentShader: FIREWORK_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        vertexColors: true,
        blending: isLightAmbient ? THREE.NormalBlending : THREE.AdditiveBlending,
      });

      const fwPoints = new THREE.Points(fwGeometry, fwMaterial);
      fwPoints.frustumCulled = false;
      scene.add(fwPoints);

      // 3. Dedicated velocity-aligned luminous streak ribbons (LineSegments) for real comet tails
      const streakPositions = new Float32Array(MAX_STREAKS * 2 * 3);
      const streakColors = new Float32Array(MAX_STREAKS * 2 * 3);
      const streakGeometry = new THREE.BufferGeometry();
      const streakPosAttr = new THREE.BufferAttribute(streakPositions, 3);
      const streakColAttr = new THREE.BufferAttribute(streakColors, 3);
      streakPosAttr.setUsage(THREE.DynamicDrawUsage);
      streakColAttr.setUsage(THREE.DynamicDrawUsage);
      streakGeometry.setAttribute('position', streakPosAttr);
      streakGeometry.setAttribute('color', streakColAttr);

      const streakMaterial = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: isCelebration ? 0.96 : isLightAmbient ? 0.34 : 0.82,
        depthWrite: false,
        blending: isLightAmbient ? THREE.NormalBlending : THREE.AdditiveBlending,
      });

      const streakLines = new THREE.LineSegments(streakGeometry, streakMaterial);
      streakLines.frustumCulled = false;
      scene.add(streakLines);

      let particleCursor = 0;
      let streakCursor = 0;

      const allocateStreak = (): number => {
        const slot = streakCursor;
        streakCursor = (streakCursor + 1) % MAX_STREAKS;
        return slot;
      };

      const clearStreak = (slot: number) => {
        if (slot < 0 || slot >= MAX_STREAKS) return;
        const v6 = slot * 6;
        streakPositions[v6] = 0;
        streakPositions[v6 + 1] = -999;
        streakPositions[v6 + 2] = 0;
        streakPositions[v6 + 3] = 0;
        streakPositions[v6 + 4] = -999;
        streakPositions[v6 + 5] = 0;
        streakColors[v6] = 0;
        streakColors[v6 + 1] = 0;
        streakColors[v6 + 2] = 0;
        streakColors[v6 + 3] = 0;
        streakColors[v6 + 4] = 0;
        streakColors[v6 + 5] = 0;
      };

      const writeStreak = (
        slot: number,
        hx: number,
        hy: number,
        hz: number,
        tx: number,
        ty: number,
        tz: number,
        r: number,
        g: number,
        b: number,
        intensity: number
      ) => {
        if (slot < 0 || slot >= MAX_STREAKS) return;
        const v6 = slot * 6;
        streakPositions[v6] = hx;
        streakPositions[v6 + 1] = hy;
        streakPositions[v6 + 2] = hz;
        streakPositions[v6 + 3] = tx;
        streakPositions[v6 + 4] = ty;
        streakPositions[v6 + 5] = tz;

        if (isLightAmbient) {
          // Fade both head and tail smoothly toward frosted white so NormalBlending never leaves grey smudges
          if (intensity < 0.16) {
            clearStreak(slot);
            return;
          }
          const k = Math.max(0, Math.min(1, intensity));
          const tk = k * 0.28;
          streakColors[v6] = r * k + 0.97 * (1 - k);
          streakColors[v6 + 1] = g * k + 0.985 * (1 - k);
          streakColors[v6 + 2] = b * k + 1.0 * (1 - k);
          streakColors[v6 + 3] = r * tk + 0.97 * (1 - tk);
          streakColors[v6 + 4] = g * tk + 0.985 * (1 - tk);
          streakColors[v6 + 5] = b * tk + 1.0 * (1 - tk);
        } else {
          streakColors[v6] = Math.min(1, r * intensity * 1.15);
          streakColors[v6 + 1] = Math.min(1, g * intensity * 1.15);
          streakColors[v6 + 2] = Math.min(1, b * intensity * 1.15);
          streakColors[v6 + 3] = r * intensity * 0.05;
          streakColors[v6 + 4] = g * intensity * 0.05;
          streakColors[v6 + 5] = b * intensity * 0.05;
        }
      };

      const spawnParticle = (
        x: number,
        y: number,
        z: number,
        vx: number,
        vy: number,
        vz: number,
        r: number,
        g: number,
        b: number,
        size: number,
        maxLife: number,
        drag: number,
        gravity: number,
        strobe: number,
        kind: number,
        hasTrail: number,
        hasCrackle: number = 0,
        bindStreak: boolean = false
      ) => {
        const idx = particleCursor;
        particleCursor = (particleCursor + 1) % MAX_PARTICLES;

        const prevSlot = pStreakSlot[idx];
        if (prevSlot >= 0) {
          clearStreak(prevSlot);
          pStreakSlot[idx] = -1;
        }

        const i3 = idx * 3;
        pPos[i3] = x;
        pPos[i3 + 1] = y;
        pPos[i3 + 2] = z;

        pVel[i3] = vx;
        pVel[i3 + 1] = vy;
        pVel[i3 + 2] = vz;

        pColor[i3] = r;
        pColor[i3 + 1] = g;
        pColor[i3 + 2] = b;

        pSize[idx] = size;
        pAlpha[idx] = 1.0;
        pLife[idx] = maxLife;
        pMaxLife[idx] = maxLife;
        pDrag[idx] = drag;
        pGravity[idx] = gravity;
        pStrobe[idx] = strobe;
        pKind[idx] = kind;
        pHasTrail[idx] = hasTrail;
        pHasCrackle[idx] = hasCrackle;
        pTrailCooldown[idx] = 0.025 + Math.random() * 0.03;

        if (bindStreak) {
          const sSlot = allocateStreak();
          pStreakSlot[idx] = sSlot;
          writeStreak(sSlot, x, y, z, x, y, z, r, g, b, 1.0);
        }
      };

      const rockets: RocketSlot[] = Array.from({ length: MAX_ROCKETS }, () => ({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        prevX: 0,
        prevY: 0,
        prevZ: 0,
        startX: 0,
        startY: 0,
        startZ: 0,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        elapsed: 0,
        duration: 0.55,
        trailTimer: 0,
        pattern: 'chrysanthemum',
        paletteIndex: 0,
        scale: 1,
      }));

      let totalBursts = 0;
      let totalLaunches = 0;

      const detonateShell = (
        x: number,
        y: number,
        z: number,
        pattern: FireworkPattern,
        paletteIndex: number,
        scale: number
      ) => {
        totalBursts += 1;
        callbacksRef.current.onBurst?.(totalBursts);

        const palettePool = isLightAmbient ? LIGHT_MODE_FIREWORK_PALETTES : FIREWORK_PALETTES;
        const palette = palettePool[paletteIndex % palettePool.length];
        _scratchColor.setHex(palette.primaryHex);
        _scratchColor2.setHex(palette.secondaryHex);
        _flashColor.setHex(palette.flashHex);

        // Luminous soft atmospheric sky flash at burst origin + illuminate clouds & water reflection
        spawnParticle(
          x,
          y,
          z,
          0,
          0,
          0,
          _flashColor.r,
          _flashColor.g,
          _flashColor.b,
          (isCelebration ? 16.5 : 9.0) * scale,
          isCelebration ? 0.44 : 0.32,
          1.0,
          0,
          0,
          2,
          0,
          0,
          false
        );
        recordSkyFlash(
          x,
          y,
          z,
          _scratchColor.r * 0.72 + _flashColor.r * 0.28,
          _scratchColor.g * 0.72 + _flashColor.g * 0.28,
          _scratchColor.b * 0.72 + _flashColor.b * 0.28,
          Math.min(1.0, 0.56 * scale)
        );

        const sparkBase = isCelebration
          ? pattern === 'willow' || pattern === 'brocade'
            ? (compact ? 64 : 112)
            : pattern === 'double_ring'
              ? (compact ? 68 : 116)
              : (compact ? 60 : 96)
          : 38;
        const specs = generateBurstVectors(pattern, sparkBase);
        const baseSpeed =
          (pattern === 'willow' ? 12.8 : pattern === 'brocade' ? 14.4 : 16.2) * scale;
        const lifeBase = pattern === 'willow' || pattern === 'brocade' ? 2.75 : 1.98;
        const drag = pattern === 'willow' ? 0.946 : pattern === 'brocade' ? 0.952 : 0.958;
        const gravity = pattern === 'willow' ? -3.7 : -4.4;

        for (let i = 0; i < specs.length; i++) {
          const spec = specs[i];
          const col = spec.useSecondary ? _scratchColor2 : _scratchColor;
          const speed = baseSpeed * spec.speedScale;
          spawnParticle(
            x,
            y,
            z,
            spec.vx * speed,
            spec.vy * speed,
            spec.vz * speed,
            col.r,
            col.g,
            col.b,
            (pattern === 'willow' ? 2.05 : 2.35) * scale,
            lifeBase + Math.random() * 0.62,
            drag,
            gravity,
            spec.strobe ? 1 : 0,
            0,
            spec.trailEnabled ? 1 : 0,
            spec.crackle ? 1 : 0,
            spec.trailEnabled
          );
        }

        // Celebration-only inner contrasting pistil crown for grand gala aerial depth
        if (isCelebration && scale >= 1.25) {
          const pistilCount = compact ? 12 : 20;
          const pistilPalette = palettePool[(paletteIndex + 2) % palettePool.length];
          _scratchColor2.setHex(pistilPalette.primaryHex);
          const pistilSpeed = 7.4 * scale;
          const goldenAngle = Math.PI * (3 - Math.sqrt(5));
          for (let i = 0; i < pistilCount; i++) {
            const py = 1 - (i / Math.max(pistilCount - 1, 1)) * 2;
            const rAtY = Math.sqrt(Math.max(0, 1 - py * py));
            const th = goldenAngle * i;
            spawnParticle(
              x,
              y,
              z,
              Math.cos(th) * rAtY * pistilSpeed,
              py * pistilSpeed,
              Math.sin(th) * rAtY * pistilSpeed,
              _scratchColor2.r,
              _scratchColor2.g,
              _scratchColor2.b,
              1.65 * scale,
              1.28 + Math.random() * 0.34,
              0.946,
              -3.2,
              1,
              1,
              0,
              0,
              false
            );
          }
        }

        // Inner ice-white core crown
        const coreCount = isCelebration ? 16 : 6;
        for (let i = 0; i < coreCount; i++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const speed = (3.4 + Math.random() * 3.8) * scale;
          spawnParticle(
            x,
            y,
            z,
            Math.sin(phi) * Math.cos(theta) * speed,
            Math.cos(phi) * speed,
            Math.sin(phi) * Math.sin(theta) * speed,
            0.84,
            0.94,
            1.0,
            1.5 * scale,
            0.98 + Math.random() * 0.38,
            0.935,
            -2.3,
            1,
            1,
            0,
            0,
            false
          );
        }
      };

      const launchRocket = (
        launchX: number,
        targetX: number,
        targetY: number,
        targetZ: number,
        pattern: FireworkPattern,
        paletteIndex: number,
        scale: number = 1.2,
        duration: number = 0.48
      ) => {
        totalLaunches += 1;
        callbacksRef.current.onLaunch?.(totalLaunches);

        const slot = rockets.find((r) => !r.active);
        if (!slot) {
          detonateShell(targetX, targetY, targetZ, pattern, paletteIndex, scale);
          return;
        }
        slot.active = true;
        slot.startX = launchX;
        slot.startY = isCelebration ? -7.9 : -12.8;
        slot.startZ = targetZ - 1.5;
        slot.x = slot.startX;
        slot.y = slot.startY;
        slot.z = slot.startZ;
        slot.prevX = slot.startX;
        slot.prevY = slot.startY;
        slot.prevZ = slot.startZ;
        slot.targetX = targetX;
        slot.targetY = targetY;
        slot.targetZ = targetZ;
        slot.elapsed = 0;
        slot.duration = duration;
        slot.trailTimer = 0;
        slot.pattern = pattern;
        slot.paletteIndex = paletteIndex;
        slot.scale = scale;
      };

      const screenToWorld = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        const safeW = Math.max(rect.width, 1);
        const safeH = Math.max(rect.height, 1);
        const ndcX = ((clientX - rect.left) / safeW) * 2 - 1;
        const ndcY = -((clientY - rect.top) / safeH) * 2 + 1;
        const dist = camera.position.z - PLANE_Z;
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
        const halfW = halfH * camera.aspect;
        return {
          x: ndcX * halfW,
          y: camera.position.y + ndcY * halfH,
          z: PLANE_Z - Math.random() * 1.6,
        };
      };

      // Queue opening choreography with grand finale ahead of greeting reveal
      const getCelebrationXFit = () => Math.min(1, Math.max(0.32, camera.aspect / 1.38));
      const getCelebrationScaleFit = () => Math.min(1, Math.max(0.68, camera.aspect / 1.1));
      const scheduledQueue: ScheduledLaunch[] = [];
      if (isCelebration) {
        const xFit = getCelebrationXFit();
        const sFit = getCelebrationScaleFit();
        for (const [index, plan] of createOpeningSalvoPlan().entries()) {
          // A few well-spaced flourishes, not a high-density 6-second show.
          if (index % (compact ? 3 : 2) === 0) scheduledQueue.push({ triggerAt: plan.delaySec * 0.68, plan });
        }
        // Seed monumental aerial bursts scaled cleanly to viewport aspect (full skyline on desktop & mobile)
        detonateShell(-12.5 * xFit, 5.2, -2.4, 'chrysanthemum', 0, 1.54 * sFit);
        detonateShell(12.8 * xFit, 5.8, -2.4, 'double_ring', 2, 1.5 * sFit);
        detonateShell(0.0, 7.2, -1.5, 'brocade', 4, 1.42 * sFit);
        detonateShell(-5.8 * xFit, 2.5, -4.0, 'willow', 1, 1.1 * sFit);
        detonateShell(6.2 * xFit, 3.0, -4.0, 'starburst', 3, 1.1 * sFit);
      } else {
        // Subtle welcome bursts on site ambient layer
        const side = Math.min(11, 8 * camera.aspect);
        detonateShell(-side, 5.6, -2.8, 'willow', 0, 0.96);
        detonateShell(side, 6.2, -3.2, 'ring', 2, 0.9);
      }

      let elapsedTotal = 0;
      let nextAmbientAt = isCelebration ? 0.7 : 1.4;

      const pickPattern = (): FireworkPattern =>
        CORE_FIREWORK_PATTERNS[Math.floor(Math.random() * CORE_FIREWORK_PATTERNS.length)];
      const activePalettePool = isLightAmbient ? LIGHT_MODE_FIREWORK_PALETTES : FIREWORK_PALETTES;
      const pickPalette = (): number => Math.floor(Math.random() * activePalettePool.length);

      apiRef.current = {
        launchAtScreenPoint: (clientX, clientY, options) => {
          const target = screenToWorld(clientX, clientY);
          const pattern = pickPattern();
          const paletteIndex = pickPalette();
          const scale = options?.scale ?? (isCelebration ? 1.25 : 0.88);
          if (options?.instant) {
            totalLaunches += 1;
            callbacksRef.current.onLaunch?.(totalLaunches);
            detonateShell(target.x, target.y, target.z, pattern, paletteIndex, scale);
            return;
          }
          launchRocket(
            target.x + (Math.random() - 0.5) * 2.4,
            target.x,
            target.y,
            target.z,
            pattern,
            paletteIndex,
            scale,
            isCelebration ? 0.34 : 0.38
          );
        },
        burstAtScreenPoint: (clientX, clientY, scale) => {
          const target = screenToWorld(clientX, clientY);
          totalLaunches += 1;
          callbacksRef.current.onLaunch?.(totalLaunches);
          detonateShell(
            target.x,
            target.y,
            target.z,
            pickPattern(),
            pickPalette(),
            scale ?? (isCelebration ? 1.38 : 0.96)
          );
        },
        triggerFinaleSalvo: () => {
          // The overlay fades in half a second, so only the opening finale burst can be visible.
          const finalePlans = createFinaleSalvoPlan(elapsedTotal);
          for (const plan of finalePlans.slice(0, 2)) {
            scheduledQueue.push({ triggerAt: plan.delaySec, plan });
          }
          detonateShell(0, 6.2, -1.0, 'brocade', 0, 1.55);
          detonateShell(-12.5, 5.2, -2.0, 'double_ring', 2, 1.35);
          detonateShell(12.5, 5.2, -2.0, 'starburst', 3, 1.35);
        },
      };

      const handleResize = () => {
        if (!container) return;
        const w = Math.max(container.clientWidth || window.innerWidth, 1);
        const h = Math.max(container.clientHeight || window.innerHeight, 1);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        updateSkyPlaneSize();
        fwMaterial.uniforms.uViewportScale.value = computeViewportScale(w);
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      let frameId = 0;
      let didRender = false;
      let pointerX = 0;
      let pointerY = 0;
      const handleParallax = (event: PointerEvent) => {
        pointerX = (event.clientX / Math.max(window.innerWidth, 1) - .5) * 2;
        pointerY = (event.clientY / Math.max(window.innerHeight, 1) - .5) * 2;
      };
      window.addEventListener('pointermove', handleParallax, { passive: true });
      let disposed = false;
      let lastTickMs = performance.now();

      // Proper software WebGL pacing so headless Chromium never starves
      function afterDraw(cb: () => void) {
        if (disposed) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const tick = () => {
        if (disposed) return;

        const nowMs = performance.now();
        const rawDelta = (nowMs - lastTickMs) / 1000;
        lastTickMs = nowMs;
        const dt = Math.min(Math.max(rawDelta, 0.016), isSoftwareGl ? 0.075 : 0.045);
        elapsedTotal += dt;

        // Fire queued salvo launches (aspect-fitted so mobile portrait frames every wave)
        const xFit = isCelebration ? getCelebrationXFit() : 1;
        const sFit = isCelebration ? getCelebrationScaleFit() : 1;
        for (let i = scheduledQueue.length - 1; i >= 0; i--) {
          if (elapsedTotal >= scheduledQueue[i].triggerAt) {
            const { plan } = scheduledQueue[i];
            scheduledQueue.splice(i, 1);
            launchRocket(
              plan.launchX * xFit,
              plan.targetX * xFit,
              plan.targetY,
              plan.targetZ,
              plan.pattern,
              plan.paletteIndex,
              plan.scale * sFit,
              0.38
            );
          }
        }

        // Continuous celebration sky show (softens naturally during Phase 2 greeting reveal)
        if (elapsedTotal >= nextAmbientAt) {
          const softened = softenRef.current;
          nextAmbientAt = isCelebration
            ? softened
              ? elapsedTotal + 0.65 + Math.random() * 0.35
              : elapsedTotal + 0.48 + Math.random() * 0.4
            : elapsedTotal + 2.5 + Math.random() * 1.4;
          const spreadX = Math.min(20, 10.5 * camera.aspect);
          const targetX = softened
            ? (Math.random() > 0.5 ? 1 : -1) * (spreadX * (0.45 + Math.random() * 0.48))
            : (Math.random() - 0.5) * 2 * spreadX;
          const targetY = 1.0 + Math.random() * 8.2;
          const targetZ = softened ? -2.8 - Math.random() * 3.8 : -1.2 - Math.random() * 4.5;
          launchRocket(
            targetX + (Math.random() - 0.5) * 4.0,
            targetX,
            targetY,
            targetZ,
            pickPattern(),
            pickPalette(),
            isCelebration
              ? softened
                ? 0.92 + Math.random() * 0.22
                : 1.2 + Math.random() * 0.34
              : 0.8 + Math.random() * 0.22,
            isCelebration ? 0.42 + Math.random() * 0.16 : 0.52 + Math.random() * 0.2
          );
        }

        // Update active rising rockets & bright launch streaks
        for (let i = 0; i < rockets.length; i++) {
          const r = rockets[i];
          if (!r.active) continue;

          r.elapsed += dt;
          const t = Math.min(r.elapsed / r.duration, 1);
          const easeOut = 1 - (1 - t) * (1 - t);
          r.prevX = r.x;
          r.prevY = r.y;
          r.prevZ = r.z;

          r.x = r.startX + (r.targetX - r.startX) * easeOut;
          r.y = r.startY + (r.targetY - r.startY) * easeOut;
          r.z = r.startZ + (r.targetZ - r.startZ) * easeOut;

          // Bright rising comet head + silver-blue sizzling tail
          r.trailTimer -= dt;
          if (r.trailTimer <= 0) {
            r.trailTimer = 0.016;
            const vx = (r.x - r.prevX) * 8;
            const vy = (r.y - r.prevY) * 8;
            const vz = (r.z - r.prevZ) * 8;
            spawnParticle(
              r.x,
              r.y,
              r.z,
              (Math.random() - 0.5) * 0.85,
              -1.6 - Math.random() * 1.4,
              (Math.random() - 0.5) * 0.7,
              0.74,
              0.9,
              1.0,
              2.3,
              0.42,
              0.92,
              -2.2,
              1,
              1,
              0,
              0,
              true
            );
            // Fast upward tracer spark
            spawnParticle(
              r.x,
              r.y,
              r.z,
              vx * 0.08,
              vy * 0.08,
              vz * 0.08,
              0.9,
              0.96,
              1.0,
              3.2,
              0.09,
              0.96,
              0,
              0,
              1,
              0,
              0,
              false
            );
          }

          if (t >= 1) {
            r.active = false;
            detonateShell(r.targetX, r.targetY, r.targetZ, r.pattern, r.paletteIndex, r.scale);
          }
        }

        // Update particles & velocity-aligned streaks
        for (let i = 0; i < MAX_PARTICLES; i++) {
          if (pLife[i] <= 0) continue;

          pLife[i] -= dt;
          const i3 = i * 3;
          const sSlot = pStreakSlot[i];

          if (pLife[i] <= 0) {
            // Optional crackling sub-burst on death
            if (pHasCrackle[i] === 1 && isCelebration) {
              pHasCrackle[i] = 0;
              for (let k = 0; k < (isCelebration ? 2 : 1); k++) {
                const a = Math.random() * Math.PI * 2;
                const el = (Math.random() - 0.5) * Math.PI;
                const spd = 2.0 + Math.random() * 2.2;
                spawnParticle(
                  pPos[i3],
                  pPos[i3 + 1],
                  pPos[i3 + 2],
                  Math.cos(a) * Math.cos(el) * spd,
                  Math.sin(el) * spd,
                  Math.sin(a) * Math.cos(el) * spd,
                  1.0,
                  0.94,
                  0.76,
                  1.8,
                  0.32 + Math.random() * 0.2,
                  0.9,
                  -3.2,
                  1,
                  1,
                  0
                );
              }
            }
            pAlpha[i] = 0;
            pSize[i] = 0;
            if (sSlot >= 0) {
              clearStreak(sSlot);
              pStreakSlot[i] = -1;
            }
            continue;
          }

          const dragPow = Math.pow(pDrag[i], dt * 60);
          pVel[i3] *= dragPow;
          pVel[i3 + 1] = pVel[i3 + 1] * dragPow + pGravity[i] * dt;
          pVel[i3 + 2] *= dragPow;

          pPos[i3] += pVel[i3] * dt;
          pPos[i3 + 1] += pVel[i3 + 1] * dt;
          pPos[i3 + 2] += pVel[i3 + 2] * dt;

          const norm = pLife[i] / pMaxLife[i];
          const alpha =
            pKind[i] > 1.5
              ? norm * norm * 0.45
              : Math.pow(norm, 1.38) * (isCelebration ? 0.96 : 0.78);
          pAlpha[i] = alpha;

          if (sSlot >= 0) {
            const tail = computeTrailTail(
              pPos[i3],
              pPos[i3 + 1],
              pPos[i3 + 2],
              pVel[i3],
              pVel[i3 + 1],
              pVel[i3 + 2],
              isCelebration ? 0.165 : 0.115
            );
            writeStreak(
              sSlot,
              pPos[i3],
              pPos[i3 + 1],
              pPos[i3 + 2],
              tail.tx,
              tail.ty,
              tail.tz,
              pColor[i3],
              pColor[i3 + 1],
              pColor[i3 + 2],
              Math.min(1, alpha * 1.18)
            );
          }

          if (pHasTrail[i] === 1 && norm > 0.3) {
            pTrailCooldown[i] -= dt;
            if (pTrailCooldown[i] <= 0) {
              pTrailCooldown[i] = (isCelebration ? 0.095 : 0.17) + Math.random() * 0.045;
              spawnParticle(
                pPos[i3],
                pPos[i3 + 1],
                pPos[i3 + 2],
                pVel[i3] * 0.12 + (Math.random() - 0.5) * 0.3,
                pVel[i3 + 1] * 0.12 - 0.4,
                pVel[i3 + 2] * 0.12,
                0.78,
                0.91,
                1.0,
                1.15,
                0.34,
                0.9,
                -1.8,
                0,
                1,
                0
              );
            }
          }
        }

        // Camera dollies slowly through the opening fireworks and accelerates at the match-cut.
        // Keep the ambient site camera stable so pointer interactions stay predictable.
        if (isCelebration) {
          const shot = shotRef.current;
          const targetZ = shot === 'main-website' ? 18.2 : shot === 'new-year-greeting' ? 23.2 : 25;
          const speed = shot === 'main-website' ? 5.7 : 1.35;
          camera.position.z += (targetZ - camera.position.z) * (1 - Math.exp(-dt * speed));
        }
        // Gentle atmospheric camera sway & decay dynamic sky burst illumination
        camera.position.x += (Math.sin(elapsedTotal * .36) * .35 + pointerX * (isCelebration ? .65 : .22) - camera.position.x) * .055;
        camera.position.y += (1.5 - pointerY * (isCelebration ? .38 : .12) - camera.position.y) * .055;
        camera.lookAt(0, 1.5, 0);

        if (skyMat) {
          const flashDecay = Math.exp(-dt * 1.85);
          for (let i = 0; i < MAX_FLASH_SLOTS; i++) {
            flashStrengths[i] *= flashDecay;
          }
          skyMat.uniforms.uTime.value = elapsedTotal;
          if (skyMesh) {
            skyMesh.position.x = camera.position.x * 0.65;
            skyMesh.position.y = camera.position.y;
          }
        }

        starMaterial.uniforms.uTime.value = elapsedTotal;
        fwMaterial.uniforms.uTime.value = elapsedTotal;

        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        alphaAttr.needsUpdate = true;
        strobeAttr.needsUpdate = true;
        kindAttr.needsUpdate = true;
        streakPosAttr.needsUpdate = true;
        streakColAttr.needsUpdate = true;

        renderer.render(scene, camera);
        if (!didRender) { didRender = true; callbacksRef.current.onReady?.(); }

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = isCelebration ? window.requestAnimationFrame(tick) : window.setTimeout(tick, 41);
        }
      };

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      tick();

      return () => {
        disposed = true;
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('pointermove', handleParallax);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        skyGeo?.dispose();
        skyMat?.dispose();
        starGeometry.dispose();
        starMaterial.dispose();
        fwGeometry.dispose();
        fwMaterial.dispose();
        streakGeometry.dispose();
        streakMaterial.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, [isLightAmbient]);

    return <div ref={mountRef} className={`w-full h-full pointer-events-none ${className}`} />;
  }
);

export default NewYearFireworks3D;

