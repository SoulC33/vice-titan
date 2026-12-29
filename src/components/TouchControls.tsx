import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Flame,
  Hand,
  Rocket,
  Snowflake,
  Tornado,
  Wind,
  Zap,
} from 'lucide-react';

interface TouchControlsProps {
  isFlying: boolean;
  isGrabbingVehicle: boolean;
  canGrabVehicle: boolean;
  whirlwindActive: boolean;
  onMove: (x: number, y: number) => void;
  onAction: (action: 'ascend' | 'descend' | 'boost' | 'laser' | 'freeze', active: boolean) => void;
  onToggleFlight: () => void;
  onShockwave: () => void;
  onWhirlwind: () => void;
  onGrab: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  isFlying,
  isGrabbingVehicle,
  canGrabVehicle,
  whirlwindActive,
  onMove,
  onAction,
  onToggleFlight,
  onShockwave,
  onWhirlwind,
  onGrab,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxRadius = 36;

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      const scale = maxRadius / dist;
      dx *= scale;
      dy *= scale;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxRadius, dy / maxRadius);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handlePadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handlePadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    resetStick();
  };

  const bindHold = (action: 'ascend' | 'descend' | 'boost' | 'laser' | 'freeze') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      onAction(action, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      onAction(action, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      onAction(action, false);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.buttons === 0) onAction(action, false);
    },
  });

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex items-end justify-between safe-area-hud select-none">
      {/* Bottom-Left: Virtual Movement Thumbstick + Vertical Flight Controls */}
      <div className="pointer-events-auto flex items-end gap-2.5 touch-none">
        <div
          ref={padRef}
          onPointerDown={handlePadDown}
          onPointerMove={handlePadMove}
          onPointerUp={handlePadUp}
          onPointerCancel={handlePadUp}
          aria-label="Movement joystick"
          className="relative flex h-24 w-24 items-center justify-center rounded-full border border-white/25 bg-[#0f1320]/60 sm:h-28 sm:w-28"
        >
          <div className="h-14 w-14 rounded-full border border-white/10" />
          <div
            className="absolute h-10 w-10 rounded-full border border-white/40 bg-white/25 shadow-md"
            style={{
              transform: `translate(${knob.x}px, ${knob.y}px)`,
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-label="Ascend or jump"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#0f1320]/70 text-white active:bg-[#70d6ff]/40"
            {...bindHold('ascend')}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Descend"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#0f1320]/70 text-white active:bg-[#70d6ff]/40"
            {...bindHold('descend')}
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Bottom-Right: Action Pad */}
      <div className="pointer-events-auto flex flex-col items-end gap-2 touch-none">
        <div className="flex items-center gap-2">
          {(canGrabVehicle || isGrabbingVehicle) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onGrab();
              }}
              aria-label={isGrabbingVehicle ? 'Hurl vehicle' : 'Grab vehicle'}
              className="flex h-11 items-center gap-1 rounded-full border border-[#2ec4b6]/60 bg-[#0e2c2e]/85 px-3 text-[11px] font-semibold text-[#7df9ee] active:bg-[#2ec4b6]/40"
            >
              <Hand className="h-4 w-4" />
              <span>{isGrabbingVehicle ? 'Hurl' : 'Grab'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFlight();
            }}
            aria-label={isFlying ? 'Land' : 'Fly'}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#70d6ff]/45 bg-[#0f1320]/75 text-[#70d6ff] active:bg-[#70d6ff]/30"
          >
            <Wind className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShockwave();
            }}
            aria-label="Slam shockwave"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#ffbe5c]/45 bg-[#0f1320]/75 text-[#ffbe5c] active:bg-[#ffbe5c]/30"
          >
            <Zap className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onWhirlwind();
            }}
            aria-label="Super cyclone"
            className={`flex h-11 w-11 items-center justify-center rounded-full border bg-[#0f1320]/75 active:bg-[#3ef2ff]/30 ${
              whirlwindActive ? 'border-white text-white' : 'border-[#3ef2ff]/45 text-[#3ef2ff]'
            }`}
          >
            <Tornado className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Boost"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-[#ffcf56]/50 bg-[#0f1320]/75 text-[#ffcf56] active:bg-[#ffcf56]/35"
            {...bindHold('boost')}
          >
            <Rocket className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Freeze breath"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-[#7ce8ff]/55 bg-[#0f1320]/75 text-[#7ce8ff] active:bg-[#7ce8ff]/35"
            {...bindHold('freeze')}
          >
            <Snowflake className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Heat vision"
            className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#ff6b81]/80 bg-[#ff5a7e]/35 text-white shadow-lg active:bg-[#ff5a7e]/75"
            {...bindHold('laser')}
          >
            <Flame className="h-6 w-6" />
          </button>
        </div>
      </div>
    </div>
  );
};
