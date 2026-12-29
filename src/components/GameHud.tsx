import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Moon,
  RotateCcw,
  Settings,
  Star,
  Sun,
  Sunset,
  Tornado,
  Volume2,
  VolumeX,
  Wind,
  Zap,
  Crosshair,
} from 'lucide-react';
import type { BuildingRadarRect, GameSettings, HudSnapshot, TimeOfDay } from '../game/types';
import { SettingsModal } from './SettingsModal';
import { TouchControls } from './TouchControls';

const RADAR_SIZE = 124;
const RADAR_SCALE = 0.34;
const ROAD_AXIS = [-90, -30, 30, 90] as const;

const RadarStaticLayer = React.memo<{ buildingRects: BuildingRadarRect[] }>(
  ({ buildingRects }) => (
    <>
      <rect
        x={RADAR_SIZE / 2 - 112 * RADAR_SCALE}
        y={RADAR_SIZE / 2 - 112 * RADAR_SCALE}
        width={(112 + 146) * RADAR_SCALE}
        height={(112 + 140) * RADAR_SCALE}
        fill="#d9bc86"
        rx="4"
      />
      <rect
        x={RADAR_SIZE / 2 - 112 * RADAR_SCALE}
        y={RADAR_SIZE / 2 - 112 * RADAR_SCALE}
        width={224 * RADAR_SCALE}
        height={224 * RADAR_SCALE}
        fill="#2d3444"
      />
      <rect
        x={RADAR_SIZE / 2 + 112 * RADAR_SCALE}
        y={RADAR_SIZE / 2 - 5 * RADAR_SCALE}
        width={76 * RADAR_SCALE}
        height={10 * RADAR_SCALE}
        fill="#9c7852"
      />
      {ROAD_AXIS.map((rc) => (
        <g key={rc}>
          <rect
            x={RADAR_SIZE / 2 + (rc - 5) * RADAR_SCALE}
            y={RADAR_SIZE / 2 - 110 * RADAR_SCALE}
            width={10 * RADAR_SCALE}
            height={220 * RADAR_SCALE}
            fill="#1b202b"
          />
          <rect
            x={RADAR_SIZE / 2 - 110 * RADAR_SCALE}
            y={RADAR_SIZE / 2 + (rc - 5) * RADAR_SCALE}
            width={220 * RADAR_SCALE}
            height={10 * RADAR_SCALE}
            fill="#1b202b"
          />
        </g>
      ))}
      {buildingRects.map((b, i) => (
        <rect
          key={i}
          x={RADAR_SIZE / 2 + (b.x - b.w / 2) * RADAR_SCALE}
          y={RADAR_SIZE / 2 + (b.z - b.d / 2) * RADAR_SCALE}
          width={Math.max(2, b.w * RADAR_SCALE)}
          height={Math.max(2, b.d * RADAR_SCALE)}
          fill={b.intact ? '#899bb8' : '#3a2b2e'}
        />
      ))}
    </>
  ),
);

