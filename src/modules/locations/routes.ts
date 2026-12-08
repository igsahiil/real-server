import { FastifyPluginAsync } from 'fastify';
import { config } from '../../config/env.js';
import { LocationDirectory } from '../../models/LocationDirectory.js';
import { escapeRegex } from '../../utils/regex.js';

const DATA_GOV_BASE_URL = 'https://api.data.gov.in/resource';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

interface DataGovRecord {
  circlename?: string;
  regionname?: string;
  divisionname?: string;
  officename?: string;
  pincode?: string;
  officetype?: string;
  delivery?: string;
  district?: string;
  statename?: string;
  latitude?: string;
  longitude?: string;
}

export interface GovVillageItem {
  name: string;
  pincode?: string;
  district?: string;
  state?: string;
  latitude?: number;
  longitude?: number;
}

const cache = new Map<string, { expiresAt: number; data: unknown }>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown) {
  if (cache.size > 1000) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

function cleanOfficeName(raw?: string): string {
  return String(raw || '')
    .replace(/\s+(B\.?O\.?|S\.?O\.?|H\.?O\.?|G\.?P\.?O\.?)$/i, '')
    .trim();
}

function normalizeText(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function fuzzyDistrictMatch(recordDistrict: string, targetDistrict: string): boolean {
  const a = normalizeText(recordDistrict);
  const b = normalizeText(targetDistrict);
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  // Handle common spelling variants like Ahmedabad / Ahmadabad
  const stripVowels = (s: string) => s.replace(/[aeiou]/g, '');
  return stripVowels(a) === stripVowels(b);
}

function parseCoord(raw?: string): number | undefined {
  if (!raw || raw === 'NA') return undefined;
  const num = parseFloat(raw);
  return Number.isFinite(num) ? num : undefined;
}

async function fetchDataGovRecords(params: Record<string, string>): Promise<DataGovRecord[]> {
  if (!config.dataGovApiKey) return [];

  const url = new URL(`${DATA_GOV_BASE_URL}/${config.dataGovPincodeResourceId}`);
  url.searchParams.set('api-key', config.dataGovApiKey);
  url.searchParams.set('format', 'json');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(7000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { records?: DataGovRecord[] };
    return Array.isArray(json?.records) ? json.records : [];
  } catch {
    return [];
  }
}

async function getStateRecords(stateName: string): Promise<DataGovRecord[]> {
  const stateUpper = stateName.trim().toUpperCase();
  const cacheKey = `state:${stateUpper}`;
  const cached = getCached<DataGovRecord[]>(cacheKey);
  if (cached) return cached;

  // Fetch up to 2000 records for the state (2 pages of 1000) and cache for 24h
  const page1 = await fetchDataGovRecords({
    'filters[statename]': stateUpper,
    limit: '1000',
    offset: '0',
  });
  let all = page1;
  if (page1.length === 1000) {
    const page2 = await fetchDataGovRecords({
      'filters[statename]': stateUpper,
      limit: '1000',
      offset: '1000',
    });
    all = [...page1, ...page2];
  }

  setCached(cacheKey, all);
  return all;
}

export const locationRoutes: FastifyPluginAsync = async (fastify) => {
  // GET /api/v1/locations/db/districts?state=Gujarat
  fastify.get<{ Querystring: { state?: string } }>(
    '/api/v1/locations/db/districts',
    async (request, reply) => {
      const state = (request.query.state || '').trim();
      if (!state) return { data: [] };

      reply.header('Cache-Control', 'public, max-age=3600');
      const cacheKey = `db:districts:${state.toLowerCase()}`;
      const cached = getCached<string[]>(cacheKey);
      if (cached) return { data: cached };

      const districts = await LocationDirectory.distinct('district', {
        state: new RegExp(`^${escapeRegex(state)}$`, 'i'),
      });
      const sorted = (districts as string[]).filter(Boolean).sort((a, b) => a.localeCompare(b));
      setCached(cacheKey, sorted);
      return { data: sorted };
    }
  );

  // GET /api/v1/locations/db/talukas?state=Gujarat&district=Ahmedabad
  fastify.get<{ Querystring: { state?: string; district?: string } }>(
    '/api/v1/locations/db/talukas',
    async (request, reply) => {
      const state = (request.query.state || '').trim();
      const district = (request.query.district || '').trim();
      if (!state || !district) return { data: [] };

      reply.header('Cache-Control', 'public, max-age=3600');
      const cacheKey = `db:talukas:${state.toLowerCase()}|${district.toLowerCase()}`;
      const cached = getCached<string[]>(cacheKey);
      if (cached) return { data: cached };

      const talukas = await LocationDirectory.distinct('taluka', {
        state: new RegExp(`^${escapeRegex(state)}$`, 'i'),
        district: new RegExp(`^${escapeRegex(district)}$`, 'i'),
      });
      const sorted = (talukas as string[]).filter(Boolean).sort((a, b) => a.localeCompare(b));
      setCached(cacheKey, sorted);
      return { data: sorted };
    }
  );

  // GET /api/v1/locations/db/villages?state=Gujarat&district=Ahmedabad&taluka=Asarva&q=
  fastify.get<{ Querystring: { state?: string; district?: string; taluka?: string; q?: string } }>(
    '/api/v1/locations/db/villages',
    async (request, reply) => {
      const state = (request.query.state || '').trim();
      const district = (request.query.district || '').trim();
      const taluka = (request.query.taluka || '').trim();
      const q = (request.query.q || '').trim();

      if (!state || !district) return { data: [] };

      reply.header('Cache-Control', 'public, max-age=3600');
      const cacheKey = `db:villages:${state.toLowerCase()}|${district.toLowerCase()}|${taluka.toLowerCase()}|${q.toLowerCase()}`;
      const cached = getCached<Array<{ name: string; type?: string; villageCode?: number }>>(cacheKey);
      if (cached) return { data: cached };

      const filter: Record<string, unknown> = {
        state: new RegExp(`^${escapeRegex(state)}$`, 'i'),
        district: new RegExp(`^${escapeRegex(district)}$`, 'i'),
      };
      if (taluka) {
        filter.taluka = new RegExp(`^${escapeRegex(taluka)}$`, 'i');
      }
      if (q) {
        filter.village = new RegExp(escapeRegex(q), 'i');
      }

      const docs = await LocationDirectory.find(filter)
        .select('village type villageCode')
        .sort({ village: 1 })
        .limit(500)
        .lean();

      const seen = new Set<string>();
      const results: Array<{ name: string; type?: string; villageCode?: number }> = [];
      for (const d of docs) {
        const name = String(d.village || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          name,
          type: d.type,
          villageCode: d.villageCode,
        });
      }

      setCached(cacheKey, results);
      return { data: results };
    }
  );

  // GET /api/v1/locations/gov/pincode?pin=380015
  fastify.get<{
    Querystring: { pin?: string };
  }>('/api/v1/locations/gov/pincode', async (request, reply) => {
    const pin = (request.query.pin || '').trim();
    if (!/^\d{6}$/.test(pin)) {
      return { data: null };
    }

    reply.header('Cache-Control', 'public, max-age=86400');
    const cacheKey = `pin:${pin}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return { data: cached };

    const records = await fetchDataGovRecords({
      'filters[pincode]': pin,
      limit: '50',
    });

    if (records.length === 0) {
      return { data: null };
    }

    const primary = records[0];
    const toTitleCase = (s?: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();

    const state = toTitleCase(primary.statename);
    const district = toTitleCase(primary.district);
    const division = String(primary.divisionname || '')
      .replace(/\s+(City|East|West|North|South)?\s*Division$/i, '')
      .trim();

    const villages = Array.from(
      new Set(records.map((r) => cleanOfficeName(r.officename)).filter(Boolean))
    );

    const firstWithCoords = records.find(
      (r) => parseCoord(r.latitude) !== undefined && parseCoord(r.longitude) !== undefined
    );

    const result = {
      state,
      district,
      taluka: division || district,
      city: division || district,
      villages,
      latitude: parseCoord(firstWithCoords?.latitude),
      longitude: parseCoord(firstWithCoords?.longitude),
    };

    setCached(cacheKey, result);
    return { data: result };
  });

  // GET /api/v1/locations/gov/villages?state=Gujarat&district=Ahmedabad&q=
  fastify.get<{
    Querystring: { state?: string; district?: string; q?: string };
  }>('/api/v1/locations/gov/villages', async (request, reply) => {
    const state = (request.query.state || '').trim();
    const district = (request.query.district || '').trim();
    const q = (request.query.q || '').trim().toLowerCase();

    if (!state && !district && q.length < 2) {
      return { data: [] };
    }

    reply.header('Cache-Control', 'public, max-age=86400');
    const cacheKey = `villages:${state.toLowerCase()}|${district.toLowerCase()}|${q}`;
    const cached = getCached<GovVillageItem[]>(cacheKey);
    if (cached) return { data: cached };

    let records: DataGovRecord[] = [];
    if (district) {
      records = await fetchDataGovRecords({
        'filters[district]': district.toUpperCase(),
        limit: '500',
      });
    }

    if (records.length === 0 && state) {
      const stateRecords = await getStateRecords(state);
      records = district
        ? stateRecords.filter((r) => fuzzyDistrictMatch(r.district || '', district))
        : stateRecords;
    }

    const seen = new Set<string>();
    const items: GovVillageItem[] = [];

    for (const r of records) {
      const name = cleanOfficeName(r.officename);
      if (!name) continue;
      if (q && !name.toLowerCase().includes(q)) continue;

      const key = `${name.toLowerCase()}|${r.pincode || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);

      items.push({
        name,
        pincode: r.pincode,
        district: r.district,
        state: r.statename,
        latitude: parseCoord(r.latitude),
        longitude: parseCoord(r.longitude),
      });

      if (items.length >= 500) break;
    }

    setCached(cacheKey, items);
    return { data: items };
  });
};
