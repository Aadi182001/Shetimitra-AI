/*
  ==============================================================================
  ShetiMitra AI - Smart Farming Assistant (Arduino UNO R3 Controller)
  File: ShetiMitra_Controller.ino
  ==============================================================================

  PURPOSE:
  This sketch connects the physical science-exhibition model (soil moisture
  sensor + water pump via MOSFET driver + optional buzzer) to the ShetiMitra AI
  web application over USB using the Web Serial API (9600 baud).

  HARDWARE SAFETY WARNINGS (READ BEFORE WIRING):
  1. NEVER connect a DC water pump directly to an Arduino pin! Arduino pins can
     only supply ~20-40 mA, which will permanently damage the UNO R3.
  2. ALWAYS use a properly rated N-Channel logic-level MOSFET driver module
     (e.g., IRF520 / IRLZ44N module with flyback diode across the pump).
  3. Power the water pump from a SEPARATE external DC power supply (e.g., 5V/12V
     battery pack or adapter), sharing only the common GND with Arduino.
  4. Pump stays OFF by default on power-up, reset, or USB disconnect.
  5. Built-in safety timers turn the pump OFF if communication is lost (>5s)
     or if maximum continuous runtime (60s) is exceeded.

  PIN CONNECTIONS:
  - A0 : Soil Moisture Sensor (Analog Output)
  - D8 : Pump Control Output (connected to MOSFET Driver Signal / Gate input)
  - D9 : Optional Piezo Buzzer (+ pin; - pin to GND)
  - D13: Built-in LED (mirrors pump ON/OFF state)

  SERIAL PROTOCOL (9600 Baud, Newline '\n' terminated):
  - Arduino -> Web App (every 1000 ms):
      SENSOR:RAW=<0-1023>,PCT=<0-100>,VALID=<0|1>,PUMP=<ON|OFF>
  - Web App -> Arduino:
      PUMP:ON     -> Turn pump ON (resets safety timers)
      PUMP:OFF    -> Turn pump OFF immediately
      PING        -> Keep-alive heartbeat (sent every 1.5s while connected)
      BUZZ:ALERT  -> Short warning beep
      BUZZ:OK     -> Short confirmation beep
  ==============================================================================
*/

// --- Pin Definitions ---
const int SOIL_SENSOR_PIN = A0;
const int PUMP_PIN        = 8;           // Dedicated pump control output pin (D8)
const int BUZZER_PIN      = 9;           // Optional buzzer alert pin (D9)
const int STATUS_LED_PIN  = LED_BUILTIN; // Pin 13 onboard LED

// --- Sensor Calibration Constants (Adjust for your physical sensor) ---
// Capacitive Soil Moisture Sensor v1.2 typical readings:
//   Dry air / very dry soil ~ 800 - 900
//   Wet soil / water        ~ 300 - 400
const int SOIL_DRY_RAW = 850;
const int SOIL_WET_RAW = 350;

// Thresholds to detect disconnected/shorted sensor wiring
const int SENSOR_MIN_VALID = 15;
const int SENSOR_MAX_VALID = 1010;

// --- Safety Timers ---
const unsigned long SENSOR_SEND_INTERVAL_MS = 1000;  // Send reading every 1 second
const unsigned long COMM_TIMEOUT_MS         = 5000;  // Turn pump OFF if no PING for 5s
const unsigned long MAX_PUMP_RUNTIME_MS     = 60000; // Hard safety cap: 60 seconds

// --- Internal State Variables ---
bool pumpIsOn = false;
unsigned long lastSensorSendTime = 0;
unsigned long lastHeartbeatTime  = 0;
unsigned long pumpStartTime      = 0;

String incomingCommand = "";

void setup() {
  // 1. SAFETY FIRST: Force pump OFF before anything else!
  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);

  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);

  // 2. Start USB Serial Communication
  Serial.begin(9600);
  incomingCommand.reserve(64);

  // Brief startup beep to confirm Arduino is ready (pump stays OFF)
  beepBuzzer(1, 80);

  Serial.println("STATUS:READY,PUMP=OFF");
}

