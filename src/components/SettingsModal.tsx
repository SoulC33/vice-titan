import React, { useState } from 'react';
import { Gamepad2, Monitor, RotateCcw, Volume2, X } from 'lucide-react';
import type { GameSettings, GraphicsQuality, TimeOfDay } from '../game/types';

type SettingsTab = 'sound' | 'graphics' | 'game';

interface SettingsModalProps {
  settings: GameSettings;
  timeOfDay: TimeOfDay;
  onChange: (next: GameSettings) => void;
  onReset: () => void;
  onSelectTimeOfDay: (mode: TimeOfDay) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  timeOfDay,
  onChange,
  onReset,
  onSelectTimeOfDay,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('sound');

  const update = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const applyQualityPreset = (quality: GraphicsQuality) => {
    if (quality === 'low') {
      onChange({ ...settings, quality, shadows: false, skyProps: false, postFx: false });
    } else if (quality === 'medium') {
      onChange({ ...settings, quality, shadows: true, skyProps: true, postFx: false });
    } else {
      onChange({ ...settings, quality, shadows: true, skyProps: true, postFx: true });
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#090c14]/72 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-xl border border-white/15 bg-[#121626] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5 sm:py-4">
          <h2 className="font-display text-lg font-bold tracking-wide text-white">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 px-4 pt-2 sm:px-5 sm:pt-3">
          {(
            [
              { id: 'sound', label: 'Sound', icon: Volume2 },
              { id: 'graphics', label: 'Graphics', icon: Monitor },
              { id: 'game', label: 'Game', icon: Gamepad2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                  active
                    ? 'border-[#ff5a7e] text-white'
                    : 'border-transparent text-white/60 hover:text-white/90'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 text-sm sm:min-h-[240px] sm:px-5 sm:py-5">
          {tab === 'sound' && (
            <>
              <ToggleRow
                label="Mute All Audio"
                checked={settings.muted}
                onToggle={(v) => update('muted', v)}
              />
              <SliderRow
                label="Master Volume"
                value={settings.masterVolume}
                min={0}
                max={100}
                step={1}
                display={`${settings.masterVolume}%`}
                disabled={settings.muted}
                onChange={(v) => update('masterVolume', v)}
              />
              <SliderRow
                label="Sound Effects"
                value={settings.sfxVolume}
                min={0}
                max={100}
                step={1}
                display={`${settings.sfxVolume}%`}
                disabled={settings.muted}
                onChange={(v) => update('sfxVolume', v)}
              />
              <SliderRow
                label="Wind & Sirens"
                value={settings.ambientVolume}
                min={0}
                max={100}
                step={1}
                display={`${settings.ambientVolume}%`}
                disabled={settings.muted}
                onChange={(v) => update('ambientVolume', v)}
              />
            </>
          )}

          {tab === 'graphics' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                <span className="text-xs font-medium text-white/85">Quality Preset</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['low', 'medium', 'high', 'ultra', 'cinematic'] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => applyQualityPreset(q)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                        settings.quality === q
                          ? 'border-[#ff5a7e] bg-[#ff5a7e]/20 text-white'
                          : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                <span className="text-xs font-medium text-white/85">Time of Day</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['sunset', 'night', 'day'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onSelectTimeOfDay(mode)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                        timeOfDay === mode
                          ? 'border-[#ffcf56] bg-[#ffcf56]/20 text-white'
                          : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <ToggleRow
                label="Dynamic Shadows"
                checked={settings.shadows}
                onToggle={(v) => update('shadows', v)}
              />
              <ToggleRow
                label="Bloom & Color Grading"
                checked={settings.postFx}
                onToggle={(v) => update('postFx', v)}
              />
              <ToggleRow
                label="Clouds & Seagulls"
                checked={settings.skyProps}
                onToggle={(v) => update('skyProps', v)}
              />
              <SliderRow
                label="Field of View"
                value={settings.fov}
                min={50}
                max={85}
                step={1}
                display={`${settings.fov}°`}
                onChange={(v) => update('fov', v)}
              />
              <SliderRow
                label="Brightness"
                value={settings.exposure}
                min={0.75}
                max={1.4}
                step={0.01}
                display={`${Math.round(settings.exposure * 100)}%`}
                onChange={(v) => update('exposure', v)}
              />
            </>
          )}

          {tab === 'game' && (
            <>
              <SliderRow
                label="Mouse Sensitivity"
                value={settings.mouseSensitivity}
                min={0.4}
                max={2.0}
                step={0.05}
                display={`${settings.mouseSensitivity.toFixed(2)}×`}
                onChange={(v) => update('mouseSensitivity', v)}
              />
              <ToggleRow
                label="Invert Vertical Look (Y-Axis)"
                checked={settings.invertY}
                onToggle={(v) => update('invertY', v)}
              />
              <ToggleRow
                label="Camera Shake"
                checked={settings.cameraShake}
                onToggle={(v) => update('cameraShake', v)}
              />
              <ToggleRow
                label="Show Mini-Radar"
                checked={settings.showRadar}
                onToggle={(v) => update('showRadar', v)}
              />
              <ToggleRow
                label="Auto-Turn With A / D in Flight"
                checked={settings.autoTurn}
                onToggle={(v) => update('autoTurn', v)}
              />
              <ToggleRow
                label="Invincible Mode"
                checked={settings.godMode}
                onToggle={(v) => update('godMode', v)}
              />
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-3 sm:px-5 sm:py-3.5">
          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#ff5a7e] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#ff406a] whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  display,
  disabled,
  onChange,
}) => (
  <label className={`flex flex-col gap-1.5 ${disabled ? 'opacity-45' : ''}`}>
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-white/85">{label}</span>
      <span className="text-white/70 tabular-nums">{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-[#ff5a7e]"
    />
  </label>
);

interface ToggleRowProps {
  label: string;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, checked, onToggle }) => (
  <div className="flex items-center justify-between gap-4">
    <span className="text-xs font-medium text-white/85">{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onToggle(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${
        checked ? 'bg-[#ff5a7e]' : 'bg-white/20'
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'left-[22px]' : 'left-0.5'
        }`}
      />
    </button>
  </div>
);
