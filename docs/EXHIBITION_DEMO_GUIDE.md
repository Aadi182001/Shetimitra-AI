# 🎓 Exhibition Demo Guide – Modes & Scenarios

This guide helps students of **Classes 7 & 8** present **ShetiMitra AI** clearly to visitors and science exhibition judges in both **Simulation Mode** and **Hardware Mode**.

---

## 💡 Quick 30-Second Pitch for Judges

> *"Our project is **ShetiMitra AI**, a smart irrigation assistant for Indian farmers. Instead of running a water pump blindly, it combines **soil moisture** (from our Arduino UNO R3 sensor on `A0`), **weather forecast**, and **crop, soil type, and growth stage** using transparent rules. If the simulated farm lake is low, it simulates refilling from a well first—keeping our physical 9V pump OFF—and supports both **Suggestion Mode** (farmer approval) and **Automatic AI Mode** with a controlled **10-second irrigation cycle** and hardware safety watchdogs."*

---

## ⚙️ Operating Modes (10-Second Physical Irrigation Cycle)

1. **Suggestion Mode (Default)**:
   - Evaluates moisture, weather, crop, soil, and simulated lake/well availability.
   - Displays **Approve & Start Irrigation** when water is needed.
   - Only after the farmer clicks the button does the app send `PUMP:ON`, activate the **D7 Active-LOW relay** for **10 seconds**, and automatically send `PUMP:OFF` (`IRRIGATION COMPLETED`).
2. **Automatic AI Mode**:
   - Uses the exact same AI decision and simulated Lake/Well checks, then starts the **10-second** pump cycle automatically without waiting for button approval.
   - After completion, a cycle-completion lock prevents repeated pump restarts on every incoming 1-second sensor reading until conditions change.

*(Note: Farm Lake and Farm Well levels are simulated in software—no physical water-level sensors are installed on the tanks.)*

---

## 🧪 Step-by-Step Walkthrough of the 6 Simulation Scenarios

Switch to **Simulation Mode**, open **Demo Controls (Student Simulation Panel)**, and click each scenario button in order:

### Scenario 1: Dry Soil + No Rain → Irrigate
- **Setup**: Cotton (Flowering), Black Soil, Soil Moisture **22%**, Clear Weather (0 mm rain, 5% chance), Lake **80%**.
- **What Happens**: AI recommends **Irrigate Now**. Step 2 sees Lake is full (80%). In Suggestion Mode it waits for **Approve & Start Irrigation**; in Automatic Mode it runs the 10-second simulated pump cycle.

### Scenario 2: Dry Soil + Expected Heavy Rain → Wait and Recheck
- **Setup**: Maize (Tasseling), Red Soil, Soil Moisture **24%**, Heavy Rain Expected (**18 mm, 85% chance**).
- **What Happens**: AI recommends **Wait for Expected Rain** and keeps the pump **OFF**.

### Scenario 3: Moist Soil → No Immediate Irrigation
- **Setup**: Sugarcane (Tillering), Loamy Soil, Soil Moisture **58%**, Clear Weather.
- **What Happens**: AI recommends **Soil Moisture Is Sufficient** and keeps the pump **OFF**.

### Scenario 4: Irrigation Required + Lake Full → Run Irrigation Pump
- **Setup**: Sugarcane (Grand Growth), Loamy Soil, Soil Moisture **20%**, Lake **85%**.
- **What Happens**: AI recommends **Irrigate Now**, Lake is sufficient, and the 10-second irrigation cycle runs (after approval in Suggestion Mode, or automatically in Automatic Mode).

### Scenario 5: Irrigation Required + Lake Low + Well Sufficient → Simulate Lake Refill, Then Irrigate
- **Setup**: Cotton (Flowering), Sandy Soil, Soil Moisture **18%**, Lake **15%** (Low), Well **85%** (Sufficient).
- **What Happens**: Simulated Well → Lake refill countdown runs first (**pump stays OFF**). Once Lake refills, the 10-second irrigation stage begins.

### Scenario 6: Irrigation Required + Lake Low + Well Low → Stop & Display Insufficient Water
- **Setup**: Maize (Tasseling), Sandy Soil, Soil Moisture **18%**, Lake **12%** (Low), Well **10%** (Low).
- **What Happens**: System stops safely, keeps the pump **OFF**, and displays an insufficient-water alert.

---

## 🌐 Marathi Language & Emergency Stop Demo
- Click **🌐 मराठी** in the top header at any time to demonstrate simple Marathi farmer recommendations.
- In **Hardware Mode**, while the physical pump is **ON**, click **🛑 EMERGENCY STOP** to send `PUMP:OFF` immediately, halt the countdown, and lock out restart until **Reset Safety Halt** is clicked.
