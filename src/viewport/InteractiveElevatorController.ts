import { Color3, Vector3 } from '@babylonjs/core';
import { InteractiveElevatorRig } from '../blueprint/BlueprintGenerator';
import { FootstepAudioEngine } from '../audio/FootstepAudioEngine';

export type ElevatorState = 'idle' | 'calling' | 'doors_opening' | 'doors_open' | 'doors_closing' | 'traveling';

export interface ElevatorHudSnapshot {
  visible: boolean;
  inCabin: boolean;
  inCallZone: boolean;
  currentStorey: number;
  targetStorey: number;
  state: ElevatorState;
  direction: 'up' | 'down' | 'idle';
  muzakPlaying: boolean;
  floors: Array<{ storey: number; label: string }>;
}

/**
 * Next-Gen Corporate Tower Interactive Luxury Elevator System:
 * - Glowing Circular Floor Call Zone detection on every storey (stand in ring to attract elevator!)
 * - Real-world bi-parting landing + cabin auto-opening & auto-closing doors with pneumatic audio
 * - Smooth ease-in/ease-out vertical carriage carrying the 3rd-person player cleanly between storeys
 * - Procedural Generic Bossanova Elevator Muzak playing softly whenever the player rides inside the cabin
 * - Live glassmorphism Floor Selector Popup HUD (click floor buttons or press keys [1]-[4]!)
 */
export class InteractiveElevatorController {
  private rig: InteractiveElevatorRig | null = null;
  private audio: FootstepAudioEngine;

  public state: ElevatorState = 'idle';
  public currentStorey = 0;
  public targetStorey = 0;
  private doorOpenRatio = 0; // 0 = closed, 1 = fully open
  private doorHoldTimer = 0;
  private travelStartY = 0.08;
  private travelEndY = 0.08;
  private travelProgress = 1;
  private travelDuration = 2.0;
  private pulseTime = 0;
  private lastHudKey = '';
  private pendingFloorSelection: number | null = null;
  public playerInsideCabin = false;
  public playerInCallZone = false;

  public onHudChanged?: (snap: ElevatorHudSnapshot) => void;
  public onFloorArrived?: (storey: number, floorY: number) => void;

  constructor(audio: FootstepAudioEngine) {
    this.audio = audio;
  }

  public setRig(rig: InteractiveElevatorRig | null): void {
    this.stopAllAudio();
    this.rig = rig;
    this.state = 'idle';
    this.currentStorey = 0;
    this.targetStorey = 0;
    this.doorOpenRatio = 0;
    this.doorHoldTimer = 0;
    this.pendingFloorSelection = null;
    this.playerInsideCabin = false;
    this.playerInCallZone = false;
    this.lastHudKey = '';
    this.applyDoorPositions();
    this.emitHud(true);
  }

  public stopAllAudio(): void {
    this.audio.setElevatorMotorActive(false);
    this.audio.setElevatorMusicPlaying(false);
  }

  /** User clicked a floor button in the Elevator HUD Popup (or pressed 1..4)! */
  public requestFloor(storey: number): void {
    if (!this.rig) return;
    const valid = this.rig.floors.find((f) => f.storey === storey);
    if (!valid) return;

    this.audio.playElevatorButtonBeep();

    // Already on requested floor -> open doors immediately!
    if (storey === this.currentStorey && (this.state === 'idle' || this.state === 'doors_closing')) {
      this.targetStorey = storey;
      this.pendingFloorSelection = null;
      this.state = 'doors_opening';
      this.audio.playElevatorChime(true);
      this.audio.playElevatorDoorSound(true);
      this.emitHud(true);
      return;
    }

    if (storey === this.currentStorey && (this.state === 'doors_open' || this.state === 'doors_opening')) {
      this.doorHoldTimer = 5.5;
      this.emitHud(true);
      return;
    }

    this.pendingFloorSelection = storey;
    this.targetStorey = storey;

    if (this.state === 'doors_open' || this.state === 'doors_opening') {
      this.state = 'doors_closing';
      this.audio.playElevatorDoorSound(false);
    } else if (this.state === 'idle') {
      this.beginTravelTo(storey, false);
    }
    this.emitHud(true);
  }

  private beginTravelTo(storey: number, isCallDispatch: boolean): void {
    if (!this.rig) return;
    const dst = this.rig.floors.find((f) => f.storey === storey);
    if (!dst) return;

    this.targetStorey = storey;
    this.travelStartY = this.rig.cabin.position.y;
    this.travelEndY = dst.floorY;
    const dist = Math.abs(this.travelEndY - this.travelStartY);
    if (dist < 0.05) {
      this.currentStorey = storey;
      this.state = 'doors_opening';
      this.audio.playElevatorChime(true);
      this.audio.playElevatorDoorSound(true);
      return;
    }

    this.travelDuration = Math.max(1.4, dist / 2.25);
    this.travelProgress = 0;
    this.state = isCallDispatch ? 'calling' : 'traveling';
    this.audio.setElevatorMotorActive(true);
  }

