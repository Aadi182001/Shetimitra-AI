/**
 * ShetiMitra AI - 4-Step Water Management State Machine
 *
 * Single authoritative irrigation lifecycle shared by both Suggestion Mode
 * and Automatic AI Mode across Simulation Mode and Hardware Mode:
 *   Step 1: AI Decision Engine determines if irrigation is required.
 *   Step 2: Check Farm Lake water level (simulated).
 *   Step 3: If Lake is low, check Well water level (simulated):
 *             - If Well sufficient -> Simulated Well-to-Lake transfer countdown (PUMP OFF!)
 *             - If Well insufficient -> Stop and display alert.
 *   Step 4: Once Lake has sufficient water:
 *             - Automatic AI Mode -> Start 10s irrigation automatically (unless locked)
 *             - Suggestion Mode -> Wait for farmer approval button, then run 10s
 *             - Auto-stop pump when 10s timer reaches 0.
 */

export const LAKE_MIN_PCT = 30;
export const WELL_MIN_PCT = 30;
export const FIXED_IRRIGATION_SEC = 10;
export const MAX_SAFE_PUMP_SEC = 10;

export const FLOW_STATES = {
  IDLE: 'IDLE',
  REFILLING_LAKE: 'REFILLING_LAKE',
  WAITING_APPROVAL: 'WAITING_APPROVAL',
  IRRIGATING: 'IRRIGATING',
  COMPLETED: 'COMPLETED',
  STOPPED_BY_FARMER: 'STOPPED_BY_FARMER',
  INSUFFICIENT_WATER: 'INSUFFICIENT_WATER',
  EMERGENCY_STOPPED: 'EMERGENCY_STOPPED'
};

export class WaterFlowManager {
  constructor({ onStateChange, onPumpControl, onLog }) {
    this.onStateChange = onStateChange || (() => {});
    this.onPumpControl = onPumpControl || (async () => {});
    this.onLog = onLog || (() => {});

    this.flowState = FLOW_STATES.IDLE;
    this.remainingSec = 0;
    this.totalSec = 0;
    this.timerId = null;

    // Prevents automatic restart after completed cycle, manual stop, or reconnect
    this.cycleCompletedLock = false;
    this.reconnectSafetyLock = false;
  }

  getSnapshot() {
    return {
      flowState: this.flowState,
      remainingSec: this.remainingSec,
      totalSec: this.totalSec,
      pumpRunning: this.flowState === FLOW_STATES.IRRIGATING,
      cycleCompletedLock: this.cycleCompletedLock,
      reconnectSafetyLock: this.reconnectSafetyLock
    };
  }

  clearTimers() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * Called on USB connect/reconnect to guarantee pump stays OFF until fresh valid data arrives.
   */
  engageReconnectSafetyLock() {
    this.clearTimers();
    this.reconnectSafetyLock = true;
    if (this.flowState === FLOW_STATES.IRRIGATING || this.flowState === FLOW_STATES.REFILLING_LAKE) {
      this.flowState = FLOW_STATES.IDLE;
      this.remainingSec = 0;
      this.totalSec = 0;
    }
    this.onPumpControl(false, 'Reconnect safety: pump kept OFF');
    this.onStateChange(this.getSnapshot());
  }

  clearReconnectSafetyLock() {
    if (!this.reconnectSafetyLock) return;
    this.reconnectSafetyLock = false;
    this.onStateChange(this.getSnapshot());
  }

  resetCycleLock() {
    this.cycleCompletedLock = false;
  }

  /**
   * Emergency Stop: immediately turns off pump, cancels timers, locks flow.
   */
  async triggerEmergencyStop() {
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = FLOW_STATES.EMERGENCY_STOPPED;
    await this.onPumpControl(false, 'EMERGENCY STOP activated');
    this.onLog('EMERGENCY STOP pressed! Pump turned OFF and safety halt enabled.', 'danger');
    this.onStateChange(this.getSnapshot());
  }

