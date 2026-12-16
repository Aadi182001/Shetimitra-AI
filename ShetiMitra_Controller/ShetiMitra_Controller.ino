/*
  ==============================================================================
  ShetiMitra AI - Smart Farming Assistant (Arduino UNO R3 Controller)
  File: ShetiMitra_Controller.ino
  ==============================================================================

  PURPOSE:
  Connects the physical exhibition model (LM393-based analog soil moisture
  sensor + Active-LOW 5V single-channel relay + 9V DC water pump) to the
  ShetiMitra AI web application over USB Serial (9600 baud).

  Arduino does NOT start the pump autonomously on soil moisture alone. The
  ShetiMitra AI web application combines soil moisture, weather forecast, crop,
  soil type, and growth stage, and sends explicit PUMP:ON / PUMP:OFF commands.

  ACTUAL HARDWARE CONNECTIONS:
  - Soil Sensor VCC -> Arduino 5V
  - Soil Sensor GND -> Arduino GND
  - Soil Sensor A0  -> Arduino A0
  - Relay VCC       -> Arduino 5V
  - Relay GND       -> Arduino GND
  - Relay IN        -> Arduino D7 (Active-LOW: LOW = Relay ON, HIGH = Relay OFF)
  - 9V Pump Supply  -> Switched via Relay COM and NO terminals (NC disconnected)
  - Optional Buzzer -> Arduino D9 (+), GND (-)

  ELECTRICAL SAFETY NOTES:
  - Check your relay module's contact current rating before powering heavier loads.
  - Use a separate 9V pump battery/supply switched through Relay COM & NO.
  - Add a flyback diode (e.g., 1N4007, cathode to +) across the DC pump terminals
    to suppress inductive voltage spikes when the relay opens.
  - Relay stays OFF at boot, reset, USB disconnect (>5s), or after 10s max runtime.

  SERIAL PROTOCOL (9600 Baud, Newline '\n' terminated):
  - Arduino -> Web App:
      SENSOR:RAW=<0-1023>,PCT=<0-100>,VALID=<0|1>,PUMP=<ON|OFF>,STATE=<state>
      EVENT:PUMP_STARTED
      EVENT:PUMP_STOPPED
      ACK:PUMP_ON / ACK:PUMP_OFF / ACK:PONG / ACK:BUZZ_ALERT / ACK:BUZZ_OK
      ALERT:COMM_LOST_PUMP_OFF
      ALERT:PUMP_TIMEOUT_10S_PUMP_OFF
  - Web App -> Arduino:
      PUMP:ON     -> Activate relay (starts 10s safety timer; ignored if already ON)
      PUMP:OFF    -> Deactivate relay immediately
      PING        -> Keep-alive heartbeat (sent every ~1.5s while connected)
      BUZZ:ALERT  -> Optional warning beep
      BUZZ:OK     -> Optional confirmation beep
  ==============================================================================
*/

// --- Pin Definitions ---
const int SOIL_SENSOR_PIN = A0;
const int RELAY_PIN       = 7;           // Relay IN connected to Digital Pin D7
const int BUZZER_PIN      = 9;           // Optional piezo buzzer on D9
const int STATUS_LED_PIN  = LED_BUILTIN; // Pin 13 onboard LED mirrors pump state

// --- Active-LOW Relay Logic ---
const int RELAY_ON  = LOW;
const int RELAY_OFF = HIGH;

// --- Sensor Calibration Constants (Adjust for your LM393 / analog sensor) ---
// Typical analog soil moisture readings:
//   Dry air / dry soil ~ 850
//   Wet soil / water   ~ 350
const int SOIL_DRY_RAW = 850;
const int SOIL_WET_RAW = 350;

// Thresholds to detect disconnected or shorted sensor wiring
const int SENSOR_MIN_VALID = 15;
const int SENSOR_MAX_VALID = 1010;

// --- Safety Timers (milliseconds) ---
const unsigned long SENSOR_SEND_INTERVAL_MS = 1000;  // Send telemetry every 1s
const unsigned long COMM_TIMEOUT_MS         = 5000;  // Stop pump if no PING for >5s
const unsigned long MAX_PUMP_RUNTIME_MS     = 10000; // Independent 10s max cycle timer

// --- Internal State Variables ---
bool pumpIsOn = false;
int lastRawValue = 0;
int lastMoisturePct = 0;
bool lastSensorValid = false;

unsigned long lastSensorSendTime = 0;
unsigned long lastHeartbeatTime  = 0;
unsigned long pumpStartTime      = 0;

String incomingCommand = "";

void setup() {
  // 1. SAFETY FIRST: Pre-load HIGH (OFF) before setting OUTPUT to avoid boot glitch
  digitalWrite(RELAY_PIN, RELAY_OFF);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF);

  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);

  // 2. Initialize USB Serial Communication at 9600 baud
  Serial.begin(9600);
  incomingCommand.reserve(64);

  beepBuzzer(1, 60);
  Serial.println("STATUS:READY,PUMP=OFF,STATE=STANDBY");
}

