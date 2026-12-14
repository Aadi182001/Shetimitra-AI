/**
 * ShetiMitra AI - 4-Step Water Management State Machine
 *
 * Implements the strict sequence:
 *   Step 1: AI Decision Engine determines if irrigation is required.
 *   Step 2: Check Farm Lake water level (simulated).
 *   Step 3: If Lake is low, check Well water level (simulated):
 *             - If Well sufficient -> Simulated Well-to-Lake transfer countdown (PHYSICAL PUMP OFF!)
 *             - If Well insufficient -> Stop and display alert.
 *   Step 4: Once Lake has sufficient water:
 *             - Automatic AI Mode -> Start pump with configurable timer (unless safety-locked)
 *             - Suggestion Mode -> Wait for farmer approval button
 *             - Auto-stop pump when timer reaches 0 (and enforce hard max safety runtime).
 */

export const LAKE_MIN_PCT = 30;
export const WELL_MIN_PCT = 30;
export const MAX_SAFE_PUMP_SEC = 60;

export const FLOW_STATES = {
  IDLE: 'IDLE',
  REFILLING_LAKE: 'REFILLING_LAKE',
  WAITING_APPROVAL: 'WAITING_APPROVAL',
  IRRIGATING: 'IRRIGATING',
  COMPLETED: 'COMPLETED',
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

    // Prevents automatic restart right after USB reconnection or completed cycle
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
   * Called on USB connect/reconnect to guarantee pump never auto-starts.
   */
  engageReconnectSafetyLock() {
    this.clearTimers();
    this.reconnectSafetyLock = true;
    if (this.flowState === FLOW_STATES.IRRIGATING || this.flowState === FLOW_STATES.REFILLING_LAKE) {
      this.flowState = FLOW_STATES.IDLE;
      this.remainingSec = 0;
    }
    this.onPumpControl(false, 'Reconnect safety: pump kept OFF');
    this.onStateChange(this.getSnapshot());
  }

  clearReconnectSafetyLock() {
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
  async stopManually() {
    const wasActive =
      this.flowState === FLOW_STATES.IRRIGATING || this.flowState === FLOW_STATES.REFILLING_LAKE;
    this.clearTimers();
    this.remainingSec = 0;
    this.totalSec = 0;
    this.flowState = FLOW_STATES.IDLE;
    this.cycleCompletedLock = true;
    await this.onPumpControl(false, 'Stopped manually by user');
    if (wasActive) {
      this.onLog('Pump stopped manually.', 'info');
    }
    this.onStateChange(this.getSnapshot());
  }

  /**
   * Resets non-emergency flow state before applying a fresh demo scenario.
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
    irrigationDurationSec,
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
      // If moisture recovered or rain arrived, clear completion lock for future cycles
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

    // If a timer/animation is already running, let it finish unless water dropped critically
    if (this.flowState === FLOW_STATES.REFILLING_LAKE) {
      this.onStateChange(this.getSnapshot());
      return;
    }

    if (this.flowState === FLOW_STATES.IRRIGATING) {
      if (lakePct < 5) {
        // Safety cutoff if lake runs completely empty mid-irrigation
        this.clearTimers();
        this.remainingSec = 0;
        this.flowState = FLOW_STATES.INSUFFICIENT_WATER;
        await this.onPumpControl(false, 'Lake empty during irrigation');
        this.onLog('Lake emptied during irrigation — pump turned OFF safely.', 'warning');
      }
      this.onStateChange(this.getSnapshot());
      return;
    }

    // If we just completed a cycle and inputs haven't been reset, stay safely IDLE/COMPLETED
    if (this.cycleCompletedLock) {
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Step 2: Check Farm Lake Water Level
    if (lakePct >= LAKE_MIN_PCT) {
      // Lake has sufficient water -> proceed to Step 4
      await this.proceedToStep4({
        operatingMode,
        irrigationDurationSec
      });
      return;
    }

    // Step 3: Lake is low -> Check Well Water Level
    if (wellPct >= WELL_MIN_PCT) {
      this.startSimulatedWellToLakeTransfer({
        lakeRefillDurationSec,
        onComplete: async () => {
          onLakeRefilled();
          await this.proceedToStep4({
            operatingMode,
            irrigationDurationSec
          });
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

    // Explicitly guarantee physical pump is OFF during simulated well-to-lake transfer
    this.onPumpControl(false, 'Simulated Well→Lake transfer (physical pump OFF)');
    this.onLog(
      `Lake low (<${LAKE_MIN_PCT}%), Well sufficient. Starting ${duration}s SIMULATED Well→Lake transfer (Physical Pump OFF).`,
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
  async proceedToStep4({ operatingMode, irrigationDurationSec }) {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;

    if (operatingMode === 'suggestion' || this.reconnectSafetyLock) {
      this.flowState = FLOW_STATES.WAITING_APPROVAL;
      this.remainingSec = 0;
      this.totalSec = 0;
      await this.onPumpControl(false, 'Waiting for farmer approval');
      if (this.reconnectSafetyLock) {
        this.onLog('Arduino connected: manual approval required before starting pump (safety rule).', 'warning');
      } else {
        this.onLog('Suggestion Mode: Lake has sufficient water. Waiting for farmer approval.', 'info');
      }
      this.onStateChange(this.getSnapshot());
      return;
    }

    // Automatic AI Mode
    await this.startIrrigation(irrigationDurationSec);
  }

  /**
   * Farmer approves irrigation (Suggestion Mode) or Automatic Mode triggers it.
   */
  async approveAndStartIrrigation(irrigationDurationSec) {
    if (this.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;
    this.reconnectSafetyLock = false;
    this.cycleCompletedLock = false;
    await this.startIrrigation(irrigationDurationSec);
  }

  async startIrrigation(irrigationDurationSec) {
    this.clearTimers();
    // Enforce hard safety cap (MAX_SAFE_PUMP_SEC = 60s)
    const safeDuration = Math.max(3, Math.min(MAX_SAFE_PUMP_SEC, Number(irrigationDurationSec) || 10));

    this.flowState = FLOW_STATES.IRRIGATING;
    this.totalSec = safeDuration;
    this.remainingSec = safeDuration;

    await this.onPumpControl(true, `Irrigation started for ${safeDuration}s`);
    this.onLog(`Irrigation Pump STARTED (Pin D8) for ${safeDuration}s.`, 'success');
    this.onStateChange(this.getSnapshot());

    this.timerId = setInterval(async () => {
      this.remainingSec -= 1;
      if (this.remainingSec <= 0) {
        this.clearTimers();
        this.remainingSec = 0;
        this.flowState = FLOW_STATES.COMPLETED;
        this.cycleCompletedLock = true;
        await this.onPumpControl(false, 'Irrigation timer completed');
        this.onLog('Irrigation timer finished. Physical Pump turned OFF automatically.', 'success');
        this.onStateChange(this.getSnapshot());
      } else {
        this.onStateChange(this.getSnapshot());
      }
    }, 1000);
  }
}
