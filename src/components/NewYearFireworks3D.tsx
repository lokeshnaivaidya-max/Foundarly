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
  computeCursorLaunchTrajectory,
  createFinaleSalvoPlan,
  createOpeningSalvoPlan,
  generateBurstVectors,
} from '@/utils/fireworksEngine';

export interface LaunchAtScreenPointOptions {
  mode?: 'click' | 'move';
}

export interface NewYearFireworks3DHandle {
  launchAtScreenPoint: (
    clientX: number,
    clientY: number,
    options?: LaunchAtScreenPointOptions
  ) => void;
  triggerFinaleSalvo: () => void;
}

interface NewYearFireworks3DProps {
  variant?: 'celebration' | 'ambient';
  onPhaseChange?: (phase: 'opening' | 'finale' | 'revealed') => void;
  onBurst?: (totalBursts: number) => void;
  onPointerLaunch?: (totalLaunches: number) => void;
  onWebGLError?: () => void;
  className?: string;
}

const STAR_COUNT = 720;
const PLANE_Z = -2;

const PATTERNS: FireworkPattern[] = [
  'chrysanthemum',
  'peony',
  'willow',
  'ring',
  'double_ring',
  'starburst',
  'palm',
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
  trailHex: number;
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
      twinkle = 0.6 + 0.4 * sin(uTime * 24.0 + position.x * 7.3 + position.y * 5.1);
    }
    vAlpha = clamp(aAlpha * twinkle, 0.0, 1.0);
    vKind = aKind;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPosition.z, 1.0);
    gl_PointSize = min(aSize * uPixelRatio * (450.0 / dist), 52.0 * uPixelRatio);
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

    // Bright hot center + atmospheric aura + crisp starburst rays on flash & rocket heads
    float corePower = vKind > 2.5 ? 2.6 : (vKind > 1.5 ? 3.2 : 7.5);
    float core = exp(-d * d * corePower);
    float halo = pow(max(0.0, 1.0 - d), vKind > 1.5 ? 1.55 : 2.3) * 0.72;

    float ray = 0.0;
    if (vKind > 1.5) {
      float ax = max(0.0, 1.0 - abs(uv.x) * 18.0) * max(0.0, 1.0 - abs(uv.y) * 2.4);
      float ay = max(0.0, 1.0 - abs(uv.y) * 18.0) * max(0.0, 1.0 - abs(uv.x) * 2.4);
      ray = (ax + ay) * 0.48;
    }

    float intensity = core + halo + ray;
    vec3 hotCore = mix(vColor, vec3(1.0, 0.99, 0.94), clamp(core * 0.68 + ray * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(hotCore * intensity, clamp(intensity * vAlpha, 0.0, 1.0));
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
    float shimmer = 0.5 + 0.5 * sin(uTime * 1.45 + aPhase);
    vAlpha = shimmer;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (270.0 / max(-mvPosition.z, 1.0));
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
    gl_FragColor = vec4(vColor, glow * vAlpha * 0.88);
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
    { variant = 'celebration', onPhaseChange, onBurst, onPointerLaunch, onWebGLError, className = '' },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement>(null);
    const callbacksRef = useRef({ onPhaseChange, onBurst, onPointerLaunch, onWebGLError });
    callbacksRef.current = { onPhaseChange, onBurst, onPointerLaunch, onWebGLError };

    const apiRef = useRef<{
      launchAtScreenPoint: (
        clientX: number,
        clientY: number,
        options?: LaunchAtScreenPointOptions
      ) => void;
      triggerFinaleSalvo: () => void;
    } | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        launchAtScreenPoint: (clientX, clientY, options) => {
          apiRef.current?.launchAtScreenPoint(clientX, clientY, options);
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

      const isAmbient = variant === 'ambient';
      const maxParticles = isAmbient ? 5200 : 9000;
      const maxRockets = isAmbient ? 28 : 48;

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
      renderer.toneMappingExposure = isAmbient ? 1.18 : 1.24;
      renderer.setPixelRatio(pixelRatio);

      const width = Math.max(container.clientWidth || window.innerWidth, 1);
      const height = Math.max(container.clientHeight || window.innerHeight, 1);
      renderer.setSize(width, height);
      if (isAmbient) {
        renderer.setClearColor(0x020510, 0);
      }

      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.setAttribute('data-testid', 'newyear-fireworks-canvas');
      renderer.domElement.setAttribute('data-variant', variant);
      renderer.domElement.setAttribute('data-pointer-launches', '0');
      renderer.domElement.setAttribute('data-burst-count', '0');
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      if (!isAmbient) {
        scene.background = new THREE.Color(0x020510);
        scene.fog = new THREE.FogExp2(0x020510, 0.01);
      }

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
        starPositions[i * 3] = (Math.random() - 0.5) * 95;
        starPositions[i * 3 + 1] = (Math.random() - 0.35) * 58;
        starPositions[i * 3 + 2] = -12 - Math.random() * 48;

        const isGoldDust = i % 3 === 0;
        _scratchColor.setHex(isGoldDust ? 0xf7db91 : 0xe2e8f0);
        starColors[i * 3] = _scratchColor.r;
        starColors[i * 3 + 1] = _scratchColor.g;
        starColors[i * 3 + 2] = _scratchColor.b;

        starSizes[i] = isGoldDust ? 1.5 + Math.random() * 1.9 : 0.9 + Math.random() * 1.5;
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

      // 2. Pre-allocated 3D Fireworks Particle Pool (zero per-frame GC churn)
      const pPos = new Float32Array(maxParticles * 3);
      const pVel = new Float32Array(maxParticles * 3);
      const pColor = new Float32Array(maxParticles * 3);
      const pSize = new Float32Array(maxParticles);
      const pAlpha = new Float32Array(maxParticles);
      const pLife = new Float32Array(maxParticles);
      const pMaxLife = new Float32Array(maxParticles);
      const pDrag = new Float32Array(maxParticles);
      const pGravity = new Float32Array(maxParticles);
      const pSparkle = new Float32Array(maxParticles);
      const pKind = new Float32Array(maxParticles); // 0=spark, 1=trail, 2=flash, 3=rocketNose
      const pHasTrail = new Uint8Array(maxParticles);
      const pTrailCooldown = new Float32Array(maxParticles);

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
        particleCursor = (particleCursor + 1) % maxParticles;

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
        pTrailCooldown[idx] = 0.028 + Math.random() * 0.028;
      };

      const rockets: RocketSlot[] = Array.from({ length: maxRockets }, () => ({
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
        duration: 0.55,
        trailTimer: 0,
        pattern: 'chrysanthemum',
        paletteIndex: 0,
        scale: 1,
        trailHex: 0xf7cf6b,
      }));

      let totalBursts = 0;
      let totalPointerLaunches = 0;

      const detonateShell = (
        x: number,
        y: number,
        z: number,
        pattern: FireworkPattern,
        paletteIndex: number,
        scale: number
      ) => {
        totalBursts += 1;
        renderer.domElement.setAttribute('data-burst-count', String(totalBursts));
        callbacksRef.current.onBurst?.(totalBursts);

        const palette = FIREWORK_PALETTES[paletteIndex % FIREWORK_PALETTES.length];
        _scratchColor.setHex(palette.primaryHex);
        _scratchColor2.setHex(palette.secondaryHex);

        // Luminous detonation flash halo
        spawnParticle(
          x,
          y,
          z,
          0,
          0,
          0,
          1.0,
          0.96,
          0.86,
          4.4 * scale,
          0.26,
          1.0,
          0,
          0,
          2,
          0
        );

        const baseCount = isAmbient
          ? pattern === 'willow'
            ? 84
            : 76
          : pattern === 'willow'
            ? 148
            : pattern === 'double_ring'
              ? 156
              : 132;
        const specs = generateBurstVectors(pattern, baseCount);
        const baseSpeed = (pattern === 'willow' ? 12.0 : 15.2) * scale;
        const lifeBase = pattern === 'willow' ? 2.45 : 1.75;
        const drag = pattern === 'willow' ? 0.946 : 0.957;
        const gravity = pattern === 'willow' ? -3.4 : -4.2;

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
            (pattern === 'willow' ? 2.6 : 3.0) * scale,
            lifeBase + Math.random() * 0.58,
            drag,
            gravity,
            spec.sparkle ? 1 : 0,
            0,
            spec.trailEnabled ? 1 : 0
          );
        }

        // Inner champagne gold shimmer crown
        const coreCount = isAmbient ? 14 : 28;
        for (let i = 0; i < coreCount; i++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const speed = (3.6 + Math.random() * 3.0) * scale;
          spawnParticle(
            x,
            y,
            z,
            Math.sin(phi) * Math.cos(theta) * speed,
            Math.cos(phi) * speed,
            Math.sin(phi) * Math.sin(theta) * speed,
            1.0,
            0.92,
            0.68,
            1.95,
            1.05 + Math.random() * 0.35,
            0.93,
            -2.2,
            1,
            1,
            0
          );
        }
      };

      const launchRocket = (
        launchX: number,
        launchY: number,
        launchZ: number,
        targetX: number,
        targetY: number,
        targetZ: number,
        pattern: FireworkPattern,
        paletteIndex: number,
        scale: number = 1,
        duration: number = 0.56
      ) => {
        const palette = FIREWORK_PALETTES[paletteIndex % FIREWORK_PALETTES.length];
        const slot = rockets.find((r) => !r.active);
        if (!slot) {
          detonateShell(targetX, targetY, targetZ, pattern, paletteIndex, scale);
          return;
        }
        slot.active = true;
        slot.startX = launchX;
        slot.startY = launchY;
        slot.startZ = launchZ;
        slot.x = launchX;
        slot.y = launchY;
        slot.z = launchZ;
        slot.targetX = targetX;
        slot.targetY = targetY;
        slot.targetZ = targetZ;
        slot.elapsed = 0;
        slot.duration = duration;
        slot.trailTimer = 0;
        slot.pattern = pattern;
        slot.paletteIndex = paletteIndex;
        slot.scale = scale;
        slot.trailHex = palette.trailHex;
      };

      // Queue choreographed opening + finale launches
      const scheduledQueue: ScheduledLaunch[] = [];
      if (isAmbient) {
        const welcome = createOpeningSalvoPlan().slice(0, 4);
        for (const plan of welcome) {
          scheduledQueue.push({ triggerAt: plan.delaySec * 0.7, plan });
        }
      } else {
        for (const plan of createOpeningSalvoPlan()) {
          scheduledQueue.push({ triggerAt: plan.delaySec, plan });
        }
        for (const plan of createFinaleSalvoPlan(1.9)) {
          scheduledQueue.push({ triggerAt: plan.delaySec, plan });
        }
      }

      let elapsedTotal = 0;
      let nextAmbientAt = isAmbient ? 1.5 : 2.75;
      let phaseSent: 'opening' | 'finale' | 'revealed' = 'opening';
      if (!isAmbient) {
        callbacksRef.current.onPhaseChange?.('opening');
      }

      apiRef.current = {
        launchAtScreenPoint: (clientX: number, clientY: number, options?: LaunchAtScreenPointOptions) => {
          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;

          const mode = options?.mode ?? 'click';
          const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

          const dist = camera.position.z - PLANE_Z;
          const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
          const halfW = halfH * camera.aspect;

          const traj = computeCursorLaunchTrajectory(
            ndcX,
            ndcY,
            halfW,
            halfH,
            camera.position.y,
            PLANE_Z,
            (Math.random() - 0.5) * 1.4
          );

          const pattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const paletteIndex = Math.floor(Math.random() * FIREWORK_PALETTES.length);
          const scale = mode === 'click' ? 1.32 : 1.08;
          const ascentDuration = mode === 'click' ? 0.2 : 0.28;

          totalPointerLaunches += 1;
          renderer.domElement.setAttribute(
            'data-pointer-launches',
            String(totalPointerLaunches)
          );
          callbacksRef.current.onPointerLaunch?.(totalPointerLaunches);

          // Immediate luminous glint spark at exact target sky coordinate
          const palette = FIREWORK_PALETTES[paletteIndex];
          _scratchColor.setHex(palette.primaryHex);
          spawnParticle(
            traj.targetX,
            traj.targetY,
            traj.targetZ,
            0,
            0,
            0,
            _scratchColor.r,
            _scratchColor.g,
            _scratchColor.b,
            mode === 'click' ? 3.2 : 2.3,
            0.22,
            1.0,
            0,
            1,
            2,
            0
          );

          launchRocket(
            traj.launchX,
            traj.launchY,
            traj.launchZ,
            traj.targetX,
            traj.targetY,
            traj.targetZ,
            pattern,
            paletteIndex,
            scale,
            ascentDuration
          );

          // Explicit click also fires a delicate asymmetric satellite burst nearby in celebration mode
          if (mode === 'click' && !isAmbient) {
            const offsetPattern = PATTERNS[(PATTERNS.indexOf(pattern) + 2) % PATTERNS.length];
            const offsetPalette = (paletteIndex + 2) % FIREWORK_PALETTES.length;
            launchRocket(
              traj.launchX + (traj.targetX >= 0 ? -1.8 : 1.8),
              traj.launchY,
              traj.launchZ,
              traj.targetX + (traj.targetX >= 0 ? -2.2 : 2.2),
              Math.min(halfH + 1.0, traj.targetY + 1.4),
              traj.targetZ - 0.8,
              offsetPattern,
              offsetPalette,
              1.05,
              0.3
            );
          }
        },
        triggerFinaleSalvo: () => {
          const finale = createFinaleSalvoPlan(0);
          for (const item of finale) {
            scheduledQueue.push({
              triggerAt: elapsedTotal + item.delaySec * 0.45,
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
        if (!isAmbient) {
          if (phaseSent === 'opening' && elapsedTotal >= 1.85) {
            phaseSent = 'finale';
            callbacksRef.current.onPhaseChange?.('finale');
          } else if (phaseSent !== 'revealed' && elapsedTotal >= 2.8) {
            phaseSent = 'revealed';
            callbacksRef.current.onPhaseChange?.('revealed');
          }
        }

        // Fire queued salvo launches
        for (let i = scheduledQueue.length - 1; i >= 0; i--) {
          if (elapsedTotal >= scheduledQueue[i].triggerAt) {
            const { plan } = scheduledQueue[i];
            scheduledQueue.splice(i, 1);
            launchRocket(
              plan.launchX,
              -13.5,
              plan.targetZ - 1.5,
              plan.targetX,
              plan.targetY,
              plan.targetZ,
              plan.pattern,
              plan.paletteIndex,
              plan.scale,
              0.4
            );
          }
        }

        // Continuous celebration launches
        if (elapsedTotal >= nextAmbientAt) {
          nextAmbientAt = isAmbient
            ? elapsedTotal + 1.35 + Math.random() * 0.85
            : elapsedTotal + 0.45 + Math.random() * 0.42;
          const spreadX = Math.min(20, 10.5 * camera.aspect);
          const flankSide = Math.random() < 0.5 ? -1 : 1;
          const targetX = isAmbient
            ? flankSide * (spreadX * (0.4 + Math.random() * 0.55))
            : (Math.random() - 0.5) * 2 * spreadX;
          const targetY = isAmbient ? 2.2 + Math.random() * 7.2 : 0.6 + Math.random() * 8.4;
          const targetZ = -1.2 - Math.random() * 4.5;
          const pattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const paletteIndex = Math.floor(Math.random() * FIREWORK_PALETTES.length);
          launchRocket(
            targetX + (Math.random() - 0.5) * 3.5,
            -13.5,
            targetZ - 1.5,
            targetX,
            targetY,
            targetZ,
            pattern,
            paletteIndex,
            isAmbient ? 1.05 + Math.random() * 0.25 : 1.15 + Math.random() * 0.35,
            0.46 + Math.random() * 0.18
          );
        }

        // Update active rising rockets & bright nose + trail sparks
        for (let i = 0; i < rockets.length; i++) {
          const r = rockets[i];
          if (!r.active) continue;

          r.elapsed += dt;
          const t = Math.min(r.elapsed / r.duration, 1);
          const easeOut = 1 - (1 - t) * (1 - t);
          const prevX = r.x;
          const prevY = r.y;

          r.x = r.startX + (r.targetX - r.startX) * easeOut;
          r.y = r.startY + (r.targetY - r.startY) * easeOut;
          r.z = r.startZ + (r.targetZ - r.startZ) * easeOut;

          // Bright visible rocket head every tick
          spawnParticle(
            r.x,
            r.y,
            r.z,
            0,
            0,
            0,
            1.0,
            0.96,
            0.84,
            3.1,
            0.06,
            1.0,
            0,
            0,
            3,
            0
          );

          // Sizzling golden-tinted ascent trail
          r.trailTimer -= dt;
          if (r.trailTimer <= 0) {
            r.trailTimer = 0.012;
            _scratchColor.setHex(r.trailHex);
            const vx = (r.x - prevX) * -4.2 + (Math.random() - 0.5) * 1.1;
            const vy = (r.y - prevY) * -4.2 - 1.4;
            spawnParticle(
              r.x,
              r.y,
              r.z,
              vx,
              vy,
              (Math.random() - 0.5) * 0.85,
              _scratchColor.r,
              _scratchColor.g,
              _scratchColor.b,
              1.75,
              0.46,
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
        for (let i = 0; i < maxParticles; i++) {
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
          pAlpha[i] = Math.pow(norm, 1.35);

          // Emit golden ember trails from primary burst sparks
          if (pHasTrail[i] === 1 && norm > 0.24) {
            pTrailCooldown[i] -= dt;
            if (pTrailCooldown[i] <= 0) {
              pTrailCooldown[i] = 0.045 + Math.random() * 0.035;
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
                1.05,
                0.38,
                0.9,
                -1.8,
                0,
                1,
                0
              );
            }
          }
        }

        camera.position.x = Math.sin(elapsedTotal * 0.22) * 0.42;
        camera.position.y = 1.5 + Math.cos(elapsedTotal * 0.18) * 0.22;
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
    }, [variant]);

    return <div ref={mountRef} className={`w-full h-full ${className}`} />;
  }
);

export default NewYearFireworks3D;