interface GameHudProps {
  hud: HudSnapshot;
  settings: GameSettings;
  onStart: () => void;
  onRespawn: () => void;
  onRebuildCity: () => void;
  onToggleMute: () => void;
  onLockPointer: () => void;
  onToggleFlight: () => void;
  onShockwave: () => void;
  onWhirlwind: () => void;
  onGrab: () => void;
  onVirtualMove: (x: number, y: number) => void;
  onVirtualAction: (action: 'ascend' | 'descend' | 'boost' | 'laser' | 'freeze', active: boolean) => void;
  onCycleTimeOfDay: () => void;
  onSelectTimeOfDay: (mode: TimeOfDay) => void;
  onChangeSettings: (next: GameSettings) => void;
  onResetSettings: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  settings,
  onStart,
  onRespawn,
  onRebuildCity,
  onToggleMute,
  onLockPointer,
  onToggleFlight,
  onShockwave,
  onWhirlwind,
  onGrab,
  onVirtualMove,
  onVirtualAction,
  onCycleTimeOfDay,
  onSelectTimeOfDay,
  onChangeSettings,
  onResetSettings,
}) => {
  const [controlsOpen, setControlsOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isTouchViewport, setIsTouchViewport] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      window.innerWidth < 768
    );
  });

  const openSettings = () => {
    document.exitPointerLock?.();
    setSettingsOpen(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') {
        setControlsOpen((prev) => !prev);
      }
    };
    const updateInputMode = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      setIsTouchViewport(coarse || window.innerWidth < 768);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateInputMode);
    const mq = window.matchMedia?.('(pointer: coarse)');
    mq?.addEventListener?.('change', updateInputMode);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateInputMode);
      mq?.removeEventListener?.('change', updateInputMode);
    };
  }, []);

  // --- Title Screen over live 3D Golden-Hour City Flyover ---
  if (hud.phase === 'title') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between overflow-y-auto safe-area-title">
        <div
          className="fixed inset-0 -z-10"
          style={{
            background:
              'linear-gradient(to top, rgba(12,14,24,0.74) 0%, rgba(12,14,24,0.14) 45%, rgba(12,14,24,0.36) 100%)',
          }}
        />
        <div className="flex shrink-0 items-center justify-between gap-3">
          <span className="font-display text-base font-bold tracking-wider text-white whitespace-nowrap sm:text-lg">
            Vice Titan
          </span>
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={openSettings}
              aria-label="Open settings"
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/20 bg-[#101420]/75 px-3 text-xs font-medium text-white transition-colors hover:bg-[#1a2034] whitespace-nowrap"
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Settings</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/20 bg-[#101420]/75 text-white transition-colors hover:bg-[#1a2034]"
            >
              {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="mt-auto max-w-xl pt-6">
          <h1
            className="font-display font-bold leading-tight tracking-tight text-white"
            style={{
              fontSize: 'clamp(2.4rem, 9vw, 4.75rem)',
              textWrap: 'balance',
              textShadow: '0 4px 28px rgba(0,0,0,0.45)',
            }}
          >
            Vice Titan
          </h1>
          <p className="title-hero-desc mt-2.5 max-w-md text-sm leading-relaxed text-white/90 sm:mt-3 sm:text-base md:text-lg">
            Soar above a sun-drenched coastal skyline. Slice through towers with heat vision, hurl traffic into the surf, and outrun a five-star response.
          </p>
          <div className="pointer-events-auto mt-5 flex flex-wrap items-center gap-3 sm:mt-7 sm:gap-4">
            <button
              type="button"
              onClick={onStart}
              className="rounded-lg bg-[#ff5a7e] px-7 py-3 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-[#ff406a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-8 sm:py-3.5"
            >
              Play
            </button>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/80">
              <span className="whitespace-nowrap">{hud.buildingsTotal} Destructible Towers</span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">Ocean Physics</span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">5-Star Pursuit</span>
            </div>
          </div>
          {hud.bestScore > 0 && (
            <div className="mt-3 text-xs text-white/75 tabular-nums sm:mt-4">
              Best Chaos Score: {hud.bestScore.toLocaleString()}
            </div>
          )}
        </div>
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            timeOfDay={hud.timeOfDay}
            onChange={onChangeSettings}
            onReset={onResetSettings}
            onSelectTimeOfDay={onSelectTimeOfDay}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </div>
    );
  }

  // --- Wasted / KO Overlay ---
  if (hud.phase === 'wasted') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c0e18]/72 p-4 sm:p-6">
        <div className="w-full max-w-sm rounded-xl border border-white/15 bg-[#121626]/95 p-6 text-center shadow-2xl sm:p-8">
          <h2 className="font-display text-3xl font-bold tracking-wide text-[#ff5a7e] sm:text-4xl">
            Downed
          </h2>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-white/80 tabular-nums">
            <span>Score {hud.score.toLocaleString()}</span>
            <span aria-hidden="true">·</span>
            <span>Towers {hud.buildingsDestroyed}/{hud.buildingsTotal}</span>
          </div>
          <div className="mt-2 text-xs text-white/60 tabular-nums">
            Vehicles {hud.vehiclesDestroyed} · Units {hud.policeDefeated} · Rank: {hud.rankTitle}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3 sm:mt-7">
            <button
              type="button"
              onClick={onRespawn}
              className="rounded-lg bg-[#ff5a7e] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#ff406a] whitespace-nowrap"
            >
              Respawn
            </button>
            <button
              type="button"
              onClick={() => {
                onRebuildCity();
                onRespawn();
              }}
              className="rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/15 whitespace-nowrap"
            >
              Rebuild City
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Active Gameplay HUD ---
  const hpPct = Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100));
  const enPct = Math.max(0, Math.min(100, (hud.energy / hud.maxEnergy) * 100));

  // Mini-radar coordinate conversion (world [-190..190] -> svg [0..124])
  const radarSize = 124;
  const radarScale = 0.34;
  const toRadar = (wx: number, wz: number) => ({
    x: radarSize / 2 + wx * radarScale,
    y: radarSize / 2 + wz * radarScale,
  });
  const playerR = toRadar(hud.playerX, hud.playerZ);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* Center Aiming Reticle */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className="relative flex h-7 w-7 items-center justify-center transition-transform duration-100"
          style={{ transform: hud.isFiringLaser ? 'scale(1.22)' : 'scale(1)' }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: hud.isFiringLaser
                ? '#ffcf70'
                : hud.isFreezing
                  ? '#7ce8ff'
                  : hud.isGrabbingVehicle
                    ? '#2ec4b6'
                    : 'rgba(255,255,255,0.9)',
              boxShadow: '0 0 6px rgba(0,0,0,0.8)',
            }}
          />
          <span
            className="absolute inset-0 rounded-full border"
            style={{
              borderColor: hud.isFiringLaser
                ? 'rgba(255,90,60,0.95)'
                : hud.isFreezing
                  ? 'rgba(124,232,255,0.95)'
                  : 'rgba(255,255,255,0.45)',
            }}
          />
        </div>
        {(hud.canGrabVehicle || hud.isGrabbingVehicle) && (
          <div className="mt-2 whitespace-nowrap text-center text-[11px] font-medium text-white drop-shadow">
            {hud.isGrabbingVehicle ? 'Click or Q to hurl' : 'Press Q to grab car'}
          </div>
        )}
      </div>

      {/* Top-Left: Vitals, Score, Overcharge & City Challenge */}
      <div className="fixed safe-left-inset safe-top-inset flex w-[min(14rem,46vw)] flex-col gap-1.5 sm:w-56 sm:gap-2">
        <div className="flex flex-col gap-1.5 rounded-lg border border-white/15 bg-[#0f1320]/78 p-2 sm:gap-2 sm:p-3">
          <div className="flex items-baseline justify-between gap-1 text-[11px] sm:text-xs">
            <div className="flex items-baseline gap-1">
              <span className="font-display font-semibold text-white tabular-nums">
                {hud.score.toLocaleString()}
              </span>
              {hud.combo > 1 && (
                <span className="font-display text-[10px] font-bold text-[#ffcf56] tabular-nums sm:text-[11px]">
                  ×{hud.combo}
                </span>
              )}
            </div>
            <span className="hidden text-[11px] text-white/70 tabular-nums sm:inline">
              {hud.buildingsDestroyed}/{hud.buildingsTotal} Towers
            </span>
            <span className="text-[10px] text-white/70 tabular-nums sm:hidden">
              {hud.buildingsDestroyed}/{hud.buildingsTotal}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 text-[9px] text-white/60 sm:text-[10px]">
            <span className="truncate font-medium uppercase tracking-wider text-[#ffcf70]">
              {hud.rankTitle}
            </span>
            {hud.ringsCleared > 0 && (
              <span className="shrink-0 tabular-nums">{hud.ringsCleared} Rings</span>
            )}
          </div>
          {hud.combo > 1 && (
            <div className="h-1 w-full overflow-hidden rounded-sm bg-white/15">
              <div
                className="h-full bg-[#ffcf56] transition-all duration-75"
                style={{ width: `${Math.round(hud.comboTimerPct * 100)}%` }}
              />
            </div>
          )}

          {/* Health Bar */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="w-5 text-[9px] font-medium text-white/70 sm:w-6 sm:text-[10px]">HP</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/15 sm:h-2">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hpPct}%`,
                  backgroundColor: hpPct < 30 ? '#ff4757' : '#2ed573',
                }}
              />
            </div>
          </div>

          {/* Heat Vision Energy Bar */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="w-5 text-[9px] font-medium text-white/70 sm:w-6 sm:text-[10px]">EN</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/15 sm:h-2">
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${enPct}%`,
                  backgroundColor: hud.overchargeTimer > 0
                    ? '#3ef2ff'
                    : hud.isFiringLaser
                      ? '#ff7f50'
                      : '#ffaa30',
                }}
              />
            </div>
          </div>

          {/* Overcharge Countdown */}
          {hud.overchargeTimer > 0 && (
            <div className="flex flex-col gap-0.5 pt-0.5 sm:gap-1">
              <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-[#3ef2ff] tabular-nums sm:text-[10px]">
                <span>Overcharge</span>
                <span>{Math.ceil(hud.overchargeTimer)}s</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-sm bg-white/15 sm:h-1.5">
                <div
                  className="h-full bg-[#3ef2ff] transition-all duration-75"
                  style={{ width: `${Math.min(100, (hud.overchargeTimer / 8) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Unboxed numeric flight metadata */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-0.5 text-[10px] text-white/80 tabular-nums sm:gap-2 sm:text-[11px]">
            <span>{hud.speedKmh} km/h</span>
            <span aria-hidden="true">·</span>
            <span>{hud.altitudeM} m</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">{hud.isFlying ? (hud.isBoosting ? 'Boost' : 'Flight') : 'Ground'}</span>
          </div>
        </div>

        {/* Active City Challenge */}
        {hud.challenge && (
          <div className="flex flex-col gap-1 rounded-lg border border-[#2ed573]/30 bg-[#0f1320]/78 px-2.5 py-1.5 sm:gap-1.5 sm:px-3 sm:py-2">
            <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px]">
              <span className="truncate font-semibold text-white">{hud.challenge.title}</span>
              <span className="shrink-0 font-semibold text-[#2ed573] tabular-nums">
                +{hud.challenge.reward.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full bg-[#2ed573] transition-all duration-150"
                  style={{
                    width: `${Math.min(100, (hud.challenge.progress / Math.max(1, hud.challenge.goal)) * 100)}%`,
                  }}
                />
              </div>
              <span className="text-[10px] font-medium text-white/75 tabular-nums">
                {hud.challenge.progress}/{hud.challenge.goal}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Top-Center: Transient Event Note & Goliath Boss Health */}
      {(hud.statusNote || hud.bossActive) && (
        <div className="fixed left-1/2 top-[7.5rem] flex w-full max-w-[min(18rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col items-center gap-1.5 px-2 md:top-5 md:w-auto md:max-w-[calc(100vw-31rem)]">
          {hud.statusNote && (
            <div className="max-w-full truncate rounded-md border border-white/15 bg-[#0f1320]/80 px-3 py-1 text-[11px] font-semibold text-white sm:px-4 sm:py-1.5 sm:text-xs">
              {hud.statusNote}
            </div>
          )}
          {hud.bossActive && (
            <div className="flex w-full max-w-[16rem] flex-col gap-1 rounded-lg border border-[#ff3b5c]/45 bg-[#160f18]/86 px-3 py-1.5 shadow-lg sm:w-64 sm:px-3.5 sm:py-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#ff6b81] tabular-nums">
                <span>Goliath Gunship</span>
                <span>{Math.ceil(hud.bossHpPct)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full bg-[#ff3b5c] transition-all duration-100"
                  style={{ width: `${Math.max(0, Math.min(100, hud.bossHpPct))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top-Right: Wanted Stars & Utility Actions */}
      <div className="fixed safe-right-inset safe-top-inset flex max-w-[49vw] flex-col items-end gap-1.5 sm:max-w-none sm:gap-2">
        <div className="flex items-center gap-0.5 rounded-lg border border-white/15 bg-[#0f1320]/78 px-2 py-1.5 sm:gap-1 sm:px-3 sm:py-2">
          {[1, 2, 3, 4, 5].map((n) => {
            const active = n <= hud.wantedStars;
            return (
              <Star
                key={n}
                className="h-3.5 w-3.5 transition-colors duration-150 sm:h-5 sm:w-5"
                style={{
                  color: active ? (hud.evading ? '#70a1ff' : '#ffb830') : 'rgba(255,255,255,0.2)',
                  fill: active ? (hud.evading ? '#70a1ff' : '#ffb830') : 'transparent',
                }}
              />
            );
          })}
        </div>

        {hud.wantedStars > 0 && (
          <div className="text-[10px] font-medium text-white drop-shadow sm:text-[11px]">
            {hud.evading ? 'Cooling down' : `Heat Level ${hud.wantedStars}`}
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1 sm:gap-1.5">
          {!hud.pointerLocked && !isTouchViewport && (
            <button
              type="button"
              onClick={onLockPointer}
              className="flex h-8 items-center gap-1.5 rounded-md border border-white/15 bg-[#0f1320]/78 px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[#1a2238] whitespace-nowrap"
              title="Lock mouse to aim freely (Esc to unlock)"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>Aim Lock</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCycleTimeOfDay}
            aria-label={`Change sky lighting (currently ${hud.timeOfDay})`}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#0f1320]/78 px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#1a2238] whitespace-nowrap sm:px-2.5"
            title="Cycle sky lighting (T)"
          >
            {hud.timeOfDay === 'sunset' ? (
              <Sunset className="h-3.5 w-3.5 text-[#ffb86c]" />
            ) : hud.timeOfDay === 'night' ? (
              <Moon className="h-3.5 w-3.5 text-[#a5b4fc]" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-[#fde047]" />
            )}
            <span className="hidden capitalize sm:inline">{hud.timeOfDay}</span>
          </button>
          <button
            type="button"
            onClick={onRebuildCity}
            aria-label="Rebuild city"
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#0f1320]/78 px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#1a2238] whitespace-nowrap sm:px-2.5"
            title="Rebuild destroyed towers"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Rebuild</span>
          </button>
          <button
            type="button"
            onClick={openSettings}
            aria-label="Open settings"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/15 bg-[#0f1320]/78 text-white transition-colors hover:bg-[#1a2238]"
            title="Settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/15 bg-[#0f1320]/78 text-white transition-colors hover:bg-[#1a2238]"
          >
            {hud.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Bottom-Right: Vice City Mini-Radar (scales across tablet/desktop; hidden behind touch pad on small phones) */}
      {settings.showRadar && (
      <div
        className={`fixed overflow-hidden rounded-full border-2 border-white/25 bg-[#0b3957]/90 shadow-xl ${
          isTouchViewport
            ? 'hidden md:block md:safe-right-inset md:top-32'
            : 'hidden safe-bottom-inset safe-right-inset sm:block'
        }`}
      >
        <svg
          className="block h-[96px] w-[96px] lg:h-[124px] lg:w-[124px]"
          viewBox={`0 0 ${radarSize} ${radarSize}`}
        >
          <RadarStaticLayer buildingRects={hud.buildingRects} />
          {/* Boats, police, helicopters, jets, sky rings, orbs, beacon, boss */}
          {hud.radarBlips.map((blip, i) => {
            const p = toRadar(blip.x, blip.z);
            if (blip.kind === 'ring') {
              return (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={3.2}
                  fill="none"
                  stroke="#ffcf56"
                  strokeWidth="1.4"
                />
              );
            }
            if (blip.kind === 'orb') {
              return (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={2.1}
                  fill="#3ef2ff"
                />
              );
            }
            if (blip.kind === 'beacon') {
              return (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={4}
                  fill="rgba(46,213,115,0.28)"
                  stroke="#2ed573"
                  strokeWidth="1.4"
                />
              );
            }
            if (blip.kind === 'boss') {
              return (
                <polygon
                  key={i}
                  points={`${p.x},${p.y - 5.2} ${p.x + 5.2},${p.y} ${p.x},${p.y + 5.2} ${p.x - 5.2},${p.y}`}
                  fill="#ff3b5c"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              );
            }
            if (blip.kind === 'jet') {
              return (
                <polygon
                  key={i}
                  points={`${p.x},${p.y - 4.2} ${p.x + 3.6},${p.y + 3.2} ${p.x - 3.6},${p.y + 3.2}`}
                  fill="#ff5a7e"
                  stroke="#ffffff"
                  strokeWidth="0.6"
                />
              );
            }
            const color =
              blip.kind === 'heli'
                ? '#ff4757'
                : blip.kind === 'police'
                  ? '#38bdf8'
                  : '#fef08a';
            return (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={blip.kind === 'heli' ? 3.2 : 2.3}
                fill={color}
              />
            );
          })}
          {/* Player directional arrow */}
          <g
            transform={`translate(${Math.max(8, Math.min(radarSize - 8, playerR.x))}, ${Math.max(
              8,
              Math.min(radarSize - 8, playerR.y),
            )}) rotate(${(-hud.playerYaw * 180) / Math.PI + 180})`}
          >
            <polygon points="0,-5 4,4 0,2 -4,4" fill="#ff5a7e" stroke="#ffffff" strokeWidth="1" />
          </g>
        </svg>
      </div>
      )}

      {/* Touch Controls (phones, tablets, coarse pointers) */}
      {isTouchViewport ? (
        <TouchControls
          isFlying={hud.isFlying}
          isGrabbingVehicle={hud.isGrabbingVehicle}
          canGrabVehicle={hud.canGrabVehicle}
          whirlwindActive={hud.whirlwindActive}
          onMove={onVirtualMove}
          onAction={onVirtualAction}
          onToggleFlight={onToggleFlight}
          onShockwave={onShockwave}
          onWhirlwind={onWhirlwind}
          onGrab={onGrab}
        />
      ) : (
        /* Bottom-Center: Collapsible Keyboard Controls Dock */
        <div className="pointer-events-auto fixed bottom-4 left-1/2 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center sm:max-w-[calc(100vw-16rem)] lg:max-w-[calc(100vw-20rem)]">
          <button
            type="button"
            onClick={() => setControlsOpen((o) => !o)}
            className="mb-1 flex items-center gap-1 rounded-md border border-white/15 bg-[#0f1320]/82 px-3 py-1 text-[11px] font-medium text-white/85 transition-colors hover:bg-[#1a2238] whitespace-nowrap"
          >
            {controlsOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {controlsOpen ? 'Hide Controls' : 'Controls'}
          </button>

          {controlsOpen && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-lg border border-white/15 bg-[#0f1320]/82 px-3.5 py-2 text-[11px] text-white/85 lg:gap-x-4 lg:px-4">
              <span className="whitespace-nowrap"><strong className="text-white">WASD</strong> Move</span>
              <span className="whitespace-nowrap"><strong className="text-white">Drag / Aim</strong> Look</span>
              <span className="whitespace-nowrap"><strong className="text-white">Space / C</strong> Up / Down</span>
              <span className="whitespace-nowrap"><strong className="text-white">Shift</strong> Boost</span>
              <span className="whitespace-nowrap"><strong className="text-white">LMB</strong> Heat Vision</span>
              <span className="whitespace-nowrap"><strong className="text-[#7ce8ff]">G</strong> Freeze</span>
              <span className="whitespace-nowrap"><strong className="text-white">Q</strong> Grab Car</span>
              <span className="whitespace-nowrap"><strong className="text-white">T</strong> Sky</span>
              <span aria-hidden="true" className="hidden text-white/30 md:inline">|</span>
              <button
                type="button"
                onClick={onToggleFlight}
                className="flex items-center gap-1 font-medium text-[#70d6ff] transition-colors hover:text-white whitespace-nowrap"
              >
                <Wind className="h-3.5 w-3.5" />
                {hud.isFlying ? 'Land (F)' : 'Fly (F)'}
              </button>
              <button
                type="button"
                onClick={onShockwave}
                className="flex items-center gap-1 font-medium text-[#ffbe5c] transition-colors hover:text-white whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5" />
                Slam (E)
              </button>
              <button
                type="button"
                onClick={onWhirlwind}
                className={`flex items-center gap-1 font-medium transition-colors hover:text-white whitespace-nowrap ${
                  hud.whirlwindActive ? 'text-white' : 'text-[#3ef2ff]'
                }`}
              >
                <Tornado className="h-3.5 w-3.5" />
                Cyclone (R)
              </button>
            </div>
          )}
        </div>
      )}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          timeOfDay={hud.timeOfDay}
          onChange={onChangeSettings}
          onReset={onResetSettings}
          onSelectTimeOfDay={onSelectTimeOfDay}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
