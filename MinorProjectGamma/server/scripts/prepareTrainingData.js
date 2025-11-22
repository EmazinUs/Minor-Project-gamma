// scripts/prepareTrainingData.js
// Prepare data for training custom verification models

export class TrainingDataPreparer {
  async prepareDisasterClassificationData() {
    // Sample training data structure
    const trainingData = [
      {
        text: "Major earthquake hits California, magnitude 6.5",
        label: "earthquake",
        credibility: 0.9,
        features: {
          hasLocation: true,
          hasMagnitude: true,
          hasTime: false,
          sentiment: "negative",
          keywordMatches: 3,
        },
      },
      {
        text: "Flood warning issued for Florida coastal areas",
        label: "flood",
        credibility: 0.8,
        features: {
          hasLocation: true,
          hasWarning: true,
          hasTime: false,
          sentiment: "negative",
          keywordMatches: 2,
        },
      },
      // ... more examples
    ];

    return trainingData;
  }

  async prepareCredibilityModelData() {
    // Data for training credibility assessment model
    const credibilityData = [
      {
        text: "Breaking: Earthquake in Tokyo, buildings collapsed",
        features: {
          hasLocation: true,
          hasSpecifics: true,
          sentimentScore: 0.9,
          userVerified: true,
          followerCount: 50000,
          containsNumbers: true,
          textLength: 45,
        },
        credibilityScore: 0.85,
      },
      {
        text: "OMG earthquake!!!",
        features: {
          hasLocation: false,
          hasSpecifics: false,
          sentimentScore: 0.95,
          userVerified: false,
          followerCount: 100,
          containsNumbers: false,
          textLength: 12,
        },
        credibilityScore: 0.3,
      },
    ];

    return credibilityData;
  }
}