  async clearEmergencyStop() {
    if (this.flowState !== FLOW_STATES.EMERGENCY_STOPPED) return;
    this.flowState = FLOW_STATES.IDLE;
    this.cycleCompletedLock = false;
    this.reconnectSafetyLock = false;
    await this.onPumpControl(false, 'Safety halt reset');
    this.onLog('Safety halt reset. System ready (pump remains OFF).', 'info');
    this.onStateChange(this.getSnapshot());
  }

  /**
   * Stops an active irrigation or transfer manually without latching emergency lock.
   */
  async stopManually({ userInitiated = true } = {}) {
    const wasActive =
      this.flowState === FLOW_STATES.IRRIGATING || this.flowState === FLOW_STATES.REFILLING_LAKE;
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = userInitiated && wasActive ? FLOW_STATES.STOPPED_BY_FARMER : FLOW_STATES.IDLE;
    this.cycleCompletedLock = true;
    await this.onPumpControl(false, userInitiated ? 'Stopped by farmer' : 'Stopped on mode/connection change');
    if (wasActive && userInitiated) {
      this.onLog('IRRIGATION STOPPED BY FARMER.', 'info');
    }
    this.onStateChange(this.getSnapshot());
  }

  /**
   * Called when Arduino hardware watchdog or 10s safety timeout stops the relay early.
   */
  async handleHardwareWatchdogStop(reason) {
    if (this.flowState !== FLOW_STATES.IRRIGATING) return;
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = FLOW_STATES.COMPLETED;
    this.cycleCompletedLock = true;
    await this.onPumpControl(false, reason);
    this.onLog(`Hardware safety stop synced (${reason}).`, 'warning');
    this.onStateChange(this.getSnapshot());
  }

  /**
   * Resets non-emergency flow state before applying a fresh input/scenario.
   */
  async resetForScenario() {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = FLOW_STATES.IDLE;
    this.cycleCompletedLock = false;
    this.reconnectSafetyLock = false;
    await this.onPumpControl(false, 'Scenario reset');
  }