  /**
   * Per-frame elevator simulation.
   * Returns `{ lockPlayerY, cabinY }` when the elevator is carrying the player vertically between floors!
   */
  public update(
    dt: number,
    playerPos: Vector3 | null,
    playerActive: boolean
  ): { lockPlayerY: number | null; blockDoorExit: boolean } {
    if (!this.rig) return { lockPlayerY: null, blockDoorExit: false };

    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.pulseTime += clampedDt;

    // 1. Detect if player is standing inside any floor's Circular Call Zone OR inside the Luxury Cabin!
    let activeCallFloor = -1;
    let inCabin = false;
    const cabY = this.rig.cabin.position.y;

    if (playerActive && playerPos) {
      const dxCab = Math.abs(playerPos.x - this.rig.cabinCenterX);
      const dzCab = Math.abs(playerPos.z - this.rig.cabinCenterZ);
      const dyCab = Math.abs(playerPos.y - cabY);
      if (dxCab <= this.rig.cabinHalfW + 0.06 && dzCab <= this.rig.cabinHalfD + 0.06 && dyCab <= 1.35) {
        inCabin = true;
      }

      if (!inCabin) {
        for (const f of this.rig.floors) {
          const distXZ = Math.hypot(playerPos.x - f.callZonePos.x, playerPos.z - f.callZonePos.z);
          const dy = Math.abs(playerPos.y - f.floorY);
          if (distXZ <= f.callZoneRadius && dy <= 1.25) {
            activeCallFloor = f.storey;
            break;
          }
        }
      }
    }

    this.playerInsideCabin = inCabin;
    this.playerInCallZone = activeCallFloor >= 0;

    // Animate glowing circular floor Call Zones (subtle breathing cyan pulse; bright gold-cyan when player stands in zone!)
    for (const f of this.rig.floors) {
      const isHere = activeCallFloor === f.storey;
      const pulse = 0.72 + 0.24 * Math.sin(this.pulseTime * (isHere ? 5.2 : 2.2) + f.storey);
      f.callZoneMat.alpha = isHere ? 1.0 : pulse * 0.78;
      f.callZoneMat.emissiveColor = isHere
        ? new Color3(0.32, 0.98, 0.82)
        : new Color3(0.22, 0.84, 1.0);
      f.callZoneDisc.rotation.y += clampedDt * (isHere ? 0.85 : 0.28);

      // Illuminate active storey LED arrival bar gold/emerald when cabin is at this floor!
      const isAtFloor = Math.abs(cabY - f.floorY) < 0.35;
      f.ledMat.emissiveColor = isAtFloor
        ? Color3.FromHexString('#34d399')
        : Color3.FromHexString('#fde68a');
    }

    // Play soothing Generic Elevator Muzak whenever the player is inside the cabin!
    this.audio.setElevatorMusicPlaying(playerActive && inCabin);

    // 2. Auto-attract elevator when player steps onto a floor's Circular Call Zone!
    if (activeCallFloor >= 0 && this.state === 'idle') {
      if (activeCallFloor === this.currentStorey) {
        this.targetStorey = activeCallFloor;
        this.state = 'doors_opening';
        this.audio.playElevatorChime(true);
        this.audio.playElevatorDoorSound(true);
      } else {
        this.beginTravelTo(activeCallFloor, true);
      }
    } else if (activeCallFloor >= 0 && this.state === 'doors_open' && activeCallFloor === this.currentStorey) {
      // Keep doors open patiently while user stands on the call zone deciding to board
      this.doorHoldTimer = Math.max(this.doorHoldTimer, 2.5);
    }

    // 3. Advance Elevator State Machine
    let lockPlayerY: number | null = null;
    if (this.state === 'calling' || this.state === 'traveling') {
      this.travelProgress = Math.min(1, this.travelProgress + clampedDt / this.travelDuration);
      // Smooth S-curve acceleration & soft magnetic deceleration
      const u = this.travelProgress;
      const smooth = u * u * (3 - 2 * u);
      const newY = this.travelStartY + (this.travelEndY - this.travelStartY) * smooth;
      this.rig.cabin.position.y = newY;

      // Track nearest floor for live LED floor display during ride!
      let bestStorey = this.currentStorey;
      let bestDiff = Infinity;
      for (const f of this.rig.floors) {
        const d = Math.abs(newY - f.floorY);
        if (d < bestDiff) {
          bestDiff = d;
          bestStorey = f.storey;
        }
      }
      this.currentStorey = bestStorey;

      if (inCabin) {
        lockPlayerY = newY;
      }

      if (this.travelProgress >= 1) {
        this.rig.cabin.position.y = this.travelEndY;
        this.currentStorey = this.targetStorey;
        this.pendingFloorSelection = null;
        this.audio.setElevatorMotorActive(false);
        this.audio.playElevatorChime(this.travelEndY >= this.travelStartY);
        this.audio.playElevatorDoorSound(true);
        this.state = 'doors_opening';
        this.onFloorArrived?.(this.currentStorey, this.travelEndY);
      }
    } else if (this.state === 'doors_opening') {
      this.doorOpenRatio = Math.min(1, this.doorOpenRatio + clampedDt / 0.85);
      if (this.doorOpenRatio >= 1) {
        this.doorOpenRatio = 1;
        this.doorHoldTimer = 5.5;
        this.state = 'doors_open';
      }
    } else if (this.state === 'doors_open') {
      if (inCabin) {
        lockPlayerY = cabY;
      }
      this.doorHoldTimer -= clampedDt;
      if (this.doorHoldTimer <= 0 && !inCabin && activeCallFloor < 0) {
        this.state = 'doors_closing';
        this.audio.playElevatorDoorSound(false);
      }
    } else if (this.state === 'doors_closing') {
      if (inCabin) {
        lockPlayerY = cabY;
      }
      this.doorOpenRatio = Math.max(0, this.doorOpenRatio - clampedDt / 0.85);
      if (this.doorOpenRatio <= 0) {
        this.doorOpenRatio = 0;
        if (this.pendingFloorSelection !== null && this.pendingFloorSelection !== this.currentStorey) {
          const dst = this.pendingFloorSelection;
          this.pendingFloorSelection = null;
          this.beginTravelTo(dst, false);
        } else {
          this.state = 'idle';
        }
      }
    } else if (inCabin) {
      lockPlayerY = cabY;
    }

    this.applyDoorPositions();
    this.emitHud(false);

    const blockDoorExit = inCabin && this.doorOpenRatio < 0.72;
    return { lockPlayerY, blockDoorExit };
  }

