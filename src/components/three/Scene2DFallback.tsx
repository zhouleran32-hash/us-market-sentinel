"use client";

import { useState } from "react";
import { rgbToCss, samplePaletteRgb } from "@/components/three/color-utils";
import type { AnyThreeSceneData, SurfaceCellPoint } from "@/lib/three/types";

interface Scene2DFallbackProps {
  scene: AnyThreeSceneData;
  timeIndex: number;
  reasonBanner?: string;
}

export function Scene2DFallback({ scene, timeIndex, reasonBanner }: Scene2DFallbackProps) {
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const zMin = scene.axes.z.min;
  const zMax = Math.max(zMin + 1e-4, scene.axes.z.max);
  const zSpan = Math.max(1e-4, zMax - zMin);

  const renderNotice = reasonBanner ? (
    <div
      role="status"
      data-testid="webgl-fallback-notice"
      className="mb-4 rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-[14px] text-slate-900 dark:text-slate-100"
    >
      {reasonBanner}
    </div>
  ) : null;

  if (scene.id === "market-coupling") {
    const frameIdx = Math.max(0, Math.min(scene.frames.length - 1, timeIndex));
    const frame = scene.frames[frameIdx];
    const n = scene.sectors.length;
    if (!frame || n === 0) {
      return (
        <div>
          {renderNotice}
          <div className="border-border/70 rounded-lg border p-6 text-center text-[14px] text-slate-700 dark:text-slate-300">
            Insufficient sector ETF history to plot the 2D coupling heatmap.
          </div>
        </div>
      );
    }

    return (
      <div>
        {renderNotice}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px]">
          <span className="text-foreground font-semibold">
            2D Correlation Matrix ({frame.asOfDate}) · Absorption Ratio{" "}
            {frame.absorptionRatioPct.toFixed(1)}%
          </span>
          <span className="text-[13px] text-slate-700 dark:text-slate-300">
            {hoverInfo ?? "Hover any cell to inspect exact pairwise correlation."}
          </span>
        </div>
        <div className="overflow-x-auto">
          <div
            className="border-border/70 bg-muted/20 inline-grid gap-0.5 rounded-lg border p-2"
            style={{ gridTemplateColumns: `56px repeat(${n}, minmax(34px, 1fr))` }}
          >
            <div />
            {scene.sectors.map((s) => (
              <div
                key={`h-${s.ticker}`}
                className="text-center font-mono text-[11px] font-semibold"
              >
                {s.ticker}
              </div>
            ))}
            {scene.sectors.map((rowSec, r) => (
              <div key={`row-${rowSec.ticker}`} className="contents">
                <div className="flex items-center font-mono text-[11px] font-semibold">
                  {rowSec.ticker}
                </div>
                {scene.sectors.map((colSec, c) => {
                  const val = frame.matrix[r]?.[c] ?? 0;
                  const norm = (val + 1) / 2;
                  const bg = rgbToCss(samplePaletteRgb("diverging", norm));
                  return (
                    <button
                      type="button"
                      key={`${rowSec.ticker}-${colSec.ticker}`}
                      onMouseEnter={() =>
                        setHoverInfo(
                          `${rowSec.ticker} vs ${colSec.ticker}: correlation ${val.toFixed(2)}`
                        )
                      }
                      className="hover:ring-foreground flex h-8 items-center justify-center rounded-xs text-[11px] font-semibold text-slate-950 tabular-nums transition hover:ring-2"
                      style={{ backgroundColor: bg }}
                    >
                      {val.toFixed(2)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (scene.id === "phase-space") {
    const clampedCount = Math.max(2, Math.min(scene.points.length, timeIndex + 1));
    const visible = scene.points.slice(0, clampedCount);
    const width = 680;
    const height = 340;
    const pad = 42;
    const xSpan = Math.max(1, scene.axes.x.max - scene.axes.x.min);
    const ySpan = Math.max(1, scene.axes.y.max - scene.axes.y.min);
    const mapX = (x: number) => pad + ((x - scene.axes.x.min) / xSpan) * (width - 2 * pad);
    const mapY = (y: number) =>
      height - pad - ((y - scene.axes.y.min) / ySpan) * (height - 2 * pad);
    const polyline = visible
      .map((p) => `${mapX(p.realizedVol20dPct).toFixed(1)},${mapY(p.return20dPct).toFixed(1)}`)
      .join(" ");
    const latest = visible[visible.length - 1];

    return (
      <div>
        {renderNotice}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px]">
          <span className="font-semibold">2D Phase Projection (20d Volatility vs 20d Return)</span>
          <span className="text-[13px] text-slate-700 dark:text-slate-300">
            {hoverInfo ??
              (latest
                ? `Playhead ${latest.date}: Vol ${latest.realizedVol20dPct}%, Ret ${latest.return20dPct}%, DD ${latest.drawdownPct}%`
                : "Hover points to inspect state.")}
          </span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="border-border/70 bg-muted/15 h-[340px] w-full rounded-lg border"
        >
          <line
            x1={pad}
            y1={mapY(0)}
            x2={width - pad}
            y2={mapY(0)}
            stroke="currentColor"
            strokeOpacity={0.25}
            strokeDasharray="4 4"
          />
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth={1.6}
            strokeOpacity={0.65}
            points={polyline}
          />
          {visible
            .filter(
              (_, i) =>
                i % Math.max(1, Math.floor(visible.length / 260)) === 0 || i === visible.length - 1
            )
            .map((p) => {
              const cx = mapX(p.realizedVol20dPct);
              const cy = mapY(p.return20dPct);
              const fill = p.isCrashEpisode ? "#ef4444" : "#38bdf8";
              return (
                <circle
                  key={p.date}
                  cx={cx}
                  cy={cy}
                  r={p === latest ? 6 : p.isCrashEpisode ? 3.2 : 2.2}
                  fill={fill}
                  onMouseEnter={() =>
                    setHoverInfo(
                      `${p.date}: Vol ${p.realizedVol20dPct}%, Return ${p.return20dPct}%, Drawdown ${p.drawdownPct}%`
                    )
                  }
                />
              );
            })}
          <text x={width / 2} y={height - 8} textAnchor="middle" fill="currentColor" fontSize="12">
            {scene.axes.x.label} ({scene.axes.x.unit})
          </text>
          <text
            x={14}
            y={height / 2}
            textAnchor="middle"
            fill="currentColor"
            fontSize="12"
            transform={`rotate(-90 14 ${height / 2})`}
          >
            {scene.axes.y.label} ({scene.axes.y.unit})
          </text>
        </svg>
      </div>
    );
  }

  // Generic crisp 2D interactive heatmap fallback for Scenes 1, 2, 3, 4, 7
  const cells = scene.cells;
  const nx = scene.nx;
  const ny = scene.ny;
  if (cells.length === 0 || nx <= 0 || ny <= 0) {
    return (
      <div>
        {renderNotice}
        <div className="border-border/70 rounded-lg border p-6 text-center text-[14px] text-slate-700 dark:text-slate-300">
          Not enough aligned data points for 2D heatmap fallback.
        </div>
      </div>
    );
  }

  const width = 680;
  const height = 340;
  const padL = 62;
  const padR = 20;
  const padT = 18;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const cellW = plotW / nx;
  const cellH = plotH / ny;

  const formatCellTip = (c: SurfaceCellPoint) => {
    if (c.masked || c.z === null) {
      return `No data (${c.obsCount} obs, masked below threshold) at X=${c.x}, Y=${c.y}`;
    }
    return `X=${c.x} ${scene.axes.x.unit} · Y=${c.y} ${scene.axes.y.unit} · Value=${c.z} ${scene.axes.z.unit} (${c.obsCount} obs)`;
  };

  return (
    <div>
      {renderNotice}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px]">
        <span className="text-foreground font-semibold">2D Interactive Heatmap Projection</span>
        <span className="text-[13px] text-slate-700 dark:text-slate-300">
          {hoverInfo ?? "Hover any cell to inspect exact values and observation counts."}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="border-border/70 bg-muted/15 h-[340px] w-full rounded-lg border"
      >
        <defs>
          <pattern
            id="maskedHatch"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="#94a3b8"
              strokeOpacity={0.35}
              strokeWidth="2"
            />
          </pattern>
        </defs>
        {cells.map((c) => {
          const rx = padL + c.ix * cellW;
          const ry = padT + (ny - 1 - c.iy) * cellH;
          const t = c.z !== null ? (c.z - zMin) / zSpan : 0;
          const fill =
            c.masked || c.z === null
              ? "url(#maskedHatch)"
              : rgbToCss(samplePaletteRgb(scene.colorLegend.palette, t, false), 0.9);
          return (
            <rect
              key={`${c.ix}-${c.iy}`}
              x={rx}
              y={ry}
              width={cellW + 0.4}
              height={cellH + 0.4}
              fill={fill}
              stroke="rgba(15,23,42,0.12)"
              strokeWidth={0.4}
              onMouseEnter={() => setHoverInfo(formatCellTip(c))}
            />
          );
        })}
        {/* Playhead line on Scenes with time axis */}
        {scene.id === "yield-curve" && scene.ny > 1 ? (
          <line
            x1={padL}
            x2={padL + plotW}
            y1={padT + (ny - 1 - Math.min(ny - 1, timeIndex)) * cellH + cellH / 2}
            y2={padT + (ny - 1 - Math.min(ny - 1, timeIndex)) * cellH + cellH / 2}
            stroke="#facc15"
            strokeWidth={2.5}
          />
        ) : null}
        <text
          x={padL + plotW / 2}
          y={height - 10}
          textAnchor="middle"
          fill="currentColor"
          fontSize="12"
        >
          {scene.axes.x.label} ({scene.axes.x.min} to {scene.axes.x.max} {scene.axes.x.unit})
        </text>
        <text
          x={16}
          y={padT + plotH / 2}
          textAnchor="middle"
          fill="currentColor"
          fontSize="12"
          transform={`rotate(-90 16 ${padT + plotH / 2})`}
        >
          {scene.axes.y.label} ({scene.axes.y.unit})
        </text>
      </svg>
    </div>
  );
}
