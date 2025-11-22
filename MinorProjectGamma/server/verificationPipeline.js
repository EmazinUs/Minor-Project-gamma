// services/verificationPipeline.js
export class VerificationPipeline {
  constructor() {
    this.verificationService = new VerificationService();
    this.disasterVerification = new DisasterVerification();
  }

  async verifyTweet(tweet) {
    const verificationResults = {
      credibility: 0,
      location: null,
      disasterType: null,
      severity: null,
      confidence: 0,
      flags: [],
    };

    // 1. Sentiment Analysis
    const sentiment = await this.analyzeSentiment(tweet.text);
    verificationResults.sentiment = sentiment;

    // 2. Named Entity Recognition for Locations
    const entities = await this.extractEntities(tweet.text);
    verificationResults.location = entities.locations;
    verificationResults.organizations = entities.organizations;

    // 3. Disaster Type Classification
    const disasterType = await this.classifyDisasterType(tweet.text);
    verificationResults.disasterType = disasterType;

    // 4. Credibility Scoring
    verificationResults.credibility = await this.calculateCredibility(
      tweet,
      entities,
      sentiment
    );

    // 5. Cross-reference with official sources
    verificationResults.crossReference = await this.crossReferenceWithOfficial(
      tweet
    );

    return verificationResults;
  }

  async analyzeSentiment(text) {
    try {
      const result = await this.verificationService.sentiment(text);
      return {
        label: result[0].label,
        score: result[0].score,
        isNegative: result[0].label === "NEGATIVE",
      };
    } catch (error) {
      console.error("Sentiment analysis failed:", error);
      return { label: "NEUTRAL", score: 0.5, isNegative: false };
    }
  }

  async extractEntities(text) {
    try {
      const entities = await this.verificationService.ner(text);
      const locations = entities.filter(
        (entity) => entity.entity_group === "LOC"
      );
      const organizations = entities.filter(
        (entity) => entity.entity_group === "ORG"
      );

      return {
        locations: locations.map((loc) => ({
          name: loc.word,
          confidence: loc.score,
        })),
        organizations: organizations.map((org) => ({
          name: org.word,
          confidence: org.score,
        })),
      };
    } catch (error) {
      console.error("NER failed:", error);
      return { locations: [], organizations: [] };
    }
  }

  async classifyDisasterType(text) {
    const disasterKeywords = {
      earthquake: ["earthquake", "quake", "seismic", "tremor", "magnitude"],
      flood: ["flood", "flooding", "inundation", "deluge", "tsunami"],
      wildfire: ["wildfire", "forest fire", "bushfire", "blaze", "inferno"],
      cyclone: ["cyclone", "hurricane", "typhoon", "storm", "tornado"],
      landslide: ["landslide", "mudslide", "avalanche", "rockfall"],
    };

    const scores = {};
    let totalScore = 0;

    Object.keys(disasterKeywords).forEach((type) => {
      const score = disasterKeywords[type].reduce((sum, keyword) => {
        const regex = new RegExp(`\\b${keyword}\\b`, "gi");
        const matches = text.match(regex);
        return sum + (matches ? matches.length : 0);
      }, 0);
      scores[type] = score;
      totalScore += score;
    });

    // Normalize scores
    Object.keys(scores).forEach((type) => {
      scores[type] = totalScore > 0 ? scores[type] / totalScore : 0;
    });

    // Get highest scoring type
    const highestType = Object.keys(scores).reduce((a, b) =>
      scores[a] > scores[b] ? a : b
    );

    return {
      type: highestType,
      confidence: scores[highestType],
      allScores: scores,
    };
  }

  async calculateCredibility(tweet, entities, sentiment) {
    let score = 0.5; // Base score

    // Factors that increase credibility
    if (entities.locations.length > 0) score += 0.2;
    if (entities.organizations.length > 0) score += 0.15;
    if (sentiment.isNegative) score += 0.1; // Disaster tweets are usually negative

    // Factors that decrease credibility
    if (tweet.text.includes("fake") || tweet.text.includes("hoax"))
      score -= 0.3;
    if (tweet.text.length < 10) score -= 0.2;

    // User-based factors (if available)
    if (tweet.user && tweet.user.followersCount > 1000) score += 0.1;
    if (tweet.user && tweet.user.verified) score += 0.2;

    return Math.max(0, Math.min(1, score)); // Clamp between 0 and 1
  }

  async crossReferenceWithOfficial(tweet) {
    // Cross-reference with official APIs
    const entities = await this.extractEntities(tweet.text);
    const disasterType = await this.classifyDisasterType(tweet.text);

    // Check if location matches any recent official reports
    const officialReports = await this.fetchOfficialReports(
      disasterType.type,
      entities.locations
    );

    return {
      hasOfficialCorroboration: officialReports.length > 0,
      officialReports: officialReports,
      matchConfidence: officialReports.length > 0 ? 0.8 : 0.2,
    };
  }

  async fetchOfficialReports(disasterType, locations) {
    // Implementation to fetch from your existing APIs
    // This would integrate with your existing USGS and weather APIs
    try {
      // Your existing API calls here
      return []; // Placeholder
    } catch (error) {
      console.error("Error fetching official reports:", error);
      return [];
    }
  }
}
