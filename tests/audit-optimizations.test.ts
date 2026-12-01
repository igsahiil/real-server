import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

describe('Enterprise Audit Fixes & Optimizations', () => {
  let app: FastifyInstance;
  let agentToken: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const agentLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'agent@realestate.com', password: 'Agent@123456' },
    });
    agentToken = JSON.parse(agentLogin.body).data.token;
  });

  afterAll(async () => {
    await app.close();
  });

  it('handles geospatial $nearSphere search and countDocuments without crashing', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/properties?lat=23.0298&lng=72.5293&radiusKm=25',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(Array.isArray(body.data)).toBe(true);
    expect(typeof body.meta.total).toBe('number');
  });

  it('safely escapes regex metacharacters in city/locality search queries', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/properties?city=${encodeURIComponent('Ahmedabad([test')}&locality=${encodeURIComponent('Bodakdev.*+')}`,
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('returns 400 INVALID_ID instead of 500 on malformed ObjectId params', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/favorites/check/invalid-object-id-123',
      headers: { authorization: `Bearer ${agentToken}` },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error.code).toBe('INVALID_ID');
  });

  it('supports lightweight view=map projection omitting heavy description/amenities', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/properties?view=map&limit=5',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(Array.isArray(body.data)).toBe(true);
    if (body.data.length > 0) {
      expect(body.data[0].description).toBeUndefined();
      expect(body.data[0].amenities).toBeUndefined();
    }
  });
});
