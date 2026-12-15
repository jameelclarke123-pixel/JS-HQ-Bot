// Tiny client for EA's public (unofficial) Pro Clubs endpoints: https://proclubs.ea.com/api/fc/
// No API key needed. EA can change or block these at any time, and it blocks many servers,
// so this works best when the bot runs on your own PC.
const BASE = 'https://proclubs.ea.com/api/fc';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://proclubs.ea.com/',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class EAError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function get(endpoint, params, retries = 1) {
  const url = new URL(`${BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new EAError(`EA answered HTTP ${res.status}`, res.status);
      return await res.json();
    } catch (err) {
      last = err.name === 'TimeoutError' ? new EAError('EA did not answer in time') : err;
      if (attempt < retries) await sleep(2500);
    }
  }
  throw last;
}

// Clubs matching a name -> [{ clubId, name }]
async function searchClub(name, platform = 'common-gen5') {
  const data = await get('allTimeLeaderboard/search', { platform, clubName: name });
  const list = Array.isArray(data) ? data : Object.values(data || {});
  return list.map((e) => ({
    clubId: String(e.clubId ?? (e.clubInfo && e.clubInfo.clubId) ?? ''),
    name: String((e.clubInfo && e.clubInfo.name) || e.name || ''),
  })).filter((c) => c.clubId);
}

// Latest matches (EA returns at most 10 per type). type: leagueMatch | friendlyMatch | playoffMatch
async function getMatches(clubId, platform = 'common-gen5', type = 'leagueMatch', count = 10) {
  const data = await get('clubs/matches', {
    platform, clubIds: String(clubId), matchType: type, maxResultCount: String(count),
  });
  return Array.isArray(data) ? data : [];
}

module.exports = { searchClub, getMatches, EAError, sleep };