  /**
   * Evaluates what the water management sequence should do based on current inputs.
   */
  async evaluateFlow({
    decision,
    lakePct,
    wellPct,
    operatingMode,
    lakeRefillDurationSec,
    onLakeRefilled
  }) {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) {
      await this.onPumpControl(false, 'Emergency halt active');
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Step 1: Does AI Decision Engine say irrigation is required?
    if (!decision.irrigationRequired) {
      // Moisture recovered, rain expected, or sensor invalid -> clear cycle lock for future
      this.cycleCompletedLock = false;

      if (this.flowState === FLOW_STATES.IRRIGATING) {
        await this.onPumpControl(false, 'Irrigation no longer needed');
        this.onLog('Pump turned OFF because irrigation is no longer required.', 'info');
      }

      this.clearTimers();
      this.remainingSec = 0;
      this.totalSec = 0;
      this.flowState = FLOW_STATES.IDLE;
      this.onStateChange(this.getSnapshot());
      return;
    }

    // If a refill or irrigation timer is already running, do NOT restart it on new readings
    if (this.flowState === FLOW_STATES.REFILLING_LAKE) {
      this.onStateChange(this.getSnapshot());
      return;
    }

    if (this.flowState === FLOW_STATES.IRRIGATING) {
      if (lakePct < 5) {
        this.clearTimers();
        this.remainingSec = 0;
        this.totalSec = 0;
        this.flowState = FLOW_STATES.INSUFFICIENT_WATER;
        await this.onPumpControl(false, 'Lake empty during irrigation');
        this.onLog('Lake emptied during irrigation — pump turned OFF safely.', 'warning');
      }
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Prevent automatic re-trigger after a completed or farmer-stopped cycle
    if (this.cycleCompletedLock) {
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Step 2: Check Farm Lake Water Level
    if (lakePct >= LAKE_MIN_PCT) {
      await this.proceedToStep4({ operatingMode });
      return;
    }

    // Step 3: Lake is low -> Check Well Water Level
    if (wellPct >= WELL_MIN_PCT) {
      this.startSimulatedWellToLakeTransfer({
        lakeRefillDurationSec,
        onComplete: async () => {
          onLakeRefilled();
          await this.proceedToStep4({ operatingMode });
        }
      });
      return;
    }

    // Both Lake and Well are insufficient -> Stop & Alert
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = FLOW_STATES.INSUFFICIENT_WATER;
    await this.onPumpControl(false, 'Insufficient water in Lake and Well');
    this.onLog('ALERT: Lake and Well water levels are both too low. Pump kept OFF.', 'danger');
    this.onStateChange(this.getSnapshot());
  }

  /**
   * Step 3B: Simulated Well -> Lake transfer countdown (Physical pump stays OFF!).
   */
  startSimulatedWellToLakeTransfer({ lakeRefillDurationSec, onComplete }) {
    this.clearTimers();
    const duration = Math.max(3, Math.min(30, Number(lakeRefillDurationSec) || 6));

    this.flowState = FLOW_STATES.REFILLING_LAKE;
    this.totalSec = duration;
    this.remainingSec = duration;

    // Guarantee physical pump stays OFF during simulated well-to-lake transfer
    this.onPumpControl(false, 'Simulated Well→Lake transfer (pump OFF)');
    this.onLog(
      `Lake low (<${LAKE_MIN_PCT}%), Well sufficient. Starting ${duration}s SIMULATED Well→Lake transfer (Pump OFF).`,
      'info'
    );
    this.onStateChange(this.getSnapshot());

    this.timerId = setInterval(async () => {
      this.remainingSec -= 1;
      if (this.remainingSec <= 0) {
        this.clearTimers();
        this.remainingSec = 0;
        this.onLog('Simulated Lake refill complete! Lake water level is now sufficient.', 'success');
        await onComplete();
      } else {
        this.onStateChange(this.getSnapshot());
      }
    }, 1000);
  }

  /**
   * Step 4: Lake is sufficient -> Auto start OR wait for farmer approval.
   */
  async proceedToStep4({ operatingMode }) {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;

    if (operatingMode === 'suggestion' || this.reconnectSafetyLock) {
      this.flowState = FLOW_STATES.WAITING_APPROVAL;
      this.remainingSec = 0;
      this.totalSec = 0;
      await this.onPumpControl(false, 'Waiting for farmer approval');
      if (this.reconnectSafetyLock) {
        this.onLog('Arduino connected: waiting for fresh telemetry/approval before starting pump.', 'warning');
      } else {
        this.onLog('Suggestion Mode: Lake has sufficient water. Waiting for farmer approval.', 'info');
      }
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Automatic AI Mode starts fixed 10-second irrigation
    await this.startIrrigation();
  }

  /**
   * Farmer approves irrigation (Suggestion Mode) or manual re-trigger.
   */
  async approveAndStartIrrigation() {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;
    if (this.flowState === FLOW_STATES.IRRIGATING) return;
    this.reconnectSafetyLock = false;
    this.cycleCompletedLock = false;
    await this.startIrrigation();
  }

  async startIrrigation() {
    this.clearTimers();
    // Enforce fixed 10-second duration consistently in both operating modes
    const fixedDuration = FIXED_IRRIGATION_SEC;

    this.flowState = FLOW_STATES.IRRIGATING;
    this.totalSec = fixedDuration;
    this.remainingSec = fixedDuration;

    await this.onPumpControl(true, `Irrigation started (${fixedDuration}s fixed cycle)`);
    this.onLog(`Irrigation STARTED for ${fixedDuration}s.`, 'success');
    this.onStateChange(this.getSnapshot());

    this.timerId = setInterval(async () => {
      this.remainingSec -= 1;
      if (this.remainingSec <= 0) {
        this.clearTimers();
        this.remainingSec = 0;
        this.flowState = FLOW_STATES.COMPLETED;
        this.cycleCompletedLock = true;
        await this.onPumpControl(false, '10s irrigation timer completed');
        this.onLog('IRRIGATION COMPLETED. Pump turned OFF automatically.', 'success');
        this.onStateChange(this.getSnapshot());
      } else {
        this.onStateChange(this.getSnapshot());
      }
    }, 1000);
  }
}
