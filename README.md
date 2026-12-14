# 🌱 ShetiMitra AI – Smart Farming Assistant

A simple, responsive, bilingual (**English / मराठी**) web application built for a **school-level science exhibition (Classes 7–8)** that connects to an **Arduino UNO R3** physical working model using the **Web Serial API** and fetches live local weather forecasts from **Open-Meteo**.

---

## ✨ Key Features

- **Farmer Registration & Farm Setup**:
  - Crops: **Cotton (कापूस)**, **Sugarcane (ऊस)**, **Maize (मका)** with crop-specific growth stages.
  - Soil types: **Black**, **Red**, **Sandy**, and **Loamy** (entered by the farmer; the moisture sensor does *not* measure soil quality, pH, or nutrients).
  - Village/city weather lookup via **Open-Meteo API** (free, no API key needed).
- **Two Operating Modes**:
  - **Automatic AI Mode**: Runs the 4-step water-management flow and starts the pump automatically when safe.
  - **Suggestion Mode**: Displays the AI recommendation and waits for the farmer to click **Approve & Start Irrigation**.
- **Transparent Crop-Aware AI Decision Engine**:
  - Combines soil moisture, weather forecast (rain probability, rainfall amount, timing), crop type, growth stage, and soil type using transparent demonstration rules (not a trained ML model).
  - Recommendations: *Irrigate Now*, *Wait for Expected Rain*, *Soil Moisture Is Sufficient*, *Check Drainage*, and *Insufficient Data – Check Sensor*.
- **4-Step Water Management Flow (Single-Pump Architecture)**:
  1. AI Decision Engine checks if irrigation is needed.
  2. Checks simulated **Farm Lake** level.
  3. If the Lake is low, checks simulated **Well** level and runs a **simulated Well → Lake refill countdown** (*physical pump stays OFF*). If both are low, stops and alerts.
  4. Once the Lake is sufficient, runs the **single physical pump (Pin D8)** for a configurable timer and shuts OFF automatically.
- **Hardware Safety First**:
  - Works offline/without hardware in **Simulation Mode** and connects to Arduino UNO R3 in **Hardware Mode**.
  - Prominent **EMERGENCY STOP** button, max motor runtime limit (60s), communication-loss watchdog (5s), and no auto-restart on USB reconnect.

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

### 3. Build for Production (Optional)
```bash
npm run build
```

---

## 🔌 How the Application Controls the Physical Pump

1. **Sensors & Data**: In **Hardware Mode**, the Arduino UNO R3 reads the analog soil moisture sensor on pin **`A0`** every 1 second and sends `SENSOR:RAW=...,PCT=...,VALID=1,PUMP=OFF` over USB Serial (`9600` baud).
2. **Decision & Water Flow**: The web app combines that moisture reading with the Open-Meteo rainfall forecast and crop/soil/stage rules.
3. **MOSFET Pump Control**: When irrigation is approved (and the simulated Farm Lake has sufficient water), the web app sends `PUMP:ON` over USB Serial.
4. **Safe Switching**: Arduino sets digital pin **`D8`** `HIGH`, which switches an **N-Channel MOSFET driver module** connected to a **separate pump power supply**. The pump is **never** wired directly to an Arduino pin.
5. **Auto-Stop & Safety Watchdog**:
   - The web app sends `PUMP:OFF` automatically when the irrigation timer finishes.
   - The web app sends a `PING` heartbeat every 1.5 seconds. If USB is disconnected or the browser tab closes, Arduino detects the missing heartbeat within **5 seconds** and forces pin **`D8` LOW (OFF)**.
   - Arduino also enforces a hard **60-second maximum motor runtime**.

---

## 📚 Additional Guides

- [Hardware Wiring & Arduino USB Connection Guide](docs/HARDWARE_WIRING_AND_USB_GUIDE.md)
- [Exhibition Demo Guide (6 Predefined Scenarios)](docs/EXHIBITION_DEMO_GUIDE.md)
- Arduino Sketch: [`ShetiMitra_Controller/ShetiMitra_Controller.ino`](ShetiMitra_Controller/ShetiMitra_Controller.ino)
