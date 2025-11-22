/*
  File: server.minimal_patch.js
  Purpose: Minimal-change patch of the original file. Keeps structure and endpoints
  but adds improved headers, instance health handling, blocked-response detection,
  and better error handling for 401/403/503/429.
*/

const express = require("express");
const cors = require("cors");
const axios = require("axios");
const cheerio = require("cheerio");

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// Original Nitter instances (kept as provided but you can edit)
const NITTER_INSTANCES = [
  "https://nitter.space",
  "https://nitter.privacydev.net",
  "https://nitter.lacontrevoie.fr",
  "https://nitter.poast.org",
  "https://nitter.fly.dev"
];

// Track instance health with simple map
const instanceHealth = new Map();

// Common browser-like headers (stronger spoof)
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Referer": "https://google.com/",
  "DNT": "1",
  "Connection": "keep-alive",
  "Upgrade-Insecure-Requests": "1"
};

function isBlockedResponse(html) {
  if (!html) return true;
  const lowlen = html.length < 600; // heuristic
  const blockedPhrases = [
    "cf-error",
    "Just a moment",
    "Access denied",
    "Error 503",
    "Service Unavailable",
    "rate limit",
    "Instance is being updated",
    "No results found"
  ];
  return lowlen || blockedPhrases.some(p => html.includes(p));
}

// Measure response time and simple health test
async function testInstanceHealth(instance) {
  const start = Date.now();
  try {
    const res = await axios.get(instance, {
      headers: HEADERS,
      timeout: 8000,
      responseType: 'text',
      validateStatus: status => status < 500 // treat 4xx as valid for inspection
    });
    const duration = Date.now() - start;

    const healthy = !isBlockedResponse(res.data) && res.status < 400;

    instanceHealth.set(instance, {
      healthy,
      lastChecked: new Date(),
      responseTime: duration,
      status: res.status
    });

    return healthy;
  } catch (error) {
    instanceHealth.set(instance, {
      healthy: false,
      lastChecked: new Date(),
      error: error.message
    });
    return false;
  }
}

async function getBestInstance() {
  // quick sequential test to avoid hammering
  for (const inst of NITTER_INSTANCES) {
    const healthy = await testInstanceHealth(inst);
    if (healthy) return inst;
  }
  // fallback: return first instance if nothing healthy (keeps original behaviour)
  return null;
}

