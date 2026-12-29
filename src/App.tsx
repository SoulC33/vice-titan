import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { ViceTitanEngine } from './game/engine';
import { DEFAULT_SETTINGS, type GameSettings, type HudSnapshot } from './game/types';

const SETTINGS_STORAGE_KEY = 'vice_titan_settings';

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  timeOfDay: 'sunset',
  health: 100,
  maxHealth: 100,
  energy: 100,
  maxEnergy: 100,
  wantedStars: 0,
  wantedHeat: 0,
  evading: false,
  evadeProgress: 0,
  score: 0,
  bestScore: 0,
  combo: 1,
  comboTimerPct: 0,
  ringsCleared: 0,
  speedKmh: 0,
  altitudeM: 0,
  isFlying: true,
  isBoosting: false,
  isFiringLaser: false,
  isFreezing: false,
  isGrabbingVehicle: false,
  canGrabVehicle: false,
  buildingsDestroyed: 0,
  buildingsTotal: 32,
  vehiclesDestroyed: 0,
  policeDefeated: 0,
  muted: false,
  pointerLocked: false,
  playerX: 30,
  playerZ: 36,
  playerYaw: Math.PI,
  statusNote: '',
  radarBlips: [],
  buildingRects: [],
  rankTitle: 'Rookie',
  overchargeTimer: 0,
  whirlwindActive: false,
  challenge: null,
  bossActive: false,
  bossHpPct: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ViceTitanEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [settings, setSettings] = useState<GameSettings>(loadSavedSettings);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new ViceTitanEngine(el, (snapshot) => {
      setHud(snapshot);
    });
    engine.applySettings(loadSavedSettings());
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleChangeSettings = (next: GameSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    engineRef.current?.applySettings(next);
  };

  const handleToggleMute = () => {
    const next = { ...settings, muted: !settings.muted };
    handleChangeSettings(next);
  };

  const handleResetSettings = () => {
    handleChangeSettings({ ...DEFAULT_SETTINGS });
  };

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#0e1018]">
      <div ref={mountRef} className="h-full w-full cursor-crosshair touch-none" />
      <GameHud
        hud={hud}
        settings={settings}
        onStart={() => engineRef.current?.startGame()}
        onRespawn={() => engineRef.current?.respawnPlayer()}
        onRebuildCity={() => engineRef.current?.rebuildCity()}
        onToggleMute={handleToggleMute}
        onLockPointer={() => engineRef.current?.requestPointerLock()}
        onToggleFlight={() => engineRef.current?.toggleFlightFromHud()}
        onShockwave={() => engineRef.current?.triggerShockwaveFromHud()}
        onWhirlwind={() => engineRef.current?.triggerWhirlwind()}
        onGrab={() => engineRef.current?.triggerGrabFromHud()}
        onVirtualMove={(x, y) => engineRef.current?.setVirtualMove(x, y)}
        onVirtualAction={(action, active) => engineRef.current?.setVirtualAction(action, active)}
        onCycleTimeOfDay={() => engineRef.current?.cycleTimeOfDay()}
        onSelectTimeOfDay={(mode) => engineRef.current?.setTimeOfDay(mode)}
        onChangeSettings={handleChangeSettings}
        onResetSettings={handleResetSettings}
      />
    </main>
  );
}
