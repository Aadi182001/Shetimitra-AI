# 🌱 ShetiMitra AI – Smart Farming Assistant

A simple, responsive, bilingual (**English / मराठी**) web application built for a **school-level science exhibition (Classes 7–8)** that connects to an **Arduino UNO R3** physical working model using the **Web Serial API** and controls a **9V DC water pump** via a **5V Active-LOW relay module (Pin D7)**.

---

## ✨ Key Features

- **Farm Profile**:
  - Crops: **Cotton (कापूस)**, **Sugarcane (ऊस)**, **Maize (मका)** with crop-specific growth stages.
  - Soil types: **Black**, **Red**, **Sandy**, and **Loamy** (entered by the farmer; the moisture sensor does *not* measure soil quality, pH, or nutrients).
  - Village/city weather lookup via **Open-Meteo API** in Simulation Mode, plus 3 selectable demonstration weather presets in Hardware Mode.
- **Two Independent Operating Modes (Fixed 10-Second Irrigation Cycle)**:
  - **Suggestion Mode (Default)**: Displays the AI recommendation and waits for the farmer to click **Approve & Start Irrigation** before running the pump for **10 seconds**.
  - **Automatic AI Mode**: Automatically runs the 4-step water check and runs the pump for **10 seconds** when all conditions pass, then locks to prevent repeated cycles until conditions change.
- **Transparent Crop-Aware AI Decision Engine**:
  - Combines soil moisture, weather forecast (rain probability, rainfall amount, timing), crop type, growth stage, and soil type using transparent demonstration rules (not a trained ML model).
  - Recommendations: *Irrigate Now*, *Wait for Expected Rain*, *Soil Moisture Is Sufficient*, *Check Drainage*, and *Insufficient Data – Check Sensor*.
- **4-Step Water Management Flow (Simulated Tanks + One Physical Pump)**:
  1. AI Decision Engine checks if irrigation is needed.
  2. Checks **simulated** Farm Lake level *(no physical water-level sensor installed)*.
  3. If the Lake is low, checks **simulated** Well level and runs a **simulated Well → Lake refill countdown** (*physical pump stays OFF*). If both are low, stops and alerts.
  4. Once the Lake is sufficient, runs the **single physical pump (Arduino Pin D7 relay)** for a **fixed 10-second cycle** and stops automatically.
- **Hardware Safety First**:
  - Works offline/without hardware in **Simulation Mode** and connects to Arduino UNO R3 in **Hardware Mode**.
  - Prominent **EMERGENCY STOP** button (immediately sends `PUMP:OFF` and locks out restart), whitelisted serial commands only, 5-second USB heartbeat watchdog, and independent 10-second Arduino firmware runtime cutoff.

---

## 🚀 Setup & Installation Instructions

### Prerequisites
- **Node.js** (v18 or newer) — check with `node -v`
- **Google Chrome** or **Microsoft Edge** (desktop/laptop) — required for the **Web Serial API** when connecting Arduino over USB. *(Simulation Mode works in any modern browser.)*

### 1. Install Dependencies
Open a terminal in the project folder (`shetimitra_AI`) and run:
```bash
npm install
```
*(On Windows PowerShell if `npm` script execution is restricted, run `npm.cmd install`.)*

### 2. Start the Local Development Server
```bash
npm run dev
```
*(Or `npm.cmd run dev` on Windows PowerShell.)*

Open the printed local URL (typically `http://localhost:5173`) in Google Chrome or Microsoft Edge.

### 3. Run Automated Tests & Build
```bash
npm test
npm run build
```

---

## 🔌 How the Application Controls the Physical Pump

1. **Sensors & Telemetry**: In **Hardware Mode**, the Arduino UNO R3 reads the LM393-based analog soil moisture sensor on pin **`A0`** every 1 second and sends `SENSOR:RAW=...,PCT=...,VALID=1,PUMP=OFF,STATE=...` over USB Serial (`9600` baud).
2. **Decision & Water Flow**: The web app combines that live moisture reading with the demonstration weather forecast, crop/soil/stage rules, and simulated Farm Lake/Well levels.
3. **Relay Pump Control (`D7`, Active-LOW)**:
   - In **Suggestion Mode**, clicking **Approve & Start Irrigation** revalidates sensor freshness, decision, and lake water level, then sends `PUMP:ON`.
   - In **Automatic AI Mode**, once fresh valid telemetry confirms irrigation is needed and the lake is ready, the app sends `PUMP:ON` automatically.
   - Arduino drives pin **`D7` LOW** to energize the Active-LOW 5V relay, closing **`COM` → `NO`** to power the 9V pump from its separate battery supply.
4. **Fixed 10-Second Auto-Stop & Watchdogs**:
   - The web app displays a live 10-second countdown and sends `PUMP:OFF` automatically when the timer reaches `0` (setting `D7 HIGH`).
   - The web app sends a `PING` heartbeat every ~1.5 seconds. If USB disconnects or the tab closes, Arduino stops the pump within **5 seconds** (`ALERT:COMM_LOST_PUMP_OFF`).
   - Even if the browser fails to send `PUMP:OFF`, Arduino independently shuts off the relay after **10 seconds** (`ALERT:PUMP_TIMEOUT_10S_PUMP_OFF`).

---

## 📚 Additional Guides

- [Hardware Wiring & Arduino USB Connection Guide](docs/HARDWARE_WIRING_AND_USB_GUIDE.md)
- [Exhibition Demo Guide (6 Predefined Scenarios)](docs/EXHIBITION_DEMO_GUIDE.md)
- Arduino Sketch: [`ShetiMitra_Controller/ShetiMitra_Controller.ino`](ShetiMitra_Controller/ShetiMitra_Controller.ino)
