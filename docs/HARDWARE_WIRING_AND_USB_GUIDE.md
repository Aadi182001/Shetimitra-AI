# 🔌 Hardware Wiring & Arduino USB Connection Guide

## 1. Required Components
- **Arduino UNO R3** + USB-B Cable
- **Soil Moisture Sensor** (Capacitive v1.2 recommended, or resistive module)
- **N-Channel Logic-Level MOSFET Driver Module** (e.g., IRF520 / IRLZ44N module) + **Flyback Diode** (1N4007 across pump terminals if not built into driver)
- **5V / 12V Mini DC Water Pump** (Submersible or inline)
- **Separate External Power Supply** for the pump (e.g., 5V 2A adapter or 9V/12V battery pack)
- **Optional Piezo Buzzer** (active 5V buzzer for alert beeps)
- Jumper wires & breadboard

---

## 2. Wiring Connections

> ⚠️ **CRITICAL SAFETY RULE:**
> **NEVER** connect the water pump directly to an Arduino digital pin (`D8`) or Arduino's `5V` pin! Motor current can permanently damage the Arduino UNO R3. Always use a **MOSFET driver** and a **separate external power supply** for the pump.

| Component | Pin on Component | Connect To Arduino / Power |
| :--- | :--- | :--- |
| **Soil Moisture Sensor** | `VCC` | Arduino `5V` |
| **Soil Moisture Sensor** | `GND` | Arduino `GND` |
| **Soil Moisture Sensor** | `AOUT` / `SIG` | Arduino **`A0`** |
| **MOSFET Driver Module** | `SIG` / `IN` | Arduino **`D8`** |
| **MOSFET Driver Module** | `GND` | Arduino **`GND`** *(Common Ground)* |
| **MOSFET Driver Module** | `V+ / VIN` | External Pump Power **`+`** |
| **MOSFET Driver Module** | `GND (Power)` | External Pump Power **`-`** *(shared with Arduino GND)* |
| **DC Water Pump** | `Pump +` / `Pump -` | MOSFET Output **`OUT+` / `OUT-`** *(with flyback diode)* |
| **Optional Buzzer** | `+` (Positive) | Arduino **`D9`** |
| **Optional Buzzer** | `-` (Negative) | Arduino **`GND`** |

---

## 3. Uploading the Arduino Sketch

1. Install **Arduino IDE** (v1.8 or v2.x).
2. Open the file:
   `ShetiMitra_Controller/ShetiMitra_Controller.ino`
3. In Arduino IDE:
   - Go to **Tools → Board** and select **Arduino Uno**.
   - Go to **Tools → Port** and select your Arduino's COM port (e.g., `COM3`, `COM4`, or `/dev/ttyACM0`).
4. Click **Upload** (→).
5. Once uploaded, **close the Arduino Serial Monitor** (only one program can use the USB port at a time!).

---

## 4. Connecting Arduino to ShetiMitra AI via USB

1. Start the web app (`npm run dev`) and open it in **Google Chrome** or **Microsoft Edge**.
2. Plug the Arduino UNO R3 into your laptop using the USB cable.
3. In the top bar of **ShetiMitra AI**, click **🔌 Connect Arduino (USB)**.
4. Select your **Arduino UNO (COMx)** port in the browser popup and click **Connect**.
5. Notice the top status badge switches to **HARDWARE MODE (ARDUINO)** and **Arduino Connected (USB)**, and the soil moisture card displays the **LIVE SENSOR** badge along with Raw ADC values.
6. **Safety Check**: When Arduino connects, the pump always remains **OFF** by default and will **not** auto-start on reconnect until you approve or trigger a fresh check.

---

## 5. Calibrating Your Soil Sensor (Optional)

In `ShetiMitra_Controller.ino`, you can adjust these two lines if your sensor reads different dry/wet numbers:
```cpp
const int SOIL_DRY_RAW = 850; // Reading in dry air / dry soil
const int SOIL_WET_RAW = 350; // Reading in wet soil / cup of water
```
To test: connect Arduino in ShetiMitra AI and read the **Raw ADC** number displayed on the Soil Moisture card when dry vs. dipped in moist soil, then update those constants and re-upload.
