"use client";

import { Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Camera, Eye, Pause, Play, RotateCcw, RefreshCw } from "lucide-react";
import * as React from "react";
import * as THREE from "three";
import { Scene2DFallback } from "@/components/three/Scene2DFallback";
import { rgbToCss, samplePaletteRgb } from "@/components/three/color-utils";
import type { AnyThreeSceneData, SurfaceCellPoint } from "@/lib/three/types";

type CameraPreset = "default" | "front" | "top" | "side";

interface ThreeSceneViewportProps {
  scene: AnyThreeSceneData;
  defaultForce2d?: boolean;
}

class WebGLErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  mq?.addEventListener?.("change", callback);
  return () => mq?.removeEventListener?.("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function detectWebGLSupport(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("webgl2") || canvas.getContext("webgl");
    const supported = Boolean(window.WebGLRenderingContext && ctx);
    if (ctx && "getExtension" in ctx) {
      (ctx as WebGLRenderingContext).getExtension("WEBGL_lose_context")?.loseContext();
    }
    return supported;
  } catch {
    return false;
  }
}

const WORLD_SPAN = 8; // [-4 .. +4] along X and Z
const WORLD_HEIGHT = 3.8; // [0 .. 3.8] along Y (up axis)

function toWorldX(val: number, min: number, max: number): number {
  const span = Math.max(1e-6, max - min);
  return ((val - min) / span - 0.5) * WORLD_SPAN;
}

function toWorldZ(val: number, min: number, max: number): number {
  const span = Math.max(1e-6, max - min);
  return ((val - min) / span - 0.5) * WORLD_SPAN;
}

function toWorldY(val: number, min: number, max: number): number {
  const span = Math.max(1e-6, max - min);
  return Math.max(0.02, ((val - min) / span) * WORLD_HEIGHT);
}

