/**
 * background.js — Service Worker (Chrome MV3)
 *
 * Handles all outbound network requests from the content script.
 * Reads cacheDurationDays from user settings to apply the correct TTL.
 *
 * Message protocol:
 *   Request:  { type: "GET_RATING", title: string, year: string|null, hsSlug: string|null, contentId: string, yearFromUrl: boolean }
 *   Response: { success: true, data: RatingResult } | { success: false, error: string }
 */

import { fetchLetterboxdRating } from "./letterboxd.js";
import { getCached, setCached } from "./cache.js";

const SETTINGS_KEY = "lbhs_settings";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "GET_RATING") return false;

  handleGetRating(message.title, message.year, message.hsSlug, message.contentId, message.yearFromUrl)
    .then((data) => sendResponse({ success: true, data }))
    .catch((err) => sendResponse({ success: false, error: err.message }));

  return true; // keep message channel open for async response
});

/**
 * Reads the user's saved settings from storage.
 * Falls back to defaults if nothing is saved yet.
 */
async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(SETTINGS_KEY, (result) => {
      resolve(result[SETTINGS_KEY] ?? {});
    });
  });
}

/**
 * Fetches Letterboxd rating with user-controlled cache TTL.
 *
 * @param {string}      title
 * @param {string|null} year
 * @param {string|null} hsSlug      — Hotstar URL slug, e.g. "toy-story"
 * @param {string}      contentId   — Hotstar numeric content ID, e.g. "1660010197"
 * @param {boolean}     yearFromUrl — always false for Hotstar (slugs never embed years)
 */
async function handleGetRating(title, year, hsSlug, contentId, yearFromUrl) {
  if (!title || title.trim().length < 1) return null;

  // Read user setting — default to 7 days if not set
  const settings = await getSettings();
  const cacheDays = settings.cacheDurationDays ?? 7;
  const cacheTtlMs = cacheDays * 24 * 60 * 60 * 1000;

  // contentId is globally unique on Hotstar — use it as the primary cache key.
  // This guarantees two different films with the same title never share an entry.
  const cacheKey = contentId
    ? `lb:hs:v1:id:${contentId}`
    : `lb:hs:v1:${title.toLowerCase().trim()}:${year ?? ""}`;

  const cached = await getCached(cacheKey, cacheTtlMs);
  if (cached !== null) {
    console.log(`[LB-HS] Cache hit (${cacheDays}d TTL): "${contentId ?? title}"`);
    return cached;
  }

  console.log(`[LB-HS] Fetching: "${title}" (slug=${hsSlug}, contentId=${contentId}, year=${year})`);

  // Pass hsSlug as the slug parameter to letterboxd.js.
  // yearFromUrl is always false for Hotstar — TMDB lookup is the primary strategy.
  const result = await fetchLetterboxdRating(title, year, hsSlug, yearFromUrl);

  await setCached(cacheKey, result);
  return result;
}
