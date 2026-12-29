import { FastifyPluginAsync } from 'fastify';
import { AgentProfile } from '../../models/AgentProfile.js';
import { AuditLog } from '../../models/AuditLog.js';
import { VerifyAgentBodySchema, VerifyAgentBody } from '../auth/schemas.js';

export const adminAgentRoutes: FastifyPluginAsync = async (fastify) => {
  // GET /api/v1/admin/agents (filter by status with pagination)
  fastify.get<{ Querystring: { status?: string; page?: string; limit?: string } }>(
    '/api/v1/admin/agents',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const filter: Record<string, any> = {};
      if (request.query.status && request.query.status !== 'all') {
        filter.verificationStatus = request.query.status;
      }

      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(request.query.limit || '50', 10)));
      const skip = (page - 1) * limit;

      const [agents, total] = await Promise.all([
        AgentProfile.find(filter)
          .populate('userId', 'name email phone avatar createdAt')
          .populate('verifiedBy', 'name email')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        AgentProfile.countDocuments(filter),
      ]);

      return reply.send({
        data: agents,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // PATCH /api/v1/admin/agents/:id/verify
  const verifyHandler = async (
    request: { params: { id: string }; body: VerifyAgentBody; user: { id: string; role: string }; id: string; ip: string },
    reply: any
  ) => {
    const { id } = request.params;
    const { status, rejectionReason } = request.body;

    if (status === 'rejected' && !rejectionReason) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'A rejection reason is required when rejecting an agent',
          requestId: request.id,
        },
      });
    }

    const agent = await AgentProfile.findById(id);
    if (!agent) {
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Agent profile not found',
          requestId: request.id,
        },
      });
    }

    agent.verificationStatus = status;
    agent.rejectionReason = status === 'rejected' ? rejectionReason : undefined;
    agent.verifiedBy = request.user.id as any;
    agent.verifiedAt = new Date();
    await agent.save();

    await AuditLog.create({
      actorId: request.user.id,
      actorRole: request.user.role,
      action: 'AGENT_VERIFIED',
      targetType: 'AgentProfile',
      targetId: agent._id,
      metadata: { status, rejectionReason },
      ip: request.ip,
    });

    return reply.send({
      data: {
        id: agent._id,
        verificationStatus: agent.verificationStatus,
        rejectionReason: agent.rejectionReason,
        verifiedAt: agent.verifiedAt,
      },
    });
  };

  // PATCH & POST /api/v1/admin/agents/:id/verify (POST fallback for Plesk WAF blocking PATCH)
  for (const method of ['PATCH', 'POST'] as const) {
    fastify.route<{ Params: { id: string }; Body: VerifyAgentBody }>({
      method,
      url: '/api/v1/admin/agents/:id/verify',
      schema: { body: VerifyAgentBodySchema },
      preHandler: [fastify.authenticate, fastify.requireRole('admin')],
      handler: verifyHandler as any,
    });
  }

  const jantriHandler = async (
    request: { params: { id: string }; body: { jantriEnabled: boolean }; user: { id: string; role: string }; id: string; ip: string },
    reply: any
  ) => {
    const { id } = request.params;
    const { jantriEnabled } = request.body;

    const agent = await AgentProfile.findById(id);
    if (!agent) {
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Agent profile not found',
          requestId: request.id,
        },
      });
    }

    agent.jantriEnabled = Boolean(jantriEnabled);
    await agent.save();

    await AuditLog.create({
      actorId: request.user.id,
      actorRole: request.user.role,
      action: 'AGENT_JANTRI_TOGGLED',
      targetType: 'AgentProfile',
      targetId: agent._id,
      metadata: { jantriEnabled: agent.jantriEnabled },
      ip: request.ip,
    });

    return reply.send({
      data: {
        id: agent._id,
        jantriEnabled: agent.jantriEnabled,
      },
    });
  };

  // PATCH & POST /api/v1/admin/agents/:id/jantri (POST fallback for Plesk WAF blocking PATCH)
  for (const method of ['PATCH', 'POST'] as const) {
    fastify.route<{ Params: { id: string }; Body: { jantriEnabled: boolean } }>({
      method,
      url: '/api/v1/admin/agents/:id/jantri',
      schema: {
        body: {
          type: 'object',
          required: ['jantriEnabled'],
          properties: { jantriEnabled: { type: 'boolean' } },
        },
      },
      preHandler: [fastify.authenticate, fastify.requireRole('admin')],
      handler: jantriHandler as any,
    });
  }
};