function FpsMonitorAndCamera({
  preset,
  presetTrigger,
  autoRotate,
  controlsRef,
  onLowFps,
  onRegisterCanvasCapture,
}: {
  preset: CameraPreset;
  presetTrigger: number;
  autoRotate: boolean;
  controlsRef: React.RefObject<React.ComponentRef<typeof OrbitControls> | null>;
  onLowFps: () => void;
  onRegisterCanvasCapture: (fn: () => string | null) => void;
}) {
  const { camera, gl } = useThree();
  const accumRef = React.useRef({ frames: 0, elapsed: 0, tripped: false });

  React.useEffect(() => {
    onRegisterCanvasCapture(() => {
      try {
        return gl.domElement.toDataURL("image/png");
      } catch {
        return null;
      }
    });
  }, [gl, onRegisterCanvasCapture]);

  React.useEffect(() => {
    const posMap: Record<CameraPreset, [number, number, number]> = {
      default: [7.5, 6.2, 8.2],
      front: [0, 3.2, 10.5],
      top: [0.01, 12.0, 0.01],
      side: [10.5, 3.2, 0],
    };
    const [cx, cy, cz] = posMap[preset];
    camera.position.set(cx, cy, cz);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 1.4, 0);
      controlsRef.current.update();
    }
  }, [preset, presetTrigger, camera, controlsRef]);

  useFrame((_, delta) => {
    if (delta > 0.5) return;
    const acc = accumRef.current;
    acc.frames += 1;
    acc.elapsed += delta;
    if (acc.elapsed >= 1.5) {
      const fps = acc.frames / acc.elapsed;
      if (fps < 30 && !acc.tripped) {
        acc.tripped = true;
        onLowFps();
      }
      acc.frames = 0;
      acc.elapsed = 0;
    }
    if (autoRotate && controlsRef.current) {
      controlsRef.current.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      autoRotate={autoRotate}
      autoRotateSpeed={1.2}
      minDistance={3.5}
      maxDistance={22}
    />
  );
}

function GridSurfaceGeometry({
  nx,
  ny,
  cells,
  zMin,
  zMax,
  palette,
  step,
  onHoverCell,
}: {
  nx: number;
  ny: number;
  cells: SurfaceCellPoint[];
  zMin: number;
  zMax: number;
  palette: AnyThreeSceneData["colorLegend"]["palette"];
  step: number;
  onHoverCell: (msg: string | null) => void;
}) {
  const { solidGeo, maskedGeo, cellGrid } = React.useMemo(() => {
    const grid: Array<Array<SurfaceCellPoint | undefined>> = Array.from({ length: ny }, () =>
      Array.from({ length: nx }, () => undefined)
    );
    for (const c of cells) {
      if (grid[c.iy]) grid[c.iy]![c.ix] = c;
    }

    const xs = [];
    for (let ix = 0; ix < nx; ix += step) xs.push(ix);
    if (xs[xs.length - 1] !== nx - 1) xs.push(nx - 1);

    const ys = [];
    for (let iy = 0; iy < ny; iy += step) ys.push(iy);
    if (ys[ys.length - 1] !== ny - 1) ys.push(ny - 1);

    const gNx = xs.length;
    const gNy = ys.length;
    const solidPos: number[] = [];
    const solidCol: number[] = [];
    const solidIdx: number[] = [];

    const maskPos: number[] = [];
    const maskIdx: number[] = [];

    const xGrid = (ix: number) => (nx > 1 ? (ix / (nx - 1) - 0.5) * WORLD_SPAN : 0);
    const zGrid = (iy: number) => (ny > 1 ? (iy / (ny - 1) - 0.5) * WORLD_SPAN : 0);
    const zSpan = Math.max(1e-6, zMax - zMin);

    for (let j = 0; j < gNy; j += 1) {
      for (let i = 0; i < gNx; i += 1) {
        const ix = xs[i]!;
        const iy = ys[j]!;
        const c = grid[iy]?.[ix];
        const wx = xGrid(ix);
        const wz = zGrid(iy);
        const wy = c && !c.masked && c.z !== null ? toWorldY(c.z, zMin, zMax) : 0.04;
        solidPos.push(wx, wy, wz);
        const norm = c && !c.masked && c.z !== null ? (c.z - zMin) / zSpan : 0;
        const [r, g, b] = samplePaletteRgb(palette, norm, Boolean(!c || c.masked));
        solidCol.push(r, g, b);
        maskPos.push(wx, 0.03, wz);
      }
    }

    for (let j = 0; j < gNy - 1; j += 1) {
      for (let i = 0; i < gNx - 1; i += 1) {
        const ix0 = xs[i]!;
        const ix1 = xs[i + 1]!;
        const iy0 = ys[j]!;
        const iy1 = ys[j + 1]!;
        const c00 = grid[iy0]?.[ix0];
        const c10 = grid[iy0]?.[ix1];
        const c01 = grid[iy1]?.[ix0];
        const c11 = grid[iy1]?.[ix1];

        const a = j * gNx + i;
        const b = j * gNx + (i + 1);
        const c = (j + 1) * gNx + i;
        const d = (j + 1) * gNx + (i + 1);

        const isValid =
          c00 &&
          !c00.masked &&
          c00.z !== null &&
          c10 &&
          !c10.masked &&
          c10.z !== null &&
          c01 &&
          !c01.masked &&
          c01.z !== null &&
          c11 &&
          !c11.masked &&
          c11.z !== null;

        if (isValid) {
          solidIdx.push(a, c, b, b, c, d);
        } else {
          maskIdx.push(a, c, b, b, c, d);
        }
      }
    }

    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.Float32BufferAttribute(solidPos, 3));
    sGeo.setAttribute("color", new THREE.Float32BufferAttribute(solidCol, 3));
    sGeo.setIndex(solidIdx);
    sGeo.computeVertexNormals();

    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.Float32BufferAttribute(maskPos, 3));
    mGeo.setIndex(maskIdx);

    return { solidGeo: sGeo, maskedGeo: mGeo, cellGrid: grid };
  }, [cells, nx, ny, palette, step, zMax, zMin]);

  React.useEffect(() => {
    return () => {
      solidGeo.dispose();
      maskedGeo.dispose();
    };
  }, [solidGeo, maskedGeo]);

  const handlePointer = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const { x, z } = e.point;
    const fx = Math.max(0, Math.min(1, x / WORLD_SPAN + 0.5));
    const fz = Math.max(0, Math.min(1, z / WORLD_SPAN + 0.5));
    const ix = Math.round(fx * (nx - 1));
    const iy = Math.round(fz * (ny - 1));
    const cell = cellGrid[iy]?.[ix];
    if (!cell) return;
    if (cell.masked || cell.z === null) {
      onHoverCell(`No data (masked: ${cell.obsCount} obs) · X=${cell.x}, Y=${cell.y}`);
    } else {
      onHoverCell(`X=${cell.x} · Y=${cell.y} · Value=${cell.z} (${cell.obsCount} obs)`);
    }
  };

  return (
    <group>
      <mesh
        geometry={solidGeo}
        onPointerMove={handlePointer}
        onPointerOut={() => onHoverCell(null)}
      >
        <meshStandardMaterial
          vertexColors
          side={THREE.DoubleSide}
          roughness={0.42}
          metalness={0.08}
        />
      </mesh>
      {maskedGeo.index && maskedGeo.index.count > 0 ? (
        <mesh
          geometry={maskedGeo}
          onPointerMove={handlePointer}
          onPointerOut={() => onHoverCell(null)}
        >
          <meshBasicMaterial color="#64748b" wireframe transparent opacity={0.35} />
        </mesh>
      ) : null}
    </group>
  );
}

