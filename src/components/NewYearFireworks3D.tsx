import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import * as THREE from 'three';
import {
  FIREWORK_PALETTES,
  FireworkPattern,
  SalvoShellPlan,
  createFinaleSalvoPlan,
  createOpeningSalvoPlan,
  generateBurstVectors,
} from '@/utils/fireworksEngine';

export interface NewYearFireworks3DHandle {
  launchAtScreenPoint: (clientX: number, clientY: number) => void;
  triggerFinaleSalvo: () => void;
}

interface NewYearFireworks3DProps {
  onPhaseChange?: (phase: 'opening' | 'finale' | 'revealed') => void;
  onBurst?: (totalBursts: number) => void;
  onWebGLError?: () => void;
  className?: string;
}

const MAX_PARTICLES = 4200;
const MAX_ROCKETS = 36;
const STAR_COUNT = 640;
const PLANE_Z = -2;

const PATTERNS: FireworkPattern[] = [
  'chrysanthemum',
  'peony',
  'willow',
  'ring',
  'double_ring',
  'starburst',
];

const _scratchColor = new THREE.Color();
const _scratchColor2 = new THREE.Color();

interface RocketSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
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

const FIREWORK_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSparkle;
  attribute float aKind;
  uniform float uPixelRatio;
  uniform float uTime;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    vColor = color;
    float twinkle = 1.0;
    if (aSparkle > 0.5) {
      twinkle = 0.55 + 0.45 * sin(uTime * 22.0 + position.x * 7.3 + position.y * 5.1);
    }
    vAlpha = clamp(aAlpha * twinkle, 0.0, 1.0);
    vKind = aKind;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPosition.z, 1.0);
    gl_PointSize = min(aSize * uPixelRatio * (420.0 / dist), 38.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FIREWORK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    // Hot luminous center + soft atmospheric halo
    float core = exp(-d * d * (vKind > 1.5 ? 3.5 : 8.5));
    float halo = pow(max(0.0, 1.0 - d), vKind > 1.5 ? 1.8 : 2.6) * 0.65;
    float intensity = core + halo;

    vec3 hotCore = mix(vColor, vec3(1.0, 0.98, 0.92), core * 0.62);
    gl_FragColor = vec4(hotCore * intensity, intensity * vAlpha);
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
    float shimmer = 0.48 + 0.52 * sin(uTime * 1.4 + aPhase);
    vAlpha = shimmer;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (260.0 / max(-mvPosition.z, 1.0));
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
    gl_FragColor = vec4(vColor, glow * vAlpha * 0.85);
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
  function NewYearFireworks3D({ onPhaseChange, onBurst, onWebGLError, className = '' }, ref) {
    const mountRef = useRef<HTMLDivElement>(null);
    const callbacksRef = useRef({ onPhaseChange, onBurst, onWebGLError });
    callbacksRef.current = { onPhaseChange, onBurst, onWebGLError };

    const apiRef = useRef<{
      launchAtScreenPoint: (clientX: number, clientY: number) => void;
      triggerFinaleSalvo: () => void;
    } | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        launchAtScreenPoint: (clientX: number, clientY: number) => {
          apiRef.current?.launchAtScreenPoint(clientX, clientY);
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

      const isSoftwareGl = detectSoftwareWebGL();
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

      const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setPixelRatio(pixelRatio);

      const width = Math.max(container.clientWidth || window.innerWidth, 1);
      const height = Math.max(container.clientHeight || window.innerHeight, 1);
      renderer.setSize(width, height);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.setAttribute('data-testid', 'newyear-fireworks-canvas');
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x030612);
      scene.fog = new THREE.FogExp2(0x030612, 0.012);

      const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 180);
      camera.position.set(0, 1.5, 25);
      camera.lookAt(0, 1.5, 0);

      const handleContextLost = (event: Event) => {
        event.preventDefault();
        callbacksRef.current.onWebGLError?.();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      // 1. Deep Midnight Starfield + Champagne Atmospheric Dust
      const starPositions = new Float32Array(STAR_COUNT * 3);
      const starColors = new Float32Array(STAR_COUNT * 3);
      const starSizes = new Float32Array(STAR_COUNT);
      const starPhases = new Float32Array(STAR_COUNT);

      for (let i = 0; i < STAR_COUNT; i++) {
        starPositions[i * 3] = (Math.random() - 0.5) * 90;
        starPositions[i * 3 + 1] = (Math.random() - 0.35) * 55;
        starPositions[i * 3 + 2] = -12 - Math.random() * 48;

        const isGoldDust = i % 3 === 0;
        _scratchColor.setHex(isGoldDust ? 0xf6d88c : 0xdbeafe);
        starColors[i * 3] = _scratchColor.r;
        starColors[i * 3 + 1] = _scratchColor.g;
        starColors[i * 3 + 2] = _scratchColor.b;

        starSizes[i] = isGoldDust ? 1.4 + Math.random() * 1.8 : 0.9 + Math.random() * 1.4;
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
      scene.add(starField);

      // 2. Pre-allocated 3D Fireworks Particle Pool (zero per-frame allocations)
      const pPos = new Float32Array(MAX_PARTICLES * 3);
      const pVel = new Float32Array(MAX_PARTICLES * 3);
      const pColor = new Float32Array(MAX_PARTICLES * 3);
      const pSize = new Float32Array(MAX_PARTICLES);
      const pAlpha = new Float32Array(MAX_PARTICLES);
      const pLife = new Float32Array(MAX_PARTICLES);
      const pMaxLife = new Float32Array(MAX_PARTICLES);
      const pDrag = new Float32Array(MAX_PARTICLES);
      const pGravity = new Float32Array(MAX_PARTICLES);
      const pSparkle = new Float32Array(MAX_PARTICLES);
      const pKind = new Float32Array(MAX_PARTICLES); // 0=spark, 1=trail, 2=flash
      const pHasTrail = new Uint8Array(MAX_PARTICLES);
      const pTrailCooldown = new Float32Array(MAX_PARTICLES);

      const fwGeometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pPos, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      const colAttr = new THREE.BufferAttribute(pColor, 3);
      colAttr.setUsage(THREE.DynamicDrawUsage);
      const sizeAttr = new THREE.BufferAttribute(pSize, 1);
      sizeAttr.setUsage(THREE.DynamicDrawUsage);
      const alphaAttr = new THREE.BufferAttribute(pAlpha, 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      const sparkleAttr = new THREE.BufferAttribute(pSparkle, 1);
      sparkleAttr.setUsage(THREE.DynamicDrawUsage);
      const kindAttr = new THREE.BufferAttribute(pKind, 1);
      kindAttr.setUsage(THREE.DynamicDrawUsage);

      fwGeometry.setAttribute('position', posAttr);
      fwGeometry.setAttribute('color', colAttr);
      fwGeometry.setAttribute('aSize', sizeAttr);
      fwGeometry.setAttribute('aAlpha', alphaAttr);
      fwGeometry.setAttribute('aSparkle', sparkleAttr);
      fwGeometry.setAttribute('aKind', kindAttr);

      const fwMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uPixelRatio: { value: pixelRatio },
          uTime: { value: 0 },
        },
        vertexShader: FIREWORK_VERTEX_SHADER,
        fragmentShader: FIREWORK_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
      });

      const fwPoints = new THREE.Points(fwGeometry, fwMaterial);
      fwPoints.frustumCulled = false;
      scene.add(fwPoints);

      let particleCursor = 0;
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
        sparkle: number,
        kind: number,
        hasTrail: number
      ) => {
        const idx = particleCursor;
        particleCursor = (particleCursor + 1) % MAX_PARTICLES;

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
        pSparkle[idx] = sparkle;
        pKind[idx] = kind;
        pHasTrail[idx] = hasTrail;
        pTrailCooldown[idx] = 0.03 + Math.random() * 0.03;
      };

      const rockets: RocketSlot[] = Array.from({ length: MAX_ROCKETS }, () => ({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        startX: 0,
        startY: 0,
        startZ: 0,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        elapsed: 0,
        duration: 0.65,
        trailTimer: 0,
        pattern: 'chrysanthemum',
        paletteIndex: 0,
        scale: 1,
      }));

      let totalBursts = 0;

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

        const palette = FIREWORK_PALETTES[paletteIndex % FIREWORK_PALETTES.length];
        _scratchColor.setHex(palette.primaryHex);
        _scratchColor2.setHex(palette.secondaryHex);

        // Bright luminous detonation flash (controlled size so sparks stay crisp)
        spawnParticle(
          x,
          y,
          z,
          0,
          0,
          0,
          1.0,
          0.95,
          0.84,
          3.4 * scale,
          0.22,
          1.0,
          0,
          0,
          2,
          0
        );

        const sparkCount = pattern === 'willow' ? 128 : pattern === 'double_ring' ? 138 : 116;
        const specs = generateBurstVectors(pattern, sparkCount);
        const baseSpeed = (pattern === 'willow' ? 11.2 : 14.2) * scale;
        const lifeBase = pattern === 'willow' ? 2.35 : 1.65;
        const drag = pattern === 'willow' ? 0.945 : 0.956;
        const gravity = pattern === 'willow' ? -3.6 : -4.4;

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
            (pattern === 'willow' ? 2.45 : 2.75) * scale,
            lifeBase + Math.random() * 0.55,
            drag,
            gravity,
            spec.sparkle ? 1 : 0,
            0,
            spec.trailEnabled ? 1 : 0
          );
        }

        // Inner champagne gold core sparkle cluster
        const coreCount = 24;
        for (let i = 0; i < coreCount; i++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const speed = (3.2 + Math.random() * 2.8) * scale;
          spawnParticle(
            x,
            y,
            z,
            Math.sin(phi) * Math.cos(theta) * speed,
            Math.cos(phi) * speed,
            Math.sin(phi) * Math.sin(theta) * speed,
            1.0,
            0.91,
            0.66,
            1.8,
            0.95 + Math.random() * 0.35,
            0.93,
            -2.4,
            1,
            1,
            0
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
        scale: number = 1,
        duration: number = 0.62
      ) => {
        const slot = rockets.find((r) => !r.active);
        if (!slot) {
          detonateShell(targetX, targetY, targetZ, pattern, paletteIndex, scale);
          return;
        }
        slot.active = true;
        slot.startX = launchX;
        slot.startY = -12.5;
        slot.startZ = targetZ - 1.5;
        slot.x = slot.startX;
        slot.y = slot.startY;
        slot.z = slot.startZ;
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

      // Queue choreographed opening + finale launches
      const scheduledQueue: ScheduledLaunch[] = [];
      for (const plan of createOpeningSalvoPlan()) {
        scheduledQueue.push({ triggerAt: plan.delaySec, plan });
      }
      for (const plan of createFinaleSalvoPlan(1.95)) {
        scheduledQueue.push({ triggerAt: plan.delaySec, plan });
      }

      let elapsedTotal = 0;
      let nextAmbientAt = 2.85;
      let phaseSent: 'opening' | 'finale' | 'revealed' = 'opening';
      callbacksRef.current.onPhaseChange?.('opening');

      // Interactive pointer/click launch + external finale API
      apiRef.current = {
        launchAtScreenPoint: (clientX: number, clientY: number) => {
          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;

          const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

          const dist = camera.position.z - PLANE_Z;
          const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
          const halfW = halfH * camera.aspect;

          const targetX = ndcX * halfW;
          const targetY = camera.position.y + ndcY * halfH;
          const pattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const paletteIndex = Math.floor(Math.random() * FIREWORK_PALETTES.length);

          // Fast golden rocket launch straight to the exact clicked sky coordinate
          launchRocket(
            targetX + (Math.random() - 0.5) * 1.8,
            targetX,
            targetY,
            PLANE_Z,
            pattern,
            paletteIndex,
            1.28,
            0.22
          );
        },
        triggerFinaleSalvo: () => {
          const finale = createFinaleSalvoPlan(0);
          for (const item of finale) {
            scheduledQueue.push({
              triggerAt: elapsedTotal + item.delaySec * 0.5,
              plan: item,
            });
          }
        },
      };

      const handleResize = () => {
        const w = Math.max(container.clientWidth || window.innerWidth, 1);
        const h = Math.max(container.clientHeight || window.innerHeight, 1);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize, { passive: true });

      let lastTickMs = performance.now();
      let frameId = 0;
      let disposed = false;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 24);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 4);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 24);
          }
        };
        frameId = window.setTimeout(poll, 4);
      }

      const tick = () => {
        if (disposed) return;

        const nowMs = performance.now();
        const rawDelta = (nowMs - lastTickMs) / 1000;
        lastTickMs = nowMs;
        const dt = Math.min(Math.max(rawDelta, 0.016), isSoftwareGl ? 0.065 : 0.045);
        elapsedTotal += dt;

        // Choreography phase milestones (strictly monotonic)
        if (phaseSent === 'opening' && elapsedTotal >= 1.9) {
          phaseSent = 'finale';
          callbacksRef.current.onPhaseChange?.('finale');
        } else if (phaseSent !== 'revealed' && elapsedTotal >= 2.85) {
          phaseSent = 'revealed';
          callbacksRef.current.onPhaseChange?.('revealed');
        }

        // Fire queued salvo launches
        for (let i = scheduledQueue.length - 1; i >= 0; i--) {
          if (elapsedTotal >= scheduledQueue[i].triggerAt) {
            const { plan } = scheduledQueue[i];
            scheduledQueue.splice(i, 1);
            launchRocket(
              plan.launchX,
              plan.targetX,
              plan.targetY,
              plan.targetZ,
              plan.pattern,
              plan.paletteIndex,
              plan.scale,
              0.42
            );
          }
        }

        // Continuous celebration launches after opening finale
        if (elapsedTotal >= nextAmbientAt) {
          nextAmbientAt = elapsedTotal + 0.48 + Math.random() * 0.42;
          const spreadX = Math.min(20, 10.5 * camera.aspect);
          const targetX = (Math.random() - 0.5) * 2 * spreadX;
          const targetY = 0.6 + Math.random() * 8.2;
          const targetZ = -1.0 - Math.random() * 4.5;
          const pattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const paletteIndex = Math.floor(Math.random() * FIREWORK_PALETTES.length);
          launchRocket(
            targetX + (Math.random() - 0.5) * 4,
            targetX,
            targetY,
            targetZ,
            pattern,
            paletteIndex,
            1.1 + Math.random() * 0.34,
            0.46 + Math.random() * 0.2
          );
        }

        // Update active rising rockets
        for (let i = 0; i < rockets.length; i++) {
          const r = rockets[i];
          if (!r.active) continue;

          r.elapsed += dt;
          const t = Math.min(r.elapsed / r.duration, 1);
          // Smooth decelerating ascent curve
          const easeOut = 1 - (1 - t) * (1 - t);
          const prevX = r.x;
          const prevY = r.y;

          r.x = r.startX + (r.targetX - r.startX) * easeOut;
          r.y = r.startY + (r.targetY - r.startY) * easeOut;
          r.z = r.startZ + (r.targetZ - r.startZ) * easeOut;

          // Golden sizzling rocket tail
          r.trailTimer -= dt;
          if (r.trailTimer <= 0) {
            r.trailTimer = 0.018;
            const vx = (r.x - prevX) * -4 + (Math.random() - 0.5) * 0.9;
            const vy = (r.y - prevY) * -4 - 1.2;
            spawnParticle(
              r.x,
              r.y,
              r.z,
              vx,
              vy,
              (Math.random() - 0.5) * 0.8,
              1.0,
              0.86,
              0.48,
              1.55,
              0.42,
              0.92,
              -2.2,
              1,
              1,
              0
            );
          }

          if (t >= 1) {
            r.active = false;
            detonateShell(r.targetX, r.targetY, r.targetZ, r.pattern, r.paletteIndex, r.scale);
          }
        }

        // Update active particles in pool
        for (let i = 0; i < MAX_PARTICLES; i++) {
          if (pLife[i] <= 0) continue;

          pLife[i] -= dt;
          if (pLife[i] <= 0) {
            pAlpha[i] = 0;
            pSize[i] = 0;
            continue;
          }

          const i3 = i * 3;
          const dragPow = Math.pow(pDrag[i], dt * 60);
          pVel[i3] *= dragPow;
          pVel[i3 + 1] = pVel[i3 + 1] * dragPow + pGravity[i] * dt;
          pVel[i3 + 2] *= dragPow;

          pPos[i3] += pVel[i3] * dt;
          pPos[i3 + 1] += pVel[i3 + 1] * dt;
          pPos[i3 + 2] += pVel[i3 + 2] * dt;

          const norm = pLife[i] / pMaxLife[i];
          pAlpha[i] = norm * norm;

          // Emit golden ember trails from primary burst sparks
          if (pHasTrail[i] === 1 && norm > 0.28) {
            pTrailCooldown[i] -= dt;
            if (pTrailCooldown[i] <= 0) {
              pTrailCooldown[i] = 0.055 + Math.random() * 0.04;
              spawnParticle(
                pPos[i3],
                pPos[i3 + 1],
                pPos[i3 + 2],
                pVel[i3] * 0.14 + (Math.random() - 0.5) * 0.35,
                pVel[i3 + 1] * 0.14 - 0.4,
                pVel[i3 + 2] * 0.14,
                0.98,
                0.84,
                0.5,
                0.95,
                0.35,
                0.9,
                -1.8,
                0,
                1,
                0
              );
            }
          }
        }

        // Subtle atmospheric camera drift aligned with screen-to-world lookAt
        camera.position.x = Math.sin(elapsedTotal * 0.22) * 0.45;
        camera.position.y = 1.5 + Math.cos(elapsedTotal * 0.18) * 0.25;
        camera.lookAt(0, 1.5, 0);

        starMaterial.uniforms.uTime.value = elapsedTotal;
        fwMaterial.uniforms.uTime.value = elapsedTotal;

        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        alphaAttr.needsUpdate = true;
        sparkleAttr.needsUpdate = true;
        kindAttr.needsUpdate = true;

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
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
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        starGeometry.dispose();
        starMaterial.dispose();
        fwGeometry.dispose();
        fwMaterial.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    return <div ref={mountRef} className={`w-full h-full ${className}`} />;
  }
);

export default NewYearFireworks3D;
