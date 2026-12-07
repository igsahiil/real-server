import { FastifyPluginAsync } from 'fastify';

type LocationSearchType = 'district' | 'taluka' | 'city' | 'locality' | 'street';

export interface LocationSuggestion {
  value: string;
  label: string;
  subtitle?: string;
  state?: string;
  district?: string;
  taluka?: string;
  city?: string;
  locality?: string;
  pincode?: string;
  source: 'india-post' | 'osm';
}

interface CacheEntry {
  expiresAt: number;
  data: LocationSuggestion[];
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_CACHE_SIZE = 2000;
const cache = new Map<string, CacheEntry>();

let lastNominatimCall = 0;

function getCached(key: string): LocationSuggestion[] | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key: string, data: LocationSuggestion[]) {
  if (cache.size >= MAX_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

function normalizeMatch(a?: string, b?: string): boolean {
  if (!a || !b) return true;
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  return na.includes(nb) || nb.includes(na);
}

interface PhotonFeature {
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    district?: string;
    suburb?: string;
    neighbourhood?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
    country?: string;
    osm_key?: string;
    osm_value?: string;
  };
}

async function fetchPhotonSuggestions(
  q: string,
  type: LocationSearchType,
  ctx: { state?: string; district?: string; taluka?: string; city?: string }
): Promise<LocationSuggestion[]> {
  const contextParts = [ctx.city, ctx.taluka, ctx.district, ctx.state].filter(Boolean);
  const fullQuery = contextParts.length > 0 ? `${q}, ${contextParts.join(', ')}, India` : `${q}, India`;

  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', fullQuery);
  url.searchParams.set('limit', '15');
  url.searchParams.set('lang', 'en');
  // India bounding box: minLon, minLat, maxLon, maxLat
  url.searchParams.set('bbox', '68.1,6.5,97.4,35.7');

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(2500),
      headers: { 'User-Agent': 'RVGroupLtd/1.0' },
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as { features?: PhotonFeature[] };
    const features = Array.isArray(payload?.features) ? payload.features : [];

    const results: LocationSuggestion[] = [];
    for (const f of features) {
      const p = f.properties || {};
      if (p.countrycode && p.countrycode.toUpperCase() !== 'IN') continue;

      const state = p.state?.trim() || '';
      const district = (p.county || p.district || '').replace(/\s+District$/i, '').trim();
      const taluka = (p.county || '').replace(/\s+(Taluka|Tehsil)$/i, '').trim();
      const city = (p.city || p.town || p.village || '').trim();
      const locality = (p.locality || p.suburb || p.neighbourhood || p.district || p.village || '').trim();
      const streetName = (p.street || (p.osm_key === 'highway' ? p.name : '') || p.name || '').trim();

      let value = '';
      if (type === 'street') {
        value = streetName || [p.name, locality].filter(Boolean).join(', ');
      } else if (type === 'locality') {
        value = locality || p.name || '';
      } else if (type === 'taluka') {
        value = taluka || p.name || '';
      } else if (type === 'district') {
        value = district || p.name || '';
      } else {
        value = city || p.name || '';
      }

      value = value.trim();
      if (!value) continue;

      if (ctx.state && state && !normalizeMatch(state, ctx.state)) continue;

      const subtitleParts =
        type === 'street'
          ? [locality, city, district, state].filter((s) => s && s.toLowerCase() !== value.toLowerCase())
          : [city, district, state].filter((s) => s && s.toLowerCase() !== value.toLowerCase());

      results.push({
        value,
        label: value,
        subtitle: Array.from(new Set(subtitleParts)).slice(0, 3).join(', '),
        state: state || undefined,
        district: district || undefined,
        taluka: taluka || undefined,
        city: city || undefined,
        locality: locality || undefined,
        pincode: p.postcode || undefined,
        source: 'osm',
      });
    }

    return results;
  } catch {
    return [];
  }
}

interface IndiaPostOffice {
  Name?: string;
  Block?: string;
  District?: string;
  Division?: string;
  State?: string;
  Pincode?: string;
}