function SceneOverlays({
  scene,
  timeIndex,
  step,
  onHoverCell,
}: {
  scene: AnyThreeSceneData;
  timeIndex: number;
  step: number;
  onHoverCell: (msg: string | null) => void;
}) {
  if (scene.id === "crash-landscape") {
    const tailLen = scene.trajectory60d.length;
    const visibleEnd = Math.max(1, Math.min(tailLen, timeIndex + 1));
    const tailPts = scene.trajectory60d
      .slice(0, visibleEnd)
      .map(
        (pt) =>
          [
            toWorldX(pt.x, scene.axes.x.min, scene.axes.x.max),
            toWorldY(pt.z, scene.axes.z.min, scene.axes.z.max) + 0.14,
            toWorldZ(pt.y, scene.axes.y.min, scene.axes.y.max),
          ] as [number, number, number]
      );
    const headPt = scene.trajectory60d[visibleEnd - 1];

    return (
      <group>
        <GridSurfaceGeometry
          nx={scene.nx}
          ny={scene.ny}
          cells={scene.cells}
          zMin={scene.axes.z.min}
          zMax={scene.axes.z.max}
          palette={scene.colorLegend.palette}
          step={step}
          onHoverCell={onHoverCell}
        />
        {tailPts.length >= 2 ? <Line points={tailPts} color="#38bdf8" lineWidth={3} /> : null}
        {headPt ? (
          <mesh
            position={[
              toWorldX(headPt.x, scene.axes.x.min, scene.axes.x.max),
              toWorldY(headPt.z, scene.axes.z.min, scene.axes.z.max) + 0.2,
              toWorldZ(headPt.y, scene.axes.y.min, scene.axes.y.max),
            ]}
          >
            <sphereGeometry args={[0.18, 16, 16]} />
            <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={1.6} />
          </mesh>
        ) : null}
        {scene.crashDots20pct.map((dot) => (
          <mesh
            key={dot.date}
            position={[
              toWorldX(dot.x, scene.axes.x.min, scene.axes.x.max),
              toWorldY(dot.z, scene.axes.z.min, scene.axes.z.max) + 0.12,
              toWorldZ(dot.y, scene.axes.y.min, scene.axes.y.max),
            ]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverCell(`20%+ Crash Onset ${dot.date} (${dot.maxDropPct}% 3M drop)`);
            }}
          >
            <sphereGeometry args={[0.1, 10, 10]} />
            <meshStandardMaterial color="#f59e0b" emissive="#f59e0b" emissiveIntensity={0.6} />
          </mesh>
        ))}
      </group>
    );
  }

  if (scene.id === "iv-surface") {
    return (
      <group>
        <GridSurfaceGeometry
          nx={scene.nx}
          ny={scene.ny}
          cells={scene.cells}
          zMin={scene.axes.z.min}
          zMax={scene.axes.z.max}
          palette={scene.colorLegend.palette}
          step={step}
          onHoverCell={onHoverCell}
        />
        {scene.marketPoints.slice(0, 160).map((pt, i) => (
          <mesh
            key={`${pt.strike}-${pt.dte}-${i}`}
            position={[
              toWorldX(pt.logMoneyness, scene.axes.x.min, scene.axes.x.max),
              toWorldY(pt.ivPct, scene.axes.z.min, scene.axes.z.max) + 0.08,
              toWorldZ(pt.dte, scene.axes.y.min, scene.axes.y.max),
            ]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverCell(
                `${pt.optionType.toUpperCase()} Strike $${pt.strike} (${pt.dte}d) · IV ${pt.ivPct}% (OI ${pt.openInterest})`
              );
            }}
          >
            <sphereGeometry args={[0.075, 8, 8]} />
            <meshStandardMaterial
              color={pt.optionType === "put" ? "#fb7185" : "#22d3ee"}
              emissive={pt.optionType === "put" ? "#fb7185" : "#22d3ee"}
              emissiveIntensity={0.7}
            />
          </mesh>
        ))}
      </group>
    );
  }

  if (scene.id === "yield-curve") {
    const activeRowIdx = Math.max(0, Math.min(scene.ny - 1, timeIndex));
    const ribbonPts: Array<[number, number, number]> = [];
    for (let ix = 0; ix < scene.nx; ix += 1) {
      const c = scene.cells.find((cell) => cell.iy === activeRowIdx && cell.ix === ix);
      if (c && c.z !== null) {
        ribbonPts.push([
          scene.nx > 1 ? (ix / (scene.nx - 1) - 0.5) * WORLD_SPAN : 0,
          toWorldY(c.z, scene.axes.z.min, scene.axes.z.max) + 0.1,
          scene.ny > 1 ? (activeRowIdx / (scene.ny - 1) - 0.5) * WORLD_SPAN : 0,
        ]);
      }
    }
    return (
      <group>
        <GridSurfaceGeometry
          nx={scene.nx}
          ny={scene.ny}
          cells={scene.cells}
          zMin={scene.axes.z.min}
          zMax={scene.axes.z.max}
          palette={scene.colorLegend.palette}
          step={1}
          onHoverCell={onHoverCell}
        />
        {ribbonPts.length >= 2 ? <Line points={ribbonPts} color="#facc15" lineWidth={4} /> : null}
        {scene.invertedDateIndices.map((iyInv) => (
          <mesh
            key={`inv-${iyInv}`}
            position={[0, 0.04, scene.ny > 1 ? (iyInv / (scene.ny - 1) - 0.5) * WORLD_SPAN : 0]}
          >
            <boxGeometry args={[WORLD_SPAN, 0.04, 0.08]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.35} />
          </mesh>
        ))}
      </group>
    );
  }

  if (scene.id === "path-cloud") {
    const playIdx = Math.max(0, Math.min(scene.nx - 1, timeIndex));
    const playX = scene.nx > 1 ? (playIdx / (scene.nx - 1) - 0.5) * WORLD_SPAN : 0;
    return (
      <group>
        <GridSurfaceGeometry
          nx={scene.nx}
          ny={scene.ny}
          cells={scene.cells}
          zMin={scene.axes.z.min}
          zMax={scene.axes.z.max}
          palette={scene.colorLegend.palette}
          step={1}
          onHoverCell={onHoverCell}
        />
        {scene.touchPlanesPct.map((lvl) => (
          <mesh
            key={`touch-${lvl}`}
            position={[0, WORLD_HEIGHT * 0.45, toWorldZ(lvl, scene.axes.y.min, scene.axes.y.max)]}
          >
            <boxGeometry args={[WORLD_SPAN, WORLD_HEIGHT * 0.9, 0.03]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.18} />
          </mesh>
        ))}
        <mesh position={[playX, WORLD_HEIGHT * 0.48, 0]}>
          <boxGeometry args={[0.06, WORLD_HEIGHT * 0.96, WORLD_SPAN]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.3} />
        </mesh>
      </group>
    );
  }

  if (scene.id === "market-coupling") {
    const fIdx = Math.max(0, Math.min(scene.frames.length - 1, timeIndex));
    const frame = scene.frames[fIdx];
    const n = scene.sectors.length;
    if (!frame || n === 0) return null;
    const cellSpacing = WORLD_SPAN / Math.max(1, n);

    return (
      <group>
        {frame.matrix.flatMap((row, r) =>
          row.map((val, c) => {
            const x = (r / Math.max(1, n - 1) - 0.5) * (WORLD_SPAN - cellSpacing);
            const z = (c / Math.max(1, n - 1) - 0.5) * (WORLD_SPAN - cellSpacing);
            const barH = Math.max(0.08, ((val + 1) / 2) * WORLD_HEIGHT * 0.9);
            const [cr, cg, cb] = samplePaletteRgb("diverging", (val + 1) / 2);
            const hex = new THREE.Color(cr, cg, cb);
            return (
              <mesh
                key={`${r}-${c}`}
                position={[x, barH / 2, z]}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  onHoverCell(
                    `${scene.sectors[r]?.ticker} vs ${scene.sectors[c]?.ticker}: correlation ${val.toFixed(2)}`
                  );
                }}
              >
                <boxGeometry args={[cellSpacing * 0.72, barH, cellSpacing * 0.72]} />
                <meshStandardMaterial color={hex} roughness={0.35} />
              </mesh>
            );
          })
        )}
      </group>
    );
  }

  if (scene.id === "phase-space") {
    const maxPts = Math.max(2, Math.min(scene.points.length, timeIndex + 1));
    const slice = scene.points.slice(0, maxPts);
    const coords = slice.map(
      (p) =>
        [
          toWorldX(p.realizedVol20dPct, scene.axes.x.min, scene.axes.x.max),
          toWorldY(p.drawdownPct, scene.axes.z.min, scene.axes.z.max),
          toWorldZ(p.return20dPct, scene.axes.y.min, scene.axes.y.max),
        ] as [number, number, number]
    );
    const head = coords[coords.length - 1];
    const headData = slice[slice.length - 1];

    return (
      <group>
        {coords.length >= 2 ? <Line points={coords} color="#38bdf8" lineWidth={2.2} /> : null}
        {scene.analogGhostTrails.map((ghost) => {
          const gCoords = ghost.points.map(
            (p) =>
              [
                toWorldX(p.realizedVol20dPct, scene.axes.x.min, scene.axes.x.max),
                toWorldY(p.drawdownPct, scene.axes.z.min, scene.axes.z.max),
                toWorldZ(p.return20dPct, scene.axes.y.min, scene.axes.y.max),
              ] as [number, number, number]
          );
          return gCoords.length >= 2 ? (
            <Line
              key={ghost.label}
              points={gCoords}
              color="#a855f7"
              lineWidth={1.8}
              transparent
              opacity={0.55}
            />
          ) : null;
        })}
        {slice
          .filter((p) => p.isCrashEpisode)
          .filter((_, idx) => idx % 2 === 0)
          .map((p) => (
            <mesh
              key={`ep-${p.date}`}
              position={[
                toWorldX(p.realizedVol20dPct, scene.axes.x.min, scene.axes.x.max),
                toWorldY(p.drawdownPct, scene.axes.z.min, scene.axes.z.max),
                toWorldZ(p.return20dPct, scene.axes.y.min, scene.axes.y.max),
              ]}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHoverCell(
                  `${p.date} (${p.episodeLabel ?? "Crash"}): Vol ${p.realizedVol20dPct}%, Ret ${p.return20dPct}%, DD ${p.drawdownPct}%`
                );
              }}
            >
              <sphereGeometry args={[0.09, 8, 8]} />
              <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={0.65} />
            </mesh>
          ))}
        {head && headData ? (
          <mesh
            position={head}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverCell(
                `${headData.date}: Vol ${headData.realizedVol20dPct}%, Ret ${headData.return20dPct}%, DD ${headData.drawdownPct}%`
              );
            }}
          >
            <sphereGeometry args={[0.18, 16, 16]} />
            <meshStandardMaterial color="#facc15" emissive="#facc15" emissiveIntensity={1.4} />
          </mesh>
        ) : null}
      </group>
    );
  }

  // Scene 7: Option Value Surface with breakeven curve & DTE decay plane
  const decayIdx = Math.max(0, Math.min(scene.ny - 1, timeIndex));
  const decayZ = scene.ny > 1 ? (decayIdx / (scene.ny - 1) - 0.5) * WORLD_SPAN : 0;
  const zeroY = toWorldY(0, scene.axes.z.min, scene.axes.z.max);
  const beCoords = scene.breakevenCurve.map(
    (pt) =>
      [
        toWorldX(pt.price, scene.axes.x.min, scene.axes.x.max),
        zeroY + 0.08,
        toWorldZ(pt.dte, scene.axes.y.min, scene.axes.y.max),
      ] as [number, number, number]
  );

  return (
    <group>
      <GridSurfaceGeometry
        nx={scene.nx}
        ny={scene.ny}
        cells={scene.cells}
        zMin={scene.axes.z.min}
        zMax={scene.axes.z.max}
        palette={scene.colorLegend.palette}
        step={step}
        onHoverCell={onHoverCell}
      />
      <mesh position={[0, zeroY, 0]}>
        <boxGeometry args={[WORLD_SPAN, 0.02, WORLD_SPAN]} />
        <meshBasicMaterial color="#94a3b8" transparent opacity={0.18} />
      </mesh>
      {beCoords.length >= 2 ? <Line points={beCoords} color="#facc15" lineWidth={3.5} /> : null}
      <mesh position={[0, WORLD_HEIGHT * 0.45, decayZ]}>
        <boxGeometry args={[WORLD_SPAN, WORLD_HEIGHT * 0.9, 0.04]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.22} />
      </mesh>
    </group>
  );
}