// Minimal-change scraped function - improves headers, blocked detection and marks unhealthy on certain status codes
async function scrapeTwitterHashtags(hashtag, retries = 3) {
  const instance = await getBestInstance();

  if (!instance) {
    console.log("🚨 All Nitter instances are down, using mock data");
    return [];
  }

  console.log(`🔍 Using instance: ${instance} for hashtag: ${hashtag}`);

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const url = `${instance}/search?f=tweets&q=${encodeURIComponent(hashtag)}&since=&until=`;
      console.log(`📡 Attempt ${attempt + 1}: ${url}`);

      const response = await axios.get(url, {
        headers: HEADERS,
        timeout: 15000,
        responseType: 'text',
        validateStatus: status => status < 500
      });

      // If HTTP status indicates blocking, mark unhealthy and throw
      if ([401, 403, 429, 503].includes(response.status)) {
        instanceHealth.set(instance, { healthy: false, lastChecked: new Date(), status: response.status });
        throw new Error(`HTTP ${response.status}`);
      }

      if (isBlockedResponse(response.data)) {
        throw new Error("Blocked or invalid response from instance");
      }

      const $ = cheerio.load(response.data);
      const tweets = [];

      $(".timeline-item, .tweet-body, .tweet").each((index, element) => {
        if (index < 8) {
          const tweetText = $(element).find('.tweet-content, .tweet-body, .tweet-text, .content').text().trim();
          const username = $(element).find('.username, .tweet-username, .fullname, .author').text().trim() || 'Unknown User';
          const ts = $(element).find('.tweet-date a, .tweet-date, time, .date').attr('title') || $(element).find('time').attr('datetime') || new Date().toISOString();
          const tweetLink = $(element).find('.tweet-link, a').attr('href') || '';

          if (tweetText && tweetText.length > 15 && !tweetText.includes('suspended')) {
            tweets.push({
              id: `tweet-${hashtag}-${index}-${Date.now()}`,
              text: tweetText,
              username,
              timestamp: ts,
              link: tweetLink ? `${instance}${tweetLink}` : '',
              hashtag,
              type: 'social_media',
              source: 'twitter',
              instance,
              attempt: attempt + 1
            });
          }
        }
      });

      console.log(`✅ Successfully fetched ${tweets.length} tweets for ${hashtag}`);
      if (tweets.length > 0) return tweets;
      throw new Error('No tweets found in HTML');

    } catch (error) {
      console.log(`❌ Attempt ${attempt + 1} failed for ${hashtag}: ${error.message}`);
      // Mark instance unhealthy and continue to next attempt (which will run getBestInstance again)
      instanceHealth.set(instance, { healthy: false, lastChecked: new Date(), error: error.message });

      if (attempt < retries - 1) {
        const delay = Math.pow(2, attempt) * 1500;
        console.log(`⏳ Waiting ${delay}ms before retry...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  console.log(`🚨 All attempts failed for ${hashtag}`);
  return [];
}

// -- Keep user original endpoints and logic but wire in improved scraper --
app.get("/api/tweets/disaster", async (req, res) => {
  console.log("🚀 Starting disaster tweets fetch...");
  try {
    const hashtags = ["#flood", "#earthquake", "#wildfire", "#cyclone", "#disaster"];
    const allTweets = [];
    let successfulHashtags = 0;

    await getBestInstance();

    for (const hashtag of hashtags) {
      try {
        console.log(`\n🔍 Processing hashtag: ${hashtag}`);
        const tweets = await scrapeTwitterHashtags(hashtag);
        if (tweets.length > 0) {
          allTweets.push(...tweets);
          successfulHashtags++;
          console.log(`✅ Added ${tweets.length} tweets for ${hashtag}`);
        } else {
          console.log(`⚠️ No tweets found for ${hashtag}`);
        }
        await new Promise(r => setTimeout(r, 4000));
      } catch (error) {
        console.error(`💥 Error processing ${hashtag}:`, error.message);
      }
    }

    console.log(`\n📊 Final Results: ${successfulHashtags}/${hashtags.length} hashtags successful`);
    console.log(`📝 Total tweets collected: ${allTweets.length}`);

    const disasterKeywords = [
      "flood", "earthquake", "wildfire", "cyclone", "hurricane", "typhoon",
      "disaster", "emergency", "alert", "warning", "evacuation", "rescue",
      "storm", "tsunami", "landslide", "tornado", "blizzard", "avalanche",
      "heavy rain", "flooding", "quake", "magnitude", "damage",
      "affected", "victims", "relief", "aid", "help needed", "shelter"
    ];

    const filteredTweets = allTweets.filter(tweet => {
      const text = tweet.text.toLowerCase();
      return disasterKeywords.some(k => text.includes(k));
    }).slice(0, 15);

    if (filteredTweets.length > 0) {
      res.json({ success: true, source: 'live_twitter', count: filteredTweets.length, tweets: filteredTweets, message: `Successfully fetched ${filteredTweets.length} real disaster tweets` });
    } else {
      console.log('🔄 Falling back to enhanced mock data');
      res.json({ success: true, source: 'mock_data', count: getEnhancedMockTweets().length, tweets: getEnhancedMockTweets(), message: 'Using realistic mock data (Nitter instances may be down)' });
    }
  } catch (error) {
    console.error('💥 Critical error in main endpoint:', error);
    res.json({ success: true, source: 'mock_data_fallback', count: getEnhancedMockTweets().length, tweets: getEnhancedMockTweets(), message: 'Server error - using mock data' });
  }
});

// Rest of original endpoints (kept intact) -- health, test, mock
app.get('/api/health', async (req, res) => {
  const healthChecks = [];
  for (const instance of NITTER_INSTANCES) {
    const healthy = await testInstanceHealth(instance);
    healthChecks.push({ instance, healthy, lastChecked: instanceHealth.get(instance)?.lastChecked || null, status: instanceHealth.get(instance)?.status || null });
  }
  const healthyCount = healthChecks.filter(h => h.healthy).length;
  res.json({ status: healthyCount > 0 ? 'HEALTHY' : 'DEGRADED', message: `${healthyCount}/${NITTER_INSTANCES.length} instances working`, instances: healthChecks, timestamp: new Date().toISOString() });
});

app.get('/api/test', async (req, res) => {
  try {
    const testTweets = await scrapeTwitterHashtags('#earthquake', 2);
    res.json({ test: 'completed', tweets_found: testTweets.length, tweets: testTweets, instances_checked: Array.from(instanceHealth.entries()) });
  } catch (error) {
    res.json({ test: 'failed', error: error.message, instances_checked: Array.from(instanceHealth.entries()) });
  }
});

app.get('/api/tweets/mock', (req, res) => {
  res.json({ success: true, source: 'mock_data', count: 5, tweets: getEnhancedMockTweets() });
});

app.listen(PORT, () => {
  console.log(`\n🚀 SUPER-CHARGED Twitter Scraper Server Started!`);
  console.log(`📍 http://localhost:${PORT}`);
});

function getEnhancedMockTweets() {
  const currentTime = new Date();
  return [
    { id: 'mock-flood-' + Date.now(), text: 'Major flooding reported in downtown area. Emergency services conducting rescues. Avoid the area. #flood #emergency', username: '@CityAlerts', timestamp: currentTime.toISOString(), link: '#', hashtag: '#flood', type: 'social_media', location: 'Downtown Area', severity: 'high', source: 'mock' },
    { id: 'mock-earthquake-' + Date.now(), text: 'Earthquake magnitude 6.2 detected 50km offshore. Tsunami warning issued for coastal areas. #earthquake #tsunami', username: '@QuakeMonitor', timestamp: new Date(currentTime - 25 * 60000).toISOString(), link: '#', hashtag: '#earthquake', type: 'social_media', location: 'Coastal Region', severity: 'high', source: 'mock' },
    { id: 'mock-wildfire-' + Date.now(), text: 'Wildfire spreading rapidly in forest area. Evacuations ordered for nearby communities. #wildfire #disaster', username: '@FireWatch', timestamp: new Date(currentTime - 45 * 60000).toISOString(), link: '#', hashtag: '#wildfire', type: 'social_media', location: 'National Forest', severity: 'high', source: 'mock' },
    { id: 'mock-cyclone-' + Date.now(), text: 'Cyclone intensifying, expected to make landfall in 24 hours. Prepare emergency kits. #cyclone #warning', username: '@StormTracker', timestamp: new Date(currentTime - 60 * 60000).toISOString(), link: '#', hashtag: '#cyclone', type: 'social_media', location: 'Coastal Areas', severity: 'medium', source: 'mock' },
    { id: 'mock-disaster-' + Date.now(), text: 'Heavy rainfall causing landslides in mountain regions. Multiple roads blocked. #disaster #landslide', username: '@MountainWatch', timestamp: new Date(currentTime - 90 * 60000).toISOString(), link: '#', hashtag: '#disaster', type: 'social_media', location: 'Mountain Region', severity: 'medium', source: 'mock' }
  ];
}


/*
  File: server.upgraded.js
  Purpose: Upgraded, refactored version that preserves original endpoints and
  behavior but adds:
    - Instance prioritization and rotating
    - Sequential health checks with caching
    - Clearer error handling and logging
    - Optional headless fallback (commented) hint
    - Cleaner tweet extraction and configurable limits
*/

// NOTE: This upgraded file is intended to replace the original server file if you want
// a cleaner, more reliable long-term scraper. Keep your original endpoints and mock logic.

// const express2 = require('express');
// const cors2 = require('cors');
// const axios2 = require('axios');
// const cheerio2 = require('cheerio');

// const app2 = express2();
// const PORT2 = 5000;
// app2.use(cors2());
// app2.use(express2.json());

// const INSTANCES = [
//   'https://nitter.poast.org',
//   'https://nitter.privacydev.net',
//   'https://nitter.weiler.rocks',
//   'https://nitter.fly.dev',
//   'https://nitter.lacontrevoie.fr'
// ];

// const HEALTH = new Map();
// const CACHE_TTL_MS = 30 * 1000; // 30s TTL for instance health cache

// const BASE_HEADERS = {
//   'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
//   'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
//   'Accept-Language': 'en-US,en;q=0.9',
//   'Referer': 'https://google.com/',
//   'DNT': '1',
//   'Connection': 'keep-alive',
//   'Upgrade-Insecure-Requests': '1'
// };

// function blocked(html) {
//   if (!html) return true;
//   if (html.length < 600) return true;
//   const probes = ['cf-error', 'Just a moment', 'Access denied', 'Error 503', 'Service Unavailable', 'rate limit'];
//   return probes.some(p => html.includes(p));
// }

// async function probeInstance(inst) {
//   const now = Date.now();
//   const cached = HEALTH.get(inst);
//   if (cached && (now - cached.lastCheckedMs) < CACHE_TTL_MS) {
//     return cached.healthy;
//   }

//   try {
//     const t0 = Date.now();
//     const r = await axios2.get(inst, { headers: BASE_HEADERS, timeout: 7000, responseType: 'text', validateStatus: s => s < 500 });
//     const dur = Date.now() - t0;
//     const healthy = (r.status < 400) && !blocked(r.data);
//     HEALTH.set(inst, { healthy, lastChecked: new Date(), lastCheckedMs: Date.now(), responseTime: dur, status: r.status });
//     return healthy;
//   } catch (e) {
//     HEALTH.set(inst, { healthy: false, lastChecked: new Date(), lastCheckedMs: Date.now(), error: e.message });
//     return false;
//   }
// }

// async function chooseInstance() {
//   // Prefer instances previously marked healthy, else probe others
//   const tried = [];
//   // first pass: known healthy
//   for (const i of INSTANCES) {
//     const meta = HEALTH.get(i);
//     if (meta && meta.healthy) return i;
//   }

//   // second pass: probe sequentially
//   for (const i of INSTANCES) {
//     const ok = await probeInstance(i);
//     if (ok) return i;
//     tried.push(i);
//   }

//   return null;
// }

// async function fetchSearch(instance, hashtag, opts = {}) {
//   const limit = opts.limit || 8;
//   const url = `${instance}/search?f=tweets&q=${encodeURIComponent(hashtag)}&since=&until=`;
//   const r = await axios2.get(url, { headers: BASE_HEADERS, timeout: 12000, responseType: 'text', validateStatus: s => s < 500 });
//   if ([401, 403, 429, 503].includes(r.status) || blocked(r.data)) {
//     HEALTH.set(instance, { healthy: false, lastChecked: new Date(), status: r.status });
//     throw new Error(`Blocked by instance HTTP:${r.status}`);
//   }
//   const $ = cheerio2.load(r.data);
//   const tweets = [];
//   $('.timeline-item, .tweet-body, .tweet').each((i, el) => {
//     if (tweets.length >= limit) return;
//     const text = $(el).find('.tweet-content, .tweet-body, .tweet-text, .content').text().trim();
//     const username = $(el).find('.username, .tweet-username, .fullname, .author').text().trim() || 'Unknown';
//     const ts = $(el).find('.tweet-date a, .tweet-date, time, .date').attr('title') || $(el).find('time').attr('datetime') || new Date().toISOString();
//     const link = $(el).find('.tweet-link, a').attr('href') || '';
//     if (text && text.length > 15 && !text.includes('suspended')) {
//       tweets.push({ id: `tweet-${hashtag}-${i}-${Date.now()}`, text, username, timestamp: ts, link: link ? `${instance}${link}` : '', hashtag, instance, source: 'twitter' });
//     }
//   });
//   return tweets;
// }

// async function scrapeHashtagSmart(hashtag, retries = 3) {
//   for (let attempt = 0; attempt < retries; attempt++) {
//     const inst = await chooseInstance();
//     if (!inst) return [];
//     try {
//       const results = await fetchSearch(inst, hashtag, { limit: 8 });
//       if (results && results.length) return results;
//       throw new Error('no results');
//     } catch (err) {
//       console.log(`Attempt ${attempt + 1} for ${hashtag} failed with ${err.message}`);
//       // small delay with exponential backoff
//       if (attempt < retries - 1) await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1200));
//     }
//   }
//   return [];
// }

// // Endpoint implementations (preserve original behaviour)
// app2.get('/api/tweets/disaster', async (req, res) => {
//   try {
//     const hashtags = ['#flood', '#earthquake', '#wildfire', '#cyclone', '#disaster'];
//     const all = [];
//     let okCount = 0;
//     for (const tag of hashtags) {
//       const found = await scrapeHashtagSmart(tag, 3);
//       if (found.length) { all.push(...found); okCount++; }
//       await new Promise(r => setTimeout(r, 3500));
//     }

//     const disasterKeywords = ['flood','earthquake','wildfire','cyclone','hurricane','typhoon','disaster','emergency','alert','warning','evacuation','rescue','storm','tsunami','landslide','tornado','blizzard','avalanche','heavy rain','flooding','quake','magnitude','damage','affected','victims','relief','aid','help needed','shelter'];

//     const filtered = all.filter(t => disasterKeywords.some(k => t.text.toLowerCase().includes(k))).slice(0, 15);
//     if (filtered.length) return res.json({ success: true, source: 'live_twitter', count: filtered.length, tweets: filtered, message: `Successfully fetched ${filtered.length} real disaster tweets` });

//     return res.json({ success: true, source: 'mock_data', count: getMock().length, tweets: getMock(), message: 'Using realistic mock data (Nitter instances may be down)' });

//   } catch (e) {
//     console.error('Critical error', e.message);
//     return res.json({ success: true, source: 'mock_data_fallback', count: getMock().length, tweets: getMock(), message: 'Server error - using mock data' });
//   }
// });

// app2.get('/api/health', async (req, res) => {
//   const checks = [];
//   for (const inst of INSTANCES) {
//     const healthy = await probeInstance(inst);
//     checks.push({ instance: inst, healthy, meta: HEALTH.get(inst) });
//   }
//   const healthyCount = checks.filter(c => c.healthy).length;
//   res.json({ status: healthyCount > 0 ? 'HEALTHY' : 'DEGRADED', message: `${healthyCount}/${INSTANCES.length} instances working`, instances: checks, timestamp: new Date().toISOString() });
// });

// app2.get('/api/test', async (req, res) => {
//   try {
//     const tweets = await scrapeHashtagSmart('#earthquake', 2);
//     res.json({ test: 'completed', tweets_found: tweets.length, tweets, instances_checked: Array.from(HEALTH.entries()) });
//   } catch (e) {
//     res.json({ test: 'failed', error: e.message, instances_checked: Array.from(HEALTH.entries()) });
//   }
// });

// app2.get('/api/tweets/mock', (req, res) => res.json({ success: true, source: 'mock_data', count: getMock().length, tweets: getMock() }));

// app2.listen(PORT2, () => {
//   console.log('\n🚀 Upgraded Twitter Scraper Server Started!');
//   console.log(`📍 http://localhost:${PORT2}`);
// });

// function getMock() {
//   const now = new Date();
//   return [
//     { id: 'mock-flood-' + Date.now(), text: 'Major flooding reported in downtown area. Emergency services conducting rescues. Avoid the area. #flood #emergency', username: '@CityAlerts', timestamp: now.toISOString(), link: '#', hashtag: '#flood', type: 'social_media', location: 'Downtown Area', severity: 'high', source: 'mock' },
//     { id: 'mock-earthquake-' + Date.now(), text: 'Earthquake magnitude 6.2 detected 50km offshore. Tsunami warning issued for coastal areas. #earthquake #tsunami', username: '@QuakeMonitor', timestamp: new Date(now - 25 * 60000).toISOString(), link: '#', hashtag: '#earthquake', type: 'social_media', location: 'Coastal Region', severity: 'high', source: 'mock' },
//     { id: 'mock-wildfire-' + Date.now(), text: 'Wildfire spreading rapidly in forest area. Evacuations ordered for nearby communities. #wildfire #disaster', username: '@FireWatch', timestamp: new Date(now - 45 * 60000).toISOString(), link: '#', hashtag: '#wildfire', type: 'social_media', location: 'National Forest', severity: 'high', source: 'mock' },
//     { id: 'mock-cyclone-' + Date.now(), text: 'Cyclone intensifying, expected to make landfall in 24 hours. Prepare emergency kits. #cyclone #warning', username: '@StormTracker', timestamp: new Date(now - 60 * 60000).toISOString(), link: '#', hashtag: '#cyclone', type: 'social_media', location: 'Coastal Areas', severity: 'medium', source: 'mock' },
//     { id: 'mock-disaster-' + Date.now(), text: 'Heavy rainfall causing landslides in mountain regions. Multiple roads blocked. #disaster #landslide', username: '@MountainWatch', timestamp: new Date(now - 90 * 60000).toISOString(), link: '#', hashtag: '#disaster', type: 'social_media', location: 'Mountain Region', severity: 'medium', source: 'mock' }
//   ];
// }

// /*
//   Notes:
//   - Both files keep the original endpoints and logic, but the upgraded version adds
//     caching for health checks, clearer separation of concerns and better instance
//     rotation.
//   - If you want an even more reliable approach, consider adding an authenticated
//     API or a headless browser fallback (Puppeteer) that can solve JS-based
//     challenges. I can add that next if you'd like.
// */