  private applyDoorPositions(): void {
    if (!this.rig) return;
    const t = this.doorOpenRatio;
    const ease = t * t * (3 - 2 * t);

    // Cabin bi-parting doors
    const cabOff = this.rig.cabinDoorClosedX + (this.rig.cabinDoorOpenX - this.rig.cabinDoorClosedX) * ease;
    this.rig.cabinDoorL.position.x = -cabOff;
    this.rig.cabinDoorR.position.x = cabOff;

    // Landing doors: ONLY current floor opens in sync with the cabin; all other storeys stay securely closed!
    for (const f of this.rig.floors) {
      const openHere =
        f.storey === this.currentStorey &&
        (this.state === 'doors_opening' || this.state === 'doors_open' || this.state === 'doors_closing')
          ? ease
          : 0;
      const off = f.doorClosedOffsetX + (f.doorOpenOffsetX - f.doorClosedOffsetX) * openHere;
      f.landingDoorL.position.x = this.rig.cabinCenterX - off;
      f.landingDoorR.position.x = this.rig.cabinCenterX + off;
      // Disable collision/picking on open doors so the player glides smoothly in & out!
      const isClear = openHere > 0.65;
      f.landingDoorL.metadata = { ...(f.landingDoorL.metadata || {}), doorOpenClear: isClear };
      f.landingDoorR.metadata = { ...(f.landingDoorR.metadata || {}), doorOpenClear: isClear };
    }
  }

  private emitHud(force: boolean): void {
    if (!this.onHudChanged) return;
    const visible = Boolean(this.rig && (this.playerInsideCabin || this.playerInCallZone));
    const direction: 'up' | 'down' | 'idle' =
      this.state === 'calling' || this.state === 'traveling'
        ? this.travelEndY >= this.travelStartY
          ? 'up'
          : 'down'
        : 'idle';

    const key = `${visible}|${this.playerInsideCabin}|${this.playerInCallZone}|${this.currentStorey}|${this.targetStorey}|${this.state}|${direction}`;
    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;

    this.onHudChanged({
      visible,
      inCabin: this.playerInsideCabin,
      inCallZone: this.playerInCallZone,
      currentStorey: this.currentStorey,
      targetStorey: this.targetStorey,
      state: this.state,
      direction,
      muzakPlaying: this.playerInsideCabin,
      floors: this.rig ? this.rig.floors.map((f) => ({ storey: f.storey, label: f.label })) : [],
    });
  }
}
