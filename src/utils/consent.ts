import type { FastifyRequest } from 'fastify';

export interface ConsentMeta {
  acceptedAt: Date;
  ip?: string;
  userAgent?: string;
  policyVersion: string;
}

export const CURRENT_POLICY_VERSION = '2027-01-01';

export function extractConsentMeta(request: FastifyRequest): ConsentMeta {
  const forwarded = request.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : request.ip;
  const userAgent =
    typeof request.headers['user-agent'] === 'string'
      ? request.headers['user-agent'].slice(0, 300)
      : undefined;

  return {
    acceptedAt: new Date(),
    ip: rawIp ? rawIp.trim().slice(0, 100) : undefined,
    userAgent,
    policyVersion: CURRENT_POLICY_VERSION,
  };
}