export default function ThreeSceneViewport({
  scene,
  defaultForce2d = false,
}: ThreeSceneViewportProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const controlsRef = React.useRef<React.ComponentRef<typeof OrbitControls> | null>(null);
  const captureFnRef = React.useRef<(() => string | null) | null>(null);

  const [webglReady] = React.useState<boolean>(() => detectWebGLSupport());
  const [force2d, setForce2d] = React.useState(defaultForce2d);
  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );
  const [isVisibleOnScreen, setIsVisibleOnScreen] = React.useState(true);
  const [isTabActive, setIsTabActive] = React.useState(true);
  const [playing, setPlaying] = React.useState(false);
  const [autoRotate, setAutoRotate] = React.useState(false);
  const [preset, setPreset] = React.useState<CameraPreset>("default");
  const [presetTrigger, setPresetTrigger] = React.useState(0);
  const [lowResMode, setLowResMode] = React.useState(false);
  const [hoverText, setHoverText] = React.useState<string | null>(null);

  const maxSliderSteps = React.useMemo(() => {
    if (scene.id === "crash-landscape") return Math.max(0, scene.trajectory60d.length - 1);
    if (scene.id === "iv-surface") return Math.max(0, scene.historyFrames.length - 1);
    if (scene.id === "yield-curve") return Math.max(0, scene.ny - 1);
    if (scene.id === "path-cloud") return Math.max(0, scene.nx - 1);
    if (scene.id === "market-coupling") return Math.max(0, scene.frames.length - 1);
    if (scene.id === "phase-space") return Math.max(0, scene.points.length - 1);
    if (scene.id === "option-surface") return Math.max(0, scene.ny - 1);
    return 0;
  }, [scene]);

  const [timeSelection, setTimeSelection] = React.useState<{
    sceneId: string;
    maxSteps: number;
    idx: number;
  }>({
    sceneId: scene.id,
    maxSteps: maxSliderSteps,
    idx: maxSliderSteps,
  });
  const timeIndex =
    timeSelection.sceneId === scene.id && timeSelection.maxSteps === maxSliderSteps
      ? Math.max(0, Math.min(maxSliderSteps, timeSelection.idx))
      : maxSliderSteps;

  // Pause animation off-screen or when browser tab is hidden (AGENTS.md 3D rules)
  React.useEffect(() => {
    const el = containerRef.current;
    const obs =
      el && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              setIsVisibleOnScreen(Boolean(entry?.isIntersecting));
            },
            { threshold: 0.05 }
          )
        : null;
    if (obs && el) obs.observe(el);

    const onVis = () => {
      setIsTabActive(document.visibilityState !== "hidden");
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      obs?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Playback timer
  React.useEffect(() => {
    if (!playing || reducedMotion || !isVisibleOnScreen || !isTabActive || maxSliderSteps <= 0) {
      return undefined;
    }
    const id = window.setInterval(() => {
      setTimeSelection((prev) => {
        const currentIdx =
          prev.sceneId === scene.id && prev.maxSteps === maxSliderSteps ? prev.idx : maxSliderSteps;
        return {
          sceneId: scene.id,
          maxSteps: maxSliderSteps,
          idx: currentIdx >= maxSliderSteps ? 0 : currentIdx + 1,
        };
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [playing, reducedMotion, isVisibleOnScreen, isTabActive, maxSliderSteps, scene.id]);

  const handleSavePng = () => {
    const dataUrl = captureFnRef.current?.();
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${scene.id}-${scene.asOfDate}.png`;
    a.click();
  };

  const timeLabel = React.useMemo(() => {
    const defaultAsOf = scene.asOfDate;
    if (scene.id === "crash-landscape") return scene.trajectory60d[timeIndex]?.date ?? defaultAsOf;
    if (scene.id === "iv-surface") return scene.historyFrames[timeIndex]?.asOfDate ?? defaultAsOf;
    if (scene.id === "yield-curve") return scene.dates[timeIndex] ?? defaultAsOf;
    if (scene.id === "path-cloud") return `+${scene.days[timeIndex] ?? 252} trading days`;
    if (scene.id === "market-coupling") return scene.frames[timeIndex]?.asOfDate ?? defaultAsOf;
    if (scene.id === "phase-space") return scene.points[timeIndex]?.date ?? defaultAsOf;
    if (scene.id === "option-surface") return `${scene.yValues[timeIndex] ?? 0} days to expiry`;
    return defaultAsOf;
  }, [scene, timeIndex]);

  const show2dFallback = force2d || webglReady === false;
  const isAnimating = (playing || autoRotate) && !reducedMotion && isVisibleOnScreen && isTabActive;
  const fallbackReason =
    webglReady === false
      ? "WebGL is unavailable in this browser context — showing interactive 2D chart fallback."
      : force2d
        ? "Interactive 2D chart view selected."
        : undefined;

  return (
    <div ref={containerRef} className="space-y-4">
      {/* Screen-reader semantic summary (SPEC 2.20) */}
      <p className="sr-only" aria-live="polite">
        {scene.screenReaderSummary}
      </p>

      {/* Toolbar: Camera presets, Play/Pause, Auto-rotate, 2D toggle, Save PNG */}
      <div className="border-border/80 bg-muted/25 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {!reducedMotion && maxSliderSteps > 0 ? (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              data-testid="scene-play-btn"
              className="border-border bg-background hover:bg-muted inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : "Play"}
            </button>
          ) : null}

          {!show2dFallback ? (
            <>
              {!reducedMotion ? (
                <button
                  type="button"
                  onClick={() => setAutoRotate((r) => !r)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium ${
                    autoRotate
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-background hover:bg-muted"
                  }`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Auto-rotate
                </button>
              ) : null}
              {(["front", "top", "side"] as const).map((cam) => (
                <button
                  key={cam}
                  type="button"
                  onClick={() => {
                    setPreset(cam);
                    setPresetTrigger((n) => n + 1);
                  }}
                  className="border-border bg-background hover:bg-muted rounded-md border px-2.5 py-1 text-[13px] font-medium capitalize"
                >
                  {cam}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPreset("default");
                  setPresetTrigger((n) => n + 1);
                }}
                className="border-border bg-background hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[13px] font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset view
              </button>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lowResMode ? (
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[12px] font-medium text-amber-800 dark:text-amber-200">
              Auto half-resolution (&lt;30 fps safeguard)
            </span>
          ) : null}
          {!show2dFallback ? (
            <button
              type="button"
              onClick={handleSavePng}
              className="border-border bg-background hover:bg-muted inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium"
            >
              <Camera className="h-3.5 w-3.5" />
              Save PNG
            </button>
          ) : null}
          <button
            type="button"
            data-testid="toggle-2d-fallback-btn"
            onClick={() => setForce2d((v) => !v)}
            className="border-border bg-background hover:bg-muted inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium"
          >
            <Eye className="h-3.5 w-3.5" />
            {show2dFallback ? "Try 3D WebGL View" : "2D Heatmap Fallback"}
          </button>
        </div>
      </div>

      {/* Main Canvas or Automatic 2D Heatmap Fallback */}
      {show2dFallback ? (
        <Scene2DFallback scene={scene} timeIndex={timeIndex} reasonBanner={fallbackReason} />
      ) : (
        <div className="border-border relative h-[430px] w-full overflow-hidden rounded-xl border bg-slate-950">
          <WebGLErrorBoundary
            fallback={
              <div className="p-4">
                <Scene2DFallback
                  scene={scene}
                  timeIndex={timeIndex}
                  reasonBanner="WebGL context unavailable — showing interactive 2D chart fallback."
                />
              </div>
            }
          >
            <Canvas
              frameloop={isAnimating ? "always" : "demand"}
              dpr={[1, 1.75]}
              gl={{ preserveDrawingBuffer: true, antialias: true }}
              camera={{ position: [7.5, 6.2, 8.2], fov: 44, near: 0.1, far: 100 }}
            >
              <color attach="background" args={["#090f1d"]} />
              <ambientLight intensity={0.85} />
              <directionalLight position={[10, 14, 8]} intensity={1.15} />
              <gridHelper args={[WORLD_SPAN, 10, "#334155", "#1e293b"]} position={[0, 0, 0]} />
              <FpsMonitorAndCamera
                preset={preset}
                presetTrigger={presetTrigger}
                autoRotate={autoRotate && !reducedMotion && isVisibleOnScreen && isTabActive}
                controlsRef={controlsRef}
                onLowFps={() => setLowResMode(true)}
                onRegisterCanvasCapture={(fn) => {
                  captureFnRef.current = fn;
                }}
              />
              <SceneOverlays
                scene={scene}
                timeIndex={timeIndex}
                step={lowResMode ? 2 : 1}
                onHoverCell={setHoverText}
              />
            </Canvas>
          </WebGLErrorBoundary>

          {/* Raycast Hover HUD Overlay */}
          <div className="pointer-events-none absolute top-3 left-3 max-w-[90%] rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-[13px] text-slate-100 shadow-lg">
            {hoverText ?? "Drag to orbit, scroll to zoom, or hover the surface for exact readouts."}
          </div>
        </div>
      )}

      {/* Time / Decay Slider whenever timeSteps > 0 */}
      {maxSliderSteps > 0 ? (
        <div className="border-border/70 bg-muted/20 grid grid-cols-1 gap-2 rounded-lg border px-4 py-3 sm:grid-cols-[200px_minmax(0,1fr)_auto] sm:items-center">
          <span className="text-foreground text-[14px] font-medium">
            {scene.id === "option-surface" ? "Time Decay Scrubber" : "Time Slider"}
          </span>
          <input
            type="range"
            min={0}
            max={maxSliderSteps}
            step={1}
            value={timeIndex}
            aria-label="Scene time dimension slider"
            onChange={(e) => {
              setPlaying(false);
              setTimeSelection({
                sceneId: scene.id,
                maxSteps: maxSliderSteps,
                idx: Number(e.target.value),
              });
            }}
            className="accent-primary w-full"
          />
          <span className="text-foreground text-[13px] font-semibold tabular-nums">
            {timeLabel}
          </span>
        </div>
      ) : null}

      {/* Axis Legend + Color Legend (SPEC 2.20) */}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <div className="border-border/80 bg-muted/20 rounded-lg border p-3.5 text-[13px]">
          <div className="text-foreground mb-1.5 font-semibold">Axes & Units</div>
          <div className="space-y-1 text-slate-700 dark:text-slate-300">
            <div>
              <strong>X:</strong> {scene.axes.x.label} ({scene.axes.x.min} to {scene.axes.x.max}{" "}
              {scene.axes.x.unit})
            </div>
            <div>
              <strong>Y (Depth):</strong> {scene.axes.y.label} ({scene.axes.y.min} to{" "}
              {scene.axes.y.max} {scene.axes.y.unit})
            </div>
            <div>
              <strong>Z (Height):</strong> {scene.axes.z.label} ({scene.axes.z.min} to{" "}
              {scene.axes.z.max} {scene.axes.z.unit})
            </div>
          </div>
        </div>

        <div className="border-border/80 bg-muted/20 rounded-lg border p-3.5 text-[13px]">
          <div className="text-foreground mb-1.5 font-semibold">Color Scale Legend</div>
          <div
            className="h-3 w-full rounded"
            style={{
              background: `linear-gradient(90deg, ${rgbToCss(samplePaletteRgb(scene.colorLegend.palette, 0))}, ${rgbToCss(samplePaletteRgb(scene.colorLegend.palette, 0.5))}, ${rgbToCss(samplePaletteRgb(scene.colorLegend.palette, 1))})`,
            }}
          />
          <div className="mt-1.5 flex items-center justify-between text-[12px] font-medium text-slate-700 tabular-nums dark:text-slate-300">
            <span>{scene.colorLegend.lowLabel}</span>
            <span>{scene.colorLegend.midLabel}</span>
            <span>{scene.colorLegend.highLabel}</span>
          </div>
          {scene.colorLegend.maskedLabel ? (
            <div className="mt-1.5 flex items-center gap-2 text-[12px] text-slate-700 dark:text-slate-300">
              <span className="inline-block h-3 w-3 rounded-xs border border-slate-500 bg-slate-500/40" />
              <span>Hatched wireframe: {scene.colorLegend.maskedLabel}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