void loop() {
  unsigned long now = millis();

  // 1. Process incoming commands from the Web Application
  readSerialCommands(now);

  // 2. Enforce independent hardware safety timers while pump is ON
  if (pumpIsOn) {
    // Safety Check A: Communication lost (> 5 seconds without PING or command)
    if (now - lastHeartbeatTime > COMM_TIMEOUT_MS) {
      setPumpState(false);
      Serial.println("EVENT:PUMP_STOPPED");
      Serial.println("ALERT:COMM_LOST_PUMP_OFF");
      beepBuzzer(2, 120);
    }
    // Safety Check B: Independent 10-second maximum irrigation runtime
    else if (now - pumpStartTime >= MAX_PUMP_RUNTIME_MS) {
      setPumpState(false);
      Serial.println("EVENT:PUMP_STOPPED");
      Serial.println("ALERT:PUMP_TIMEOUT_10S_PUMP_OFF");
      beepBuzzer(3, 90);
    }
  }

  // 3. Periodically sample soil moisture sensor and emit telemetry
  if (now - lastSensorSendTime >= SENSOR_SEND_INTERVAL_MS) {
    lastSensorSendTime = now;
    sendSoilReading();
  }
}

void readSerialCommands(unsigned long now) {
  while (Serial.available() > 0) {
    char ch = (char)Serial.read();
    if (ch == '\r') {
      continue;
    }

    if (ch == '\n') {
      incomingCommand.trim();
      if (incomingCommand.length() > 0) {
        handleCommand(incomingCommand, now);
      }
      incomingCommand = "";
    } else if (incomingCommand.length() < 60) {
      incomingCommand += ch;
    }
  }
}

void handleCommand(const String& cmd, unsigned long now) {
  // Any recognized serial command refreshes the communication watchdog
  if (cmd == "PUMP:ON") {
    lastHeartbeatTime = now;
    // IMPORTANT: Do NOT reset or extend pumpStartTime if pump is already running
    if (!pumpIsOn) {
      pumpStartTime = now;
      setPumpState(true);
      Serial.println("EVENT:PUMP_STARTED");
      beepBuzzer(1, 60);
    }
    Serial.println("ACK:PUMP_ON");
  }
  else if (cmd == "PUMP:OFF") {
    lastHeartbeatTime = now;
    if (pumpIsOn) {
      setPumpState(false);
      Serial.println("EVENT:PUMP_STOPPED");
    }
    Serial.println("ACK:PUMP_OFF");
  }
  else if (cmd == "PING") {
    lastHeartbeatTime = now;
    Serial.println("ACK:PONG");
  }
  else if (cmd == "BUZZ:ALERT") {
    lastHeartbeatTime = now;
    beepBuzzer(2, 100);
    Serial.println("ACK:BUZZ_ALERT");
  }
  else if (cmd == "BUZZ:OK") {
    lastHeartbeatTime = now;
    beepBuzzer(1, 60);
    Serial.println("ACK:BUZZ_OK");
  }
  else {
    Serial.print("ERR:UNKNOWN_CMD:");
    Serial.println(cmd);
  }
}

void setPumpState(bool turnOn) {
  pumpIsOn = turnOn;
  digitalWrite(RELAY_PIN, turnOn ? RELAY_ON : RELAY_OFF);
  digitalWrite(STATUS_LED_PIN, turnOn ? HIGH : LOW);
}

const char* determineStateLabel() {
  if (!lastSensorValid) {
    return "SENSOR_FAULT";
  }
  if (pumpIsOn) {
    return "IRRIGATING";
  }
  if (lastMoisturePct < 35) {
    return "DRY_NEED_WATER";
  }
  return "MOISTURE_OK";
}

void sendSoilReading() {
  long sum = 0;
  const int samples = 5;
  for (int i = 0; i < samples; i++) {
    sum += analogRead(SOIL_SENSOR_PIN);
    delay(5);
  }
  lastRawValue = (int)(sum / samples);

  lastSensorValid = (lastRawValue >= SENSOR_MIN_VALID && lastRawValue <= SENSOR_MAX_VALID);

  int pct = map(lastRawValue, SOIL_DRY_RAW, SOIL_WET_RAW, 0, 100);
  lastMoisturePct = lastSensorValid ? constrain(pct, 0, 100) : 0;

  Serial.print("SENSOR:RAW=");
  Serial.print(lastRawValue);
  Serial.print(",PCT=");
  Serial.print(lastMoisturePct);
  Serial.print(",VALID=");
  Serial.print(lastSensorValid ? 1 : 0);
  Serial.print(",PUMP=");
  Serial.print(pumpIsOn ? "ON" : "OFF");
  Serial.print(",STATE=");
  Serial.println(determineStateLabel());
}

void beepBuzzer(int count, int durationMs) {
  for (int i = 0; i < count; i++) {
    digitalWrite(BUZZER_PIN, HIGH);
    delay(durationMs);
    digitalWrite(BUZZER_PIN, LOW);
    if (i < count - 1) {
      delay(70);
    }
  }
}
