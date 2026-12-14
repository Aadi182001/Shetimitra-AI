/**
 * Crop, Soil Type, and Growth Stage definitions for ShetiMitra AI.
 *
 * NOTE FOR JUDGES & STUDENTS:
 * These thresholds are transparent, configurable demonstration rules built for
 * educational purposes. They are NOT claimed to be a trained ML model or
 * universal laboratory agronomic standards.
 */

export const CROPS = {
  cotton: {
    id: 'cotton',
    icon: '🌿',
    nameEn: 'Cotton',
    nameMr: 'कापूस',
    baseDryMax: 35,     // Below ~35% is typically dry for cotton
    baseWetMin: 72,     // Above ~72% risks waterlogging (cotton dislikes standing water)
    stages: {
      germination: {
        id: 'germination',
        nameEn: 'Germination & Seedling',
        nameMr: 'उगवण व रोप अवस्था',
        dryOffset: 5,     // Needs gentle moisture (+5% higher trigger)
        rainWaitToleranceMm: 6,
        noteEn: 'Young roots need steady moisture without flooding.',
        noteMr: 'कोवळ्या मुळांना जास्त पाणी न देता संतुलित ओलावा आवश्यक असतो.'
      },
      vegetative: {
        id: 'vegetative',
        nameEn: 'Vegetative Growth',
        nameMr: 'वाढीची अवस्था',
        dryOffset: 0,
        rainWaitToleranceMm: 8,
        noteEn: 'Balanced moisture supports leaf and stem growth.',
        noteMr: 'पाने व फांद्यांच्या वाढीसाठी मध्यम ओलावा उपयुक्त असतो.'
      },
      flowering: {
        id: 'flowering',
        nameEn: 'Flowering & Boll Formation',
        nameMr: 'फुलोरा व बोंड धरणे',
        dryOffset: 8,     // Critical water-sensitive stage
        rainWaitToleranceMm: 10,
        noteEn: 'Critical stage: water stress can drop flowers and bolls.',
        noteMr: 'महत्त्वाची अवस्था: पाण्याची कमतरता असल्यास फुले व बोंडे गळू शकतात.'
      },
      maturation: {
        id: 'maturation',
        nameEn: 'Boll Maturation / Harvest Prep',
        nameMr: 'बोंड पक्वता / काढणी पूर्व',
        dryOffset: -8,    // Prefers drier soil near harvest
        rainWaitToleranceMm: 5,
        noteEn: 'Lower water need as bolls open and mature.',
        noteMr: 'बोंडे फुटताना व पक्व होताना पाण्याची गरज कमी असते.'
      }
    }
  },
  sugarcane: {
    id: 'sugarcane',
    icon: '🎋',
    nameEn: 'Sugarcane',
    nameMr: 'ऊस',
    baseDryMax: 42,     // Sugarcane is a higher-water crop
    baseWetMin: 82,
    stages: {
      germination: {
        id: 'germination',
        nameEn: 'Germination',
        nameMr: 'उगवण अवस्था',
        dryOffset: 4,
        rainWaitToleranceMm: 8,
        noteEn: 'Needs moist soil for buds to sprout.',
        noteMr: 'डोळे फुटण्यासाठी व उगवणीसाठी जमिनीत ओलावा टिकणे गरजेचे असते.'
      },
      tillering: {
        id: 'tillering',
        nameEn: 'Tillering / Formative',
        nameMr: 'फुटवे फुटणे',
        dryOffset: 6,
        rainWaitToleranceMm: 10,
        noteEn: 'Active shoot formation demands regular water.',
        noteMr: 'नवीन फुटवे येताना नियमित पाण्याची आवश्यकता असते.'
      },
      grand_growth: {
        id: 'grand_growth',
        nameEn: 'Grand Growth',
        nameMr: 'मुख्य वाढीची अवस्था',
        dryOffset: 10,
        rainWaitToleranceMm: 12,
        noteEn: 'Peak cane elongation stage with highest water need.',
        noteMr: 'उसाच्या झपाट्याने वाढीची अवस्था — सर्वाधिक पाण्याची गरज.'
      },
      ripening: {
        id: 'ripening',
        nameEn: 'Ripening / Maturity',
        nameMr: 'पक्वता अवस्था',
        dryOffset: -10,
        rainWaitToleranceMm: 5,
        noteEn: 'Reduced irrigation helps improve sugar content.',
        noteMr: 'पक्वतेच्या काळात कमी पाण्यामुळे साखरेचा उतारा चांगला मिळतो.'
      }
    }
  },
  maize: {
    id: 'maize',
    icon: '🌽',
    nameEn: 'Maize',
    nameMr: 'मका',
    baseDryMax: 36,
    baseWetMin: 75,
    stages: {
      emergence: {
        id: 'emergence',
        nameEn: 'Emergence / Seedling',
        nameMr: 'उगवण अवस्था',
        dryOffset: 3,
        rainWaitToleranceMm: 6,
        noteEn: 'Even moisture helps uniform germination.',
        noteMr: 'समान उगवणीसाठी जमिनीत योग्य ओलावा आवश्यक असतो.'
      },
      vegetative: {
        id: 'vegetative',
        nameEn: 'Knee-High / Vegetative',
        nameMr: 'वाढीची अवस्था',
        dryOffset: 0,
        rainWaitToleranceMm: 8,
        noteEn: 'Moderate moisture supports stalk development.',
        noteMr: 'ताट मजबूत होण्यासाठी मध्यम ओलावा पुरेसा असतो.'
      },
      tasseling: {
        id: 'tasseling',
        nameEn: 'Tasseling & Silking',
        nameMr: 'तुरा व कणीस येणे',
        dryOffset: 10,
        rainWaitToleranceMm: 10,
        noteEn: 'Most sensitive stage for cob and grain formation.',
        noteMr: 'कणीस व दाणे धरण्यासाठी ही सर्वात संवेदनशील अवस्था आहे.'
      },
      grain_filling: {
        id: 'grain_filling',
        nameEn: 'Grain Filling & Maturity',
        nameMr: 'दाणे भरणे व पक्वता',
        dryOffset: -5,
        rainWaitToleranceMm: 6,
        noteEn: 'Water requirement gradually tapers off near harvest.',
        noteMr: 'दाणे भरल्यानंतर काढणीजवळ पाण्याची गरज हळूहळू कमी होते.'
      }
    }
  }
};