void loop() {
  unsigned long now = millis();

  // 1. Read any incoming commands from the Web App
  readSerialCommands(now);

  // 2. Check hardware safety timers if the pump is currently ON
  if (pumpIsOn) {
    // Safety Check A: Communication lost?
    if (now - lastHeartbeatTime > COMM_TIMEOUT_MS) {
      setPumpState(false);
      Serial.println("SAFETY:COMM_LOST_PUMP_OFF");
      beepBuzzer(2, 120);
    }
    // Safety Check B: Exceeded maximum safe motor runtime?
    else if (now - pumpStartTime > MAX_PUMP_RUNTIME_MS) {
      setPumpState(false);
      Serial.println("SAFETY:MAX_RUNTIME_PUMP_OFF");
      beepBuzzer(3, 100);
    }
  }

  // 3. Periodically read soil sensor and report to Web App
  if (now - lastSensorSendTime >= SENSOR_SEND_INTERVAL_MS) {
    lastSensorSendTime = now;
    sendSoilReading();
  }
}

// Reads newline-terminated commands from USB Serial
void readSerialCommands(unsigned long now) {
  while (Serial.available() > 0) {
    char ch = (char)Serial.read();

    if (ch == '\r') {
      continue; // Ignore carriage return
    }

    if (ch == '\n') {
      incomingCommand.trim();
      if (incomingCommand.length() > 0) {
        handleCommand(incomingCommand, now);
      }
      incomingCommand = "";
    } else {
      if (incomingCommand.length() < 60) {
        incomingCommand += ch;
      }
    }
  }
}

// Processes a single command string
void handleCommand(const String& cmd, unsigned long now) {
  // Any valid command counts as active communication
  lastHeartbeatTime = now;

  if (cmd == "PUMP:ON") {
    if (!pumpIsOn) {
      setPumpState(true);
      pumpStartTime = now;
      beepBuzzer(1, 60);
    }
    Serial.println("ACK:PUMP_ON");
  }
  else if (cmd == "PUMP:OFF") {
    setPumpState(false);
    Serial.println("ACK:PUMP_OFF");
  }
  else if (cmd == "PING") {
    Serial.println("ACK:PONG");
  }
  else if (cmd == "BUZZ:ALERT") {
    beepBuzzer(2, 120);
    Serial.println("ACK:BUZZ_ALERT");
  }
  else if (cmd == "BUZZ:OK") {
    beepBuzzer(1, 70);
    Serial.println("ACK:BUZZ_OK");
  }
  else {
    Serial.print("ERR:UNKNOWN_CMD:");
    Serial.println(cmd);
  }
}

// Safely controls the MOSFET gate pin and onboard indicator LED
void setPumpState(bool turnOn) {
  pumpIsOn = turnOn;
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);
  digitalWrite(STATUS_LED_PIN, turnOn ? HIGH : LOW);
}

// Reads analog soil moisture sensor (averaged over 5 samples for stability)
void sendSoilReading() {
  long sum = 0;
  const int samples = 5;
  for (int i = 0; i < samples; i++) {
    sum += analogRead(SOIL_SENSOR_PIN);
    delay(5);
  }
  int rawValue = (int)(sum / samples);

  // Check if sensor reading looks electrically valid
  bool isValid = (rawValue >= SENSOR_MIN_VALID && rawValue <= SENSOR_MAX_VALID);

  // Map raw ADC value to 0% (Dry) .. 100% (Wet)
  int moisturePct = map(rawValue, SOIL_DRY_RAW, SOIL_WET_RAW, 0, 100);
  moisturePct = constrain(moisturePct, 0, 100);

  if (!isValid) {
    moisturePct = 0;
  }

  Serial.print("SENSOR:RAW=");
  Serial.print(rawValue);
  Serial.print(",PCT=");
  Serial.print(moisturePct);
  Serial.print(",VALID=");
  Serial.print(isValid ? 1 : 0);
  Serial.print(",PUMP=");
  Serial.println(pumpIsOn ? "ON" : "OFF");
}

// Plays short non-blocking-style audible alerts on the optional buzzer
void beepBuzzer(int count, int durationMs) {
  for (int i = 0; i < count; i++) {
    digitalWrite(BUZZER_PIN, HIGH);
    delay(durationMs);
    digitalWrite(BUZZER_PIN, LOW);
    if (i < count - 1) {
      delay(80);
    }
  }
}
