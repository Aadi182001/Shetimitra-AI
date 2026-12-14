# 🎓 Exhibition Demo Guide – 6 Predefined Scenarios

This guide helps students of **Classes 7 & 8** present **ShetiMitra AI** clearly to visitors and science exhibition judges.

---

## 💡 Quick 30-Second Pitch for Judges

> *"Our project is **ShetiMitra AI**, a smart irrigation assistant for Indian farmers. Instead of running a water pump on a fixed timer, it combines **soil moisture**, **live Open-Meteo rain forecasts**, and **crop, soil type, and growth stage** using transparent rules. If the farm lake is empty, it simulates refilling from a well first—keeping our single physical pump OFF until water is ready in the lake—and supports both Automatic AI Mode and Farmer Suggestion Mode with hardware safety."*

---

## 🧪 Step-by-Step Walkthrough of the 6 Scenarios

Scroll to the **Exhibition Demonstration Controls (Simulated Inputs)** card and click each scenario button in order:

### Scenario 1: Dry Soil + No Rain → Irrigate
- **Setup**: Cotton (Flowering), Black Soil, Soil Moisture **22%**, Clear Weather (0 mm rain, 5% chance), Lake **80%**.
- **What Happens**:
  - AI Decision Engine recommends **Irrigate Now**.
  - Step 2 finds the Lake is full (80%).
  - In **Automatic AI Mode**, the pump turns **ON** for the configured timer and waters the crop plot, then shuts OFF automatically.
- **Key Point for Judges**: Shows basic smart irrigation when soil is dry and no rain is coming.

### Scenario 2: Dry Soil + Expected Heavy Rain → Wait and Recheck
- **Setup**: Maize (Tasseling), Red Soil, Soil Moisture **24%**, Heavy Rain Expected (**18 mm, 85% chance**).
- **What Happens**:
  - Even though soil is dry, AI recommends **Wait for Expected Rain**.
  - Physical pump stays **OFF**.
- **Key Point for Judges**: Saves water and electricity by checking the weather forecast before irrigating!

### Scenario 3: Moist Soil → No Immediate Irrigation
- **Setup**: Sugarcane (Tillering), Loamy Soil, Soil Moisture **58%**, Clear Weather.
- **What Happens**:
  - AI sees moisture is already inside the healthy range and recommends **Soil Moisture Is Sufficient**.
  - Physical pump stays **OFF**.
- **Key Point for Judges**: Prevents over-watering and root damage.

### Scenario 4: Irrigation Required + Lake Full → Run Irrigation Pump
- **Setup**: Sugarcane (Grand Growth), Loamy Soil, Soil Moisture **20%**, Lake **85%**.
- **What Happens**:
  - AI recommends **Irrigate Now**.
  - Step 2 sees Lake (85% ≥ 30%) has enough water, skips Well refill, and starts irrigation directly.
  - *(Try toggling **Suggestion Mode** first to show the farmer clicking **Approve & Start Irrigation**!)*

### Scenario 5: Irrigation Required + Lake Low + Well Sufficient → Simulate Lake Refill, Then Irrigate
- **Setup**: Cotton (Flowering), Sandy Soil, Soil Moisture **18%**, Lake **15%** (Low), Well **85%** (Sufficient).
- **What Happens**:
  - AI recommends **Irrigate Now**.
  - Step 2 sees Lake is low (15% < 30%).
  - Step 3 checks Well (85% ≥ 30%) and starts the **Simulated Well → Lake Refill Animation + Countdown**.
  - **Notice**: During the refill countdown, the **Physical Pump stays OFF**!
  - Once the countdown ends, the Lake level rises, and **only then** does the physical irrigation pump turn **ON**.
- **Key Point for Judges**: Demonstrates how one physical pump model accurately represents a two-stage water source system.

### Scenario 6: Irrigation Required + Lake Low + Well Low → Stop & Display Insufficient Water
- **Setup**: Maize (Tasseling), Sandy Soil, Soil Moisture **18%**, Lake **12%** (Low), Well **10%** (Low).
- **What Happens**:
  - AI recommends **Irrigate Now**.
  - Step 2 finds Lake is low; Step 3 finds Well is also low.
  - The system **stops safely**, keeps the pump **OFF**, and shows a red alert: *"Alert: Both Farm Lake and Well have insufficient water!"*
- **Key Point for Judges**: Protects the water pump from running dry (dry-run protection).

---

## 🌐 Marathi Language & Emergency Stop Demo
- Click **🌐 मराठी** in the top bar at any time to demonstrate farmer-friendly Marathi recommendations.
- While the pump is **ON**, click **🛑 EMERGENCY STOP** to show instant motor shutdown and safety lockout.
