# 🔌 Hardware Wiring & Arduino USB Connection Guide

## 1. Required Components
- **Arduino UNO R3** + USB-B Cable
- **LM393-Based Soil Moisture Sensor** (with analog output `A0`)
- **Single-Channel 5V Relay Module** (**Active-LOW**: `LOW = Relay ON`, `HIGH = Relay OFF`)
- **9V DC Water Pump** (Red = Positive `+`, Black = Negative `-`)
- **Separate 9V Demonstration Power Supply / Battery** for the pump
- **Flyback Diode** (e.g., `1N4007` across pump terminals, cathode to `+`) for motor spike suppression
- **Optional Piezo Buzzer** (`D9` `+`, `GND` `-`)
- Jumper wires & breadboard

---

## 2. Wiring Connections

> ⚠️ **ELECTRICAL SAFETY RULES:**
> 1. **NEVER** power the 9V DC water pump directly from an Arduino I/O pin or Arduino `5V` pin! Always switch the separate 9V motor supply through the relay contacts (**`COM`** and **`NO`**).
> 2. Verify your relay module's printed contact current rating (e.g., `10A 30VDC`) before connecting any load.
> 3. Place a **flyback diode** (`1N4007`) across the pump terminals (striped/cathode side to Pump `+`, anode to Pump `-`) to protect the relay contacts and Arduino from inductive voltage spikes when the motor switches off.
> 4. **Simulated Water Tanks**: Farm Lake and Well water levels are **simulated in software** — no physical water-level sensors are installed on the tanks.

| Component | Pin / Terminal | Connect To |
| :--- | :--- | :--- |
| **Soil Moisture Sensor** | `VCC` | Arduino **`5V`** |
| **Soil Moisture Sensor** | `GND` | Arduino **`GND`** |
| **Soil Moisture Sensor** | `A0` (Analog Output) | Arduino **`A0`** |
| **5V Relay Module** | `VCC` | Arduino **`5V`** |
| **5V Relay Module** | `GND` | Arduino **`GND`** |
| **5V Relay Module** | `IN` | Arduino **`D7`** *(Active-LOW: `LOW = ON`, `HIGH = OFF`)* |
| **9V Pump Supply** | `Battery +` | Relay **`COM`** |
| **9V DC Water Pump** | `Red Wire (+)` | Relay **`NO`** *(Normally Open; leave `NC` disconnected)* |
| **9V DC Water Pump** | `Black Wire (-)` | 9V Battery **`-`** |
| **Optional Buzzer** | `+` / `-` | Arduino **`D9`** / Arduino **`GND`** |

---

## 3. Uploading the Arduino Sketch

1. Install **Arduino IDE** (v1.8 or v2.x).
2. Open [`ShetiMitra_Controller/ShetiMitra_Controller.ino`](../ShetiMitra_Controller/ShetiMitra_Controller.ino).
3. In Arduino IDE:
   - Go to **Tools → Board** and select **Arduino Uno**.
   - Go to **Tools → Port** and select your Arduino's COM port (e.g., `COM7`).
4. Click **Upload** (→).
5. Once uploaded, **close the Arduino Serial Monitor** (only one application can access the USB COM port at a time).

---

## 4. Connecting Arduino to ShetiMitra AI via USB

1. Start the web app (`npm run dev` or `npm.cmd run dev`) and open `http://localhost:5173` in **Google Chrome** or **Microsoft Edge**.
2. Plug the Arduino UNO R3 into your laptop via USB.
3. Click **Hardware Mode** in the top header.
4. Click **Connect Arduino**, choose your Arduino UNO R3 USB port (e.g., `COM7`), and click **Connect**.
5. Confirm:
   - `Arduino Connection: CONNECTED` and `Live Data: RECEIVING` appear.
   - Soil Moisture shows the pulsing green dot, **LIVE SENSOR**, `Raw ADC`, moisture `%`, `Pump Status: OFF`, and `Arduino State`.
   - At connection, the physical relay remains **OFF** until fresh valid telemetry arrives and either the farmer approves (**Suggestion Mode**) or **Automatic AI Mode** starts a **10-second** cycle.

---

## 5. Calibrating Your Soil Sensor (Optional)

In `ShetiMitra_Controller.ino`, adjust these calibration constants if your sensor reads different dry/wet numbers:
```cpp
const int SOIL_DRY_RAW = 850; // Reading in dry air / dry soil
const int SOIL_WET_RAW = 350; // Reading in wet soil / cup of water
```
Read the **Raw ADC** value displayed on the Soil Moisture card when dry vs. dipped in water, update those constants, and re-upload.
