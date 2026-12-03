import crypto from 'crypto';
import { FastifyPluginAsync } from 'fastify';
import { Property } from '../../models/Property.js';
import { AuditLog } from '../../models/AuditLog.js';
import {
  VerifyPropertyBodySchema,
  VerifyPropertyBody,
  GenerateShareTokenBodySchema,
  GenerateShareTokenBody,
} from './schemas.js';

export const adminPropertyRoutes: FastifyPluginAsync = async (fastify) => {
  // GET /api/v1/admin/properties (view all properties across all agents with filters & pagination)
  fastify.get<{ Querystring: { status?: string; visibility?: string; page?: string; limit?: string } }>(
    '/api/v1/admin/properties',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const filter: Record<string, any> = {};
      if (request.query.status && request.query.status !== 'all') {
        filter.status = request.query.status;
      }
      if (request.query.visibility && request.query.visibility !== 'all') {
        if (request.query.visibility === 'private') {
          filter.visibility = 'private';
        } else {
          filter.visibility = { $ne: 'private' };
        }
      }

      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(request.query.limit || '50', 10)));
      const skip = (page - 1) * limit;

      const [properties, total] = await Promise.all([
        Property.find(filter)
          .populate('agentId', 'name email phone avatar')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Property.countDocuments(filter),
      ]);

      return reply.send({
        data: properties,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // PATCH /api/v1/admin/properties/:id/verify (approve or reject listing)
  fastify.patch<{ Params: { id: string }; Body: VerifyPropertyBody }>(
    '/api/v1/admin/properties/:id/verify',
    {
      schema: { body: VerifyPropertyBodySchema },
      preHandler: [fastify.authenticate, fastify.requireRole('admin')],
    },
    async (request, reply) => {
      const { id } = request.params;
      const { status, rejectionReason } = request.body;

      if (status === 'rejected' && !rejectionReason) {
        return reply.status(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'A rejection reason is required when rejecting a listing',
            requestId: request.id,
          },
        });
      }

      const property = await Property.findById(id);
      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Property not found',
            requestId: request.id,
          },
        });
      }

      property.status = status;
      property.rejectionReason = status === 'rejected' ? rejectionReason : undefined;
      property.approvedBy = status === 'approved' ? (request.user.id as any) : undefined;
      property.approvedAt = status === 'approved' ? new Date() : undefined;

      await property.save();

      await AuditLog.create({
        actorId: request.user.id,
        actorRole: request.user.role,
        action: status === 'approved' ? 'PROPERTY_APPROVED' : 'PROPERTY_REJECTED',
        targetType: 'Property',
        targetId: property._id,
        metadata: { rejectionReason },
        ip: request.ip,
      });

      return reply.send({ data: property });
    }
  );

  // PATCH /api/v1/admin/properties/:id/feature
  fastify.patch<{ Params: { id: string }; Body: { isFeatured: boolean } }>(
    '/api/v1/admin/properties/:id/feature',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const { id } = request.params;
      const property = await Property.findByIdAndUpdate(
        id,
        { isFeatured: request.body.isFeatured },
        { new: true }
      );

      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Property not found',
            requestId: request.id,
          },
        });
      }

      return reply.send({ data: property });
    }
  );

  // POST /api/v1/admin/properties/:id/share-token (admin generates or returns active share link for any property)
  fastify.post<{ Params: { id: string }; Body: GenerateShareTokenBody }>(
    '/api/v1/admin/properties/:id/share-token',
    {
      schema: { body: GenerateShareTokenBodySchema },
      preHandler: [fastify.authenticate, fastify.requireRole('admin')],
    },
    async (request, reply) => {
      const property = await Property.findById(request.params.id);
      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Property not found',
            requestId: request.id,
          },
        });
      }

      const token = crypto.randomBytes(16).toString('hex');
      const expiresInDays = request.body?.expiresInDays ?? 30;
      const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

      property.shareToken = token;
      property.shareTokenExpiresAt = expiresAt;
      property.isShareTokenActive = true;
      await property.save();

      await AuditLog.create({
        actorId: request.user.id,
        actorRole: request.user.role,
        action: 'SHARE_TOKEN_GENERATED',
        targetType: 'Property',
        targetId: property._id,
        metadata: { expiresInDays, generatedByAdmin: true },
        ip: request.ip,
      });

      return reply.send({
        data: {
          shareToken: token,
          sharePath: `/properties/private/${token}`,
          expiresAt,
          isShareTokenActive: true,
        },
      });
    }
  );
};