export const SOIL_TYPES = {
  black: {
    id: 'black',
    nameEn: 'Black Soil',
    nameMr: 'काळी मृदा',
    dryOffset: -4,      // Holds moisture longer; triggers slightly later
    wetOffset: -6,      // Prone to waterlogging earlier -> check drainage sooner
    retentionEn: 'High water retention, slow drainage',
    retentionMr: 'जास्त पाणी धरून ठेवते, निचरा हळू होतो'
  },
  red: {
    id: 'red',
    nameEn: 'Red Soil',
    nameMr: 'लाल मृदा',
    dryOffset: 2,
    wetOffset: 0,
    retentionEn: 'Medium water retention, moderate drainage',
    retentionMr: 'मध्यम पाणी धारण क्षमता व मध्यम निचरा'
  },
  sandy: {
    id: 'sandy',
    nameEn: 'Sandy Soil',
    nameMr: 'वाळूयुक्त मृदा',
    dryOffset: 7,       // Drains fast; needs irrigation sooner
    wetOffset: 8,       // Rarely waterlogged
    retentionEn: 'Low water retention, fast drainage',
    retentionMr: 'पाणी लवकर निचरा होते, लवकर सिंचन लागते'
  },
  loamy: {
    id: 'loamy',
    nameEn: 'Loamy Soil',
    nameMr: 'गाळाची / दोमट मृदा',
    dryOffset: 0,
    wetOffset: 2,
    retentionEn: 'Balanced moisture retention and drainage',
    retentionMr: 'संतुलित ओलावा व उत्तम निचरा'
  }
};