async function fetchIndiaPostSuggestions(
  q: string,
  type: LocationSearchType,
  ctx: { state?: string; district?: string }
): Promise<LocationSuggestion[]> {
  if (type === 'street' || q.trim().length < 3) return [];

  try {
    const res = await fetch(
      `https://api.postalpincode.in/postoffice/${encodeURIComponent(q.trim())}`,
      { signal: AbortSignal.timeout(1500) }
    );
    if (!res.ok) return [];
    const payload = (await res.json()) as Array<{
      Status?: string;
      PostOffice?: IndiaPostOffice[];
    }>;
    const first = Array.isArray(payload) ? payload[0] : null;
    if (!first || first.Status !== 'Success' || !Array.isArray(first.PostOffice)) {
      return [];
    }

    const results: LocationSuggestion[] = [];
    for (const po of first.PostOffice.slice(0, 25)) {
      const state = po.State?.trim() || '';
      const district = po.District?.trim() || '';
      const rawBlock = po.Block?.trim() || '';
      const taluka = rawBlock && rawBlock !== 'NA' ? rawBlock : district;
      const name = po.Name?.trim() || '';

      if (ctx.state && state && !normalizeMatch(state, ctx.state)) continue;
      if (ctx.district && district && !normalizeMatch(district, ctx.district)) continue;

      let value = name;
      if (type === 'taluka') value = taluka;
      else if (type === 'district') value = district;

      if (!value) continue;

      const subtitle = [taluka, district, state, po.Pincode]
        .filter((s) => s && s.toLowerCase() !== value.toLowerCase())
        .join(', ');

      results.push({
        value,
        label: value,
        subtitle,
        state: state || undefined,
        district: district || undefined,
        taluka: taluka || undefined,
        locality: name || undefined,
        pincode: po.Pincode || undefined,
        source: 'india-post',
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchNominatimFallback(
  q: string,
  type: LocationSearchType,
  ctx: { state?: string; district?: string; city?: string }
): Promise<LocationSuggestion[]> {
  const now = Date.now();
  if (now - lastNominatimCall < 1100) return [];
  lastNominatimCall = now;

  const query = [q, ctx.city, ctx.district, ctx.state].filter(Boolean).join(', ');
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'json');
  url.searchParams.set('q', query);
  url.searchParams.set('countrycodes', 'in');
  url.searchParams.set('limit', '10');
  url.searchParams.set('addressdetails', '1');

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(4500),
      headers: {
        'Accept-Language': 'en',
        'User-Agent': 'RVGroupLtd/1.0',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      display_name?: string;
      address?: Record<string, string>;
    }>;
    if (!Array.isArray(data)) return [];

    return data
      .map((item) => {
        const addr = item.address || {};
        const state = addr.state || '';
        const district = (addr.state_district || addr.district || '').replace(/\s+District$/i, '').trim();
        const taluka = (addr.county || addr.subdistrict || '').replace(/\s+(Taluka|Tehsil)$/i, '').trim();
        const city = addr.city || addr.town || addr.municipality || '';
        const locality = addr.suburb || addr.neighbourhood || addr.quarter || addr.village || '';
        const road = addr.road || addr.street || '';

        let value = '';
        if (type === 'street') value = road || item.display_name?.split(',')[0] || '';
        else if (type === 'locality') value = locality || item.display_name?.split(',')[0] || '';
        else if (type === 'taluka') value = taluka || item.display_name?.split(',')[0] || '';
        else if (type === 'district') value = district || item.display_name?.split(',')[0] || '';
        else value = city || item.display_name?.split(',')[0] || '';

        value = value.trim();
        if (!value) return null;

        return {
          value,
          label: value,
          subtitle: [locality, city, district, state]
            .filter((s) => s && s.toLowerCase() !== value.toLowerCase())
            .slice(0, 3)
            .join(', '),
          state: state || undefined,
          district: district || undefined,
          taluka: taluka || undefined,
          city: city || undefined,
          locality: locality || undefined,
          pincode: addr.postcode || undefined,
          source: 'osm' as const,
        };
      })
      .filter(Boolean) as LocationSuggestion[];
  } catch {
    return [];
  }
}

export const locationRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get<{
    Querystring: {
      q?: string;
      type?: LocationSearchType;
      state?: string;
      district?: string;
      taluka?: string;
      city?: string;
    };
  }>('/api/v1/locations/search', async (request, reply) => {
    const q = (request.query.q || '').trim();
    const type: LocationSearchType = request.query.type || 'locality';
    const state = request.query.state?.trim();
    const district = request.query.district?.trim();
    const taluka = request.query.taluka?.trim();
    const city = request.query.city?.trim();

    if (q.length < 2) {
      return { data: [] };
    }

    reply.header('Cache-Control', 'public, max-age=3600');

    const cacheKey = `${type}|${state || ''}|${district || ''}|${taluka || ''}|${city || ''}|${q.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) {
      return { data: cached };
    }

    // Photon is fast (~200-400ms); only hit India Post (which can be slow) for locality or if Photon has < 3 matches
    const photonResults = await fetchPhotonSuggestions(q, type, { state, district, taluka, city });
    let indiaPostResults: LocationSuggestion[] = [];
    if (type !== 'street' && photonResults.length < 3 && q.length >= 3) {
      indiaPostResults = await fetchIndiaPostSuggestions(q, type, { state, district });
    }

    let combined = [...indiaPostResults, ...photonResults];

    if (combined.length === 0) {
      combined = await fetchNominatimFallback(q, type, { state, district, city });
    }

    // Deduplicate case-insensitively by value + subtitle
    const seen = new Set<string>();
    const deduped: LocationSuggestion[] = [];
    for (const item of combined) {
      const key = `${item.value.toLowerCase()}|${(item.district || '').toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }

    const finalResults = deduped.slice(0, 20);
    setCached(cacheKey, finalResults);

    return { data: finalResults };
  });
};
