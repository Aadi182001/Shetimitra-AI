/**
 * 6 Predefined Exhibition Demonstration Scenarios for ShetiMitra AI.
 * Designed for Class 7 & 8 students to demonstrate every AI & water-management branch.
 */

export const DEMO_SCENARIOS = [
  {
    id: 'scenario_1',
    number: 1,
    titleEn: 'Dry Soil + No Rain → Irrigate',
    titleMr: 'कोरडी जमीन + पाऊस नाही → सिंचन करा',
    expectedEn: 'AI recommends Irrigate Now and starts irrigation (Lake is full).',
    expectedMr: 'AI "आता सिंचन करा" सुचवतो आणि सिंचन सुरू होते.',
    moisturePct: 22,
    weatherPreset: 'clear',
    lakePct: 80,
    wellPct: 85,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  },
  {
    id: 'scenario_2',
    number: 2,
    titleEn: 'Dry Soil + Heavy Rain Expected → Wait',
    titleMr: 'कोरडी जमीन + मुसळधार पाऊस → प्रतीक्षा करा',
    expectedEn: 'AI recommends Wait for Expected Rain and keeps pump OFF.',
    expectedMr: 'AI "पावसाची प्रतीक्षा करा" सुचवतो आणि मोटर बंद ठेवतो.',
    moisturePct: 24,
    weatherPreset: 'heavy_rain',
    lakePct: 75,
    wellPct: 80,
    cropId: 'maize',
    stageId: 'tasseling',
    soilId: 'red'
  },
  {
    id: 'scenario_3',
    number: 3,
    titleEn: 'Moist Soil → No Immediate Irrigation',
    titleMr: 'ओलसर / मध्यम जमीन → सिंचनाची गरज नाही',
    expectedEn: 'AI recommends Soil Moisture Is Sufficient and keeps pump OFF.',
    expectedMr: 'AI "जमिनीतील ओलावा पुरेसा आहे" सुचवतो आणि मोटर बंद ठेवतो.',
    moisturePct: 58,
    weatherPreset: 'clear',
    lakePct: 70,
    wellPct: 70,
    cropId: 'sugarcane',
    stageId: 'tillering',
    soilId: 'loamy'
  },
  {
    id: 'scenario_4',
    number: 4,
    titleEn: 'Irrigation Needed + Lake Full → Run Pump',
    titleMr: 'सिंचन गरजेचे + तलाव भरलेला → पंप सुरू',
    expectedEn: 'Step 2 finds Lake full (85%) and runs irrigation pump.',
    expectedMr: 'तलाव भरलेला (85%) असल्याने थेट सिंचन पंप सुरू होतो.',
    moisturePct: 20,
    weatherPreset: 'clear',
    lakePct: 85,
    wellPct: 60,
    cropId: 'sugarcane',
    stageId: 'grand_growth',
    soilId: 'loamy'
  },
  {
    id: 'scenario_5',
    number: 5,
    titleEn: 'Irrigation Needed + Lake Low + Well Sufficient',
    titleMr: 'सिंचन गरजेचे + तलाव कमी + विहीर पुरेशी',
    expectedEn: 'Simulates Well → Lake refill countdown (Pump OFF), then irrigates.',
    expectedMr: 'प्रथम विहिरीतून तलाव भरण्याचे सिम्युलेशन (पंप बंद), नंतर सिंचन सुरू.',
    moisturePct: 18,
    weatherPreset: 'clear',
    lakePct: 15,
    wellPct: 85,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'sandy'
  },
  {
    id: 'scenario_6',
    number: 6,
    titleEn: 'Irrigation Needed + Lake Low + Well Low',
    titleMr: 'सिंचन गरजेचे + तलाव कमी + विहीर कमी',
    expectedEn: 'Stops process, keeps pump OFF, and displays insufficient water alert.',
    expectedMr: 'दोन्हीकडे पाणी कमी असल्याने प्रक्रिया थांबते व सावधगिरीचा संदेश दिसतो.',
    moisturePct: 18,
    weatherPreset: 'clear',
    lakePct: 12,
    wellPct: 10,
    cropId: 'maize',
    stageId: 'tasseling',
    soilId: 'sandy'
  }
];
