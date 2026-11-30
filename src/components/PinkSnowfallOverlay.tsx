import React, { useMemo } from 'react';

interface PinkSnowfallOverlayProps {
  enabled: boolean;
  isChristmas?: boolean;
}

interface FlakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  fallDurationSec: number;
  swayDurationSec: number;
  delaySec: number;
  opacity: number;
  kind: 'crystal' | 'petal_dot';
  colorHex: string;
}

function deterministicUnit(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

const NORMAL_PASTEL_PINKS = ['#F9A8D4', '#FBCFE8', '#F48FB1', '#FCE7F3'];
const CHRISTMAS_PASTEL_PINKS = ['#F472B6', '#F9A8D4', '#FB7185', '#FBCFE8', '#FDA4AF'];

export const PinkSnowfallOverlay: React.FC<PinkSnowfallOverlayProps> = ({
  enabled,
  isChristmas = false,
}) => {
  const flakes = useMemo<FlakeSpec[]>(() => {
    const count = isChristmas ? 44 : 20;
    const palette = isChristmas ? CHRISTMAS_PASTEL_PINKS : NORMAL_PASTEL_PINKS;
    return Array.from({ length: count }, (_, idx) => {
      const r1 = deterministicUnit(idx + 1);
      const r2 = deterministicUnit(idx + 101);
      const r3 = deterministicUnit(idx + 211);
      const r4 = deterministicUnit(idx + 317);
      const r5 = deterministicUnit(idx + 409);

      const leftPct = Math.round(r1 * 98 * 10) / 10;
      const sizePx = isChristmas
        ? Math.round((11 + r2 * 13) * 10) / 10
        : Math.round((9 + r2 * 9) * 10) / 10;
      const fallDurationSec = isChristmas
        ? Math.round((8.5 + r3 * 6.5) * 10) / 10
        : Math.round((11.5 + r3 * 7.5) * 10) / 10;
      const swayDurationSec = Math.round((3.4 + r4 * 2.8) * 10) / 10;
      const delaySec = -Math.round(r5 * fallDurationSec * 10) / 10;
      const opacity = isChristmas
        ? Math.round((0.52 + r4 * 0.36) * 100) / 100
        : Math.round((0.28 + r4 * 0.28) * 100) / 100;
      const kind: FlakeSpec['kind'] = idx % 3 === 0 ? 'petal_dot' : 'crystal';
      const colorHex = palette[idx % palette.length];

      return {
        id: idx,
        leftPct,
        sizePx,
        fallDurationSec,
        swayDurationSec,
        delaySec,
        opacity,
        kind,
        colorHex,
      };
    });
  }, [isChristmas]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="no-print fixed inset-0 pointer-events-none z-40 overflow-hidden select-none"
    >
      {flakes.map((flake) => (
        <div
          key={flake.id}
          className="pink-snow-fall absolute top-0"
          style={{
            left: `${flake.leftPct}%`,
            animationDuration: `${flake.fallDurationSec}s`,
            animationDelay: `${flake.delaySec}s`,
          }}
        >
          <div
            className="pink-snow-sway"
            style={{
              animationDuration: `${flake.swayDurationSec}s`,
              animationDelay: `${flake.delaySec / 2}s`,
              opacity: flake.opacity,
              filter: isChristmas
                ? 'drop-shadow(0 0 6px rgba(244, 114, 182, 0.55))'
                : 'drop-shadow(0 0 3px rgba(249, 168, 212, 0.35))',
            }}
          >
            {flake.kind === 'crystal' ? (
              <svg
                width={flake.sizePx}
                height={flake.sizePx}
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <g
                  stroke={flake.colorHex}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="12" y1="2" x2="12" y2="22" />
                  <line x1="3.34" y1="7" x2="20.66" y2="17" />
                  <line x1="20.66" y1="7" x2="3.34" y2="17" />
                  <polyline points="9,4.5 12,7 15,4.5" />
                  <polyline points="9,19.5 12,17 15,19.5" />
                  <circle cx="12" cy="12" r="2.2" fill="#FFF5F9" />
                </g>
              </svg>
            ) : (
              <span
                className="block rounded-full"
                style={{
                  width: `${Math.max(5, flake.sizePx * 0.52)}px`,
                  height: `${Math.max(5, flake.sizePx * 0.52)}px`,
                  backgroundColor: flake.colorHex,
                  boxShadow: isChristmas
                    ? `0 0 8px ${flake.colorHex}`
                    : `0 0 4px ${flake.colorHex}`,
                }}
              />
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
