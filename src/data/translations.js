/**
 * Bilingual UI Strings (English & Marathi) for ShetiMitra AI.
 */

export const TRANSLATIONS = {
  en: {
    appTitle: 'ShetiMitra AI',
    appSubtitle: 'Smart Farming Assistant',
    langToggleLabel: 'मराठी',

    // Primary Application Modes (Header)
    appModeSim: 'Simulation Mode',
    appModeHw: 'Hardware Mode',

    // Hardware Mode Bar
    hardwarePanelTitle: 'Arduino Hardware & Safety',
    serialConnected: 'Arduino Connected (USB)',
    serialDisconnected: 'Arduino Not Connected',
    connectArduino: 'Connect Arduino (USB)',
    disconnectArduino: 'Disconnect USB',
    emergencyStop: 'EMERGENCY STOP',
    emergencyActiveBanner:
      'SAFETY HALT ACTIVE: Physical pump is locked OFF. Clear safety halt before running irrigation.',
    clearEmergencyStop: 'Reset Safety Halt',
    hwSafetyNote:
      'Safety: Pump connects via MOSFET driver (Pin D8) with separate power supply. Auto-OFF on USB loss (5s) or 60s max runtime.',

    // Compact Farm Profile
    farmProfileTitle: 'Farm Profile',
    cropLabel: 'Crop',
    soilLabel: 'Soil Type',
    stageLabel: 'Growth Stage',
    locationLabel: 'Village / City',
    locationPlaceholder: 'e.g., Pune, Nashik, Akola',
    fetchWeatherBtn: 'Get Weather',
    operatingModeLabel: 'Irrigation Preference',
    modeSuggestion: 'Suggestion Mode',
    modeAuto: 'Automatic AI Mode',
    suggestionModeDesc: 'Asks farmer approval before starting pump',
    autoModeDesc: 'Starts pump automatically when safe',
    soilNoteDisclaimer:
      'Soil type is entered by the farmer. The moisture sensor measures water level only — not soil quality, pH, or nutrients.',

    // Advanced Settings & Technical Details (Collapsed)
    advancedSettingsTitle: 'Advanced Settings & Technical Details',
    irrigationDurationLabel: 'Irrigation Timer (seconds)',
    lakeRefillDurationLabel: 'Simulated Well→Lake Fill Timer (seconds)',
    techThresholdLabel: 'Effective Dry / Wet Limits',
    techRawAdcLabel: 'Sensor Raw ADC (Pin A0)',
    techNotConnected: 'Hardware sensor not connected',

    // Two Clear Cards: Soil Moisture & Weather
    cardMoistureTitle: 'Soil Moisture',
    cardWeatherTitle: 'Weather Forecast',
    liveBadge: 'LIVE SENSOR',
    simulatedBadge: 'SIMULATED',
    liveWeatherBadge: 'LIVE WEATHER',
    simulatedWeatherBadge: 'SIMULATED WEATHER',

    moistureDry: 'Dry',
    moistureModerate: 'Moderate',
    moistureWet: 'Wet',
    moistureUnknown: 'Check Sensor',

    tempLabel: 'Temperature',
    humidityLabel: 'Humidity',
    rainProbLabel: 'Rain Chance',
    rainAmountLabel: 'Expected Rain (6h)',
    forecastUpdatedLabel: 'Updated',

    // Prominent AI Recommendation Card + Expandable Explanation
    cardAiTitle: 'AI Recommendation',
    aiBadgeAction: 'IRRIGATE',
    aiBadgeHold: 'NO IRRIGATION',
    recIrrigate: 'Irrigate Now',
    recWaitRain: 'Wait for Expected Rain',
    recSufficient: 'Soil Moisture Is Sufficient',
    recDrainage: 'Check Drainage',
    recInsufficientData: 'Insufficient Data – Check Sensor',
    aiExpandTitle: 'How did AI make this decision?',
    aiDisclaimer:
      'Transparent demonstration rules combining moisture, weather, crop, growth stage, and soil type (not a trained ML model).',

    // Simple Visual Water Flow: Well -> Lake -> Crop
    cardWaterTitle: 'Water Flow: Well → Lake → Crop',
    wellLabel: 'Well (Simulated)',
    lakeLabel: 'Lake (Simulated)',
    cropPlotLabel: 'Crop Plot',
    simulatedTankNote: 'Simulated levels (no water-level sensors installed)',
    simulatedTransferNote: 'Simulated Well → Lake Refill (Pump OFF)',
    pumpPipeNote: 'Lake → Crop Irrigation',
    sufficientWater: 'Sufficient',
    lowWater: 'Low',
    plotStandby: 'Standby',
    plotRefilling: 'Refilling Lake',
    plotWaitingApproval: 'Waiting Approval',
    plotIrrigating: 'Irrigating',
    plotShortage: 'Water Low',
    plotCompleted: 'Completed',
    plotLocked: 'Safety Locked',

    // Motor Status & Irrigation Timer
    motorCardTitle: 'Motor Status & Irrigation Timer',
    physicalPumpLabel: 'Irrigation Motor (Pin D8)',
    simMotorLabel: 'Simulated Motor',
    pumpOn: 'MOTOR ON',
    pumpOff: 'MOTOR OFF',
    timerLabel: 'Timer',
    secondsLeft: 's left',
    secondsConfigured: 's set',
    approvePumpBtn: 'Approve & Start Irrigation',
    stopPumpBtn: 'Stop Pump',
    rerunCycleBtn: 'Run Check Again',
    waitingApprovalMsg: 'Suggestion Mode: Waiting for farmer approval to start the pump.',
    refillingMsg: 'Refilling Lake from Well (Simulated — Physical Pump stays OFF)...',
    irrigatingMsg: 'Irrigating crop plot from Lake...',
    insufficientWaterMsg: 'Alert: Both Lake and Well water levels are too low! Pump stays OFF.',
    completedMsg: 'Irrigation finished! Pump turned OFF automatically.',
    standbyMsg: 'Motor is OFF — no irrigation needed right now.',

    // Collapsible Demo Controls (Simulation Mode only)
    demoSectionTitle: 'Demo Controls (Student Simulation Panel)',
    demoWarning: 'Simulated inputs for classroom & exhibition demonstration only.',
    demoScenariosTitle: '6 Demonstration Scenarios',
    demoManualTitle: 'Manual Simulation Sliders',
    demoSoilSlider: 'Simulated Soil Moisture (%)',
    demoWeatherPreset: 'Simulated Weather',
    weatherLive: 'Use Live Open-Meteo Weather',
    weatherClear: 'Sunny / No Rain (0 mm, 5%)',
    weatherLight: 'Cloudy / Light Chance (1 mm, 35%)',
    weatherHeavy: 'Heavy Rain Expected (18 mm, 85%)',
    useLiveWeatherBtn: 'Use Live Weather',
    demoLakeSlider: 'Simulated Lake Water Level (%)',
    demoWellSlider: 'Simulated Well Water Level (%)'
  },

  mr: {
    appTitle: 'शेतमित्र AI',
    appSubtitle: 'स्मार्ट शेती सहाय्यक',
    langToggleLabel: 'English',

    appModeSim: 'सिम्युलेशन मोड',
    appModeHw: 'हार्डवेअर मोड',

    hardwarePanelTitle: 'Arduino हार्डवेअर व सुरक्षा',
    serialConnected: 'Arduino जोडलेले आहे (USB)',
    serialDisconnected: 'Arduino जोडलेले नाही',
    connectArduino: 'Arduino जोडा (USB)',
    disconnectArduino: 'USB डिस्कनेक्ट करा',
    emergencyStop: 'तात्काळ बंद (STOP)',
    emergencyActiveBanner:
      'सुरक्षा लॉक सक्रिय: मोटर बंद ठेवली आहे. पुन्हा सुरू करण्यासाठी सुरक्षा लॉक रीसेट करा.',
    clearEmergencyStop: 'सुरक्षा लॉक रीसेट करा',
    hwSafetyNote:
      'सुरक्षा: पंप MOSFET ड्रायव्हर (Pin D8) व स्वतंत्र पॉवरद्वारे जोडलेला आहे. USB तुटल्यास (5s) किंवा 60s नंतर आपोआप बंद होतो.',

    farmProfileTitle: 'शेत माहिती (Farm Profile)',
    cropLabel: 'पीक',
    soilLabel: 'जमिनीचा प्रकार',
    stageLabel: 'पिकाची वाढीची अवस्था',
    locationLabel: 'गाव / शहर',
    locationPlaceholder: 'उदा. पुणे, नाशिक, अकोला',
    fetchWeatherBtn: 'हवामान पहा',
    operatingModeLabel: 'सिंचन पसंती',
    modeSuggestion: 'सल्ला मोड (Suggestion)',
    modeAuto: 'स्वयंचलित AI मोड',
    suggestionModeDesc: 'पंप सुरू करण्यापूर्वी शेतकऱ्याची परवानगी घेतो',
    autoModeDesc: 'नियम पूर्ण झाल्यावर पंप आपोआप सुरू होतो',
    soilNoteDisclaimer:
      'जमिनीचा प्रकार शेतकरी निवडतो. सेन्सर फक्त ओलावा मोजतो — तो मातीचा दर्जा, pH किंवा पोषक तत्त्वे मोजत नाही.',

    advancedSettingsTitle: 'प्रगत सेटिंग्ज व तांत्रिक माहिती',
    irrigationDurationLabel: 'सिंचन टायमर (सेकंद)',
    lakeRefillDurationLabel: 'सिम्युलेटेड विहीर→तलाव टायमर (सेकंद)',
    techThresholdLabel: 'प्रभावी कोरडी / ओलसर मर्यादा',
    techRawAdcLabel: 'सेन्सर Raw ADC (Pin A0)',
    techNotConnected: 'हार्डवेअर सेन्सर जोडलेला नाही',

    cardMoistureTitle: 'मातीतील ओलावा',
    cardWeatherTitle: 'हवामान अंदाज',
    liveBadge: 'थेट सेन्सर',
    simulatedBadge: 'सिम्युलेटेड',
    liveWeatherBadge: 'थेट हवामान',
    simulatedWeatherBadge: 'सिम्युलेटेड हवामान',

    moistureDry: 'कोरडी (Dry)',
    moistureModerate: 'मध्यम (Moderate)',
    moistureWet: 'ओलसर (Wet)',
    moistureUnknown: 'सेन्सर तपासा',

    tempLabel: 'तापमान',
    humidityLabel: 'आर्द्रता',
    rainProbLabel: 'पावसाची शक्यता',
    rainAmountLabel: 'अपेक्षित पाऊस (६ तास)',
    forecastUpdatedLabel: 'अद्ययावत',

    cardAiTitle: 'AI सल्ला (शिफारस)',
    aiBadgeAction: 'सिंचन करा',
    aiBadgeHold: 'सिंचन नको',
    recIrrigate: 'आता सिंचन करा',
    recWaitRain: 'पावसाची प्रतीक्षा करा',
    recSufficient: 'जमिनीतील ओलावा पुरेसा आहे',
    recDrainage: 'निचरा तपासा',
    recInsufficientData: 'अपुरा डेटा – सेन्सर तपासा',
    aiExpandTitle: 'AI ने हा निर्णय कसा घेतला?',
    aiDisclaimer:
      'पारदर्शक प्रात्यक्षिक नियम: ओलावा, हवामान, पीक, अवस्था व मातीचा प्रकार यांचा एकत्रित विचार (हे प्रशिक्षित ML मॉडेल नाही).',

    cardWaterTitle: 'पाणी प्रवाह: विहीर → तलाव → पीक',
    wellLabel: 'विहीर (सिम्युलेटेड)',
    lakeLabel: 'शेततळे (सिम्युलेटेड)',
    cropPlotLabel: 'पीक क्षेत्र',
    simulatedTankNote: 'सिम्युलेटेड पातळी (पाणी-पातळी सेन्सर जोडलेले नाहीत)',
    simulatedTransferNote: 'सिम्युलेटेड विहीर → तलाव भरणा (पंप बंद)',
    pumpPipeNote: 'शेततळे → पीक सिंचन',
    sufficientWater: 'पुरेसे पाणी',
    lowWater: 'कमी पाणी',
    plotStandby: 'तयार',
    plotRefilling: 'तलाव भरत आहे',
    plotWaitingApproval: 'परवानगीची प्रतीक्षा',
    plotIrrigating: 'सिंचन सुरू',
    plotShortage: 'पाणी कमी',
    plotCompleted: 'पूर्ण झाले',
    plotLocked: 'सुरक्षा लॉक',

    motorCardTitle: 'मोटर स्थिती व सिंचन टायमर',
    physicalPumpLabel: 'सिंचन मोटर (Pin D8)',
    simMotorLabel: 'सिम्युलेटेड मोटर',
    pumpOn: 'मोटर सुरू (ON)',
    pumpOff: 'मोटर बंद (OFF)',
    timerLabel: 'टायमर',
    secondsLeft: 'से. शिल्लक',
    secondsConfigured: 'से. सेट',
    approvePumpBtn: 'परवानगी द्या व पंप सुरू करा',
    stopPumpBtn: 'पंप बंद करा',
    rerunCycleBtn: 'पुन्हा तपासणी करा',
    waitingApprovalMsg: 'सल्ला मोड: पंप सुरू करण्यासाठी शेतकऱ्याच्या परवानगीची प्रतीक्षा आहे.',
    refillingMsg: 'विहिरीतून शेततळे भरत आहे (सिम्युलेटेड — प्रत्यक्ष पंप बंद)...',
    irrigatingMsg: 'शेततळ्यातून पिकाला पाणी देणे सुरू आहे...',
    insufficientWaterMsg: 'सावधान: शेततळे व विहीर दोन्हीमध्ये पाणी कमी आहे! पंप बंद ठेवला आहे.',
    completedMsg: 'सिंचन पूर्ण झाले! पंप आपोआप बंद केला आहे.',
    standbyMsg: 'मोटर बंद आहे — सध्या सिंचनाची गरज नाही.',

    demoSectionTitle: 'प्रात्यक्षिक नियंत्रणे (विद्यार्थी सिम्युलेशन पॅनेल)',
    demoWarning: 'प्रदर्शनासाठी सिम्युलेटेड माहिती — प्रत्यक्ष सेन्सर नाही.',
    demoScenariosTitle: '६ प्रात्यक्षिक परिस्थिती (Scenarios)',
    demoManualTitle: 'मॅन्युअल सिम्युलेशन स्लायडर्स',
    demoSoilSlider: 'सिम्युलेटेड मातीचा ओलावा (%)',
    demoWeatherPreset: 'सिम्युलेटेड हवामान',
    weatherLive: 'थेट Open-Meteo हवामान वापरा',
    weatherClear: 'स्वच्छ हवामान / पाऊस नाही (0 mm, 5%)',
    weatherLight: 'ढगाळ / हलका पाऊस शक्यता (1 mm, 35%)',
    weatherHeavy: 'मुसळधार पाऊस अपेक्षित (18 mm, 85%)',
    useLiveWeatherBtn: 'थेट हवामान वापरा',
    demoLakeSlider: 'सिम्युलेटेड शेततळे पातळी (%)',
    demoWellSlider: 'सिम्युलेटेड विहीर पातळी (%)'
  }
};
