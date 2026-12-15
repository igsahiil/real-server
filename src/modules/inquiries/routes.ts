import { FastifyPluginAsync } from 'fastify';
import { Inquiry } from '../../models/Inquiry.js';
import { Property } from '../../models/Property.js';
import {
  CreateInquiryBodySchema,
  UpdateInquiryStatusBodySchema,
  CreateInquiryBody,
  UpdateInquiryStatusBody,
} from './schemas.js';

export const inquiryRoutes: FastifyPluginAsync = async (fastify) => {
  // POST /api/v1/inquiries (submit inquiry on property)
  fastify.post<{ Body: CreateInquiryBody }>(
    '/api/v1/inquiries',
    { schema: { body: CreateInquiryBodySchema } },
    async (request, reply) => {
      const { propertyId, name, email, phone, message, preferredTime } = request.body;

      const property = await Property.findById(propertyId)
        .select('agentId postedByType status visibility isShareTokenActive')
        .lean();
      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Property listing not found',
            requestId: request.id,
          },
        });
      }

      const isInquirable =
        property.status === 'approved' ||
        (property.visibility === 'private' && property.isShareTokenActive);
      if (!isInquirable) {
        return reply.status(400).send({
          error: {
            code: 'PROPERTY_UNAVAILABLE',
            message: 'Inquiries can only be submitted on active approved or shared listings',
            requestId: request.id,
          },
        });
      }

      // Check if user is authenticated optionally
      let userId: string | undefined;
      const token = request.cookies.token || request.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (token) {
        try {
          const decoded: any = fastify.jwt.verify(token);
          userId = decoded.id;
        } catch {
          // Guest user, ignore JWT error
        }
      }

      const routeToAdmin =
        !property.agentId ||
        property.postedByType === 'guest' ||
        property.postedByType === 'user';

      const inquiry = await Inquiry.create({
        propertyId: property._id,
        agentId: routeToAdmin ? undefined : property.agentId,
        routedToAdmin: routeToAdmin,
        userId,
        name,
        email,
        phone,
        message,
        preferredTime,
        status: 'new',
      });

      return reply.status(201).send({
        data: {
          id: inquiry._id,
          message: routeToAdmin
            ? 'Inquiry sent successfully to our Admin team'
            : 'Inquiry sent successfully to the listing agent',
          status: inquiry.status,
        },
      });
    }
  );

  // GET /api/v1/inquiries/my (user's own submitted inquiries)
  fastify.get<{ Querystring: { page?: string; limit?: string } }>(
    '/api/v1/inquiries/my',
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(request.query.limit || '50', 10)));
      const skip = (page - 1) * limit;

      const filter = {
        $or: [{ userId: request.user.id }, { email: request.user.email }],
      };

      const [inquiries, total] = await Promise.all([
        Inquiry.find(filter)
          .populate('propertyId', 'title slug price location images')
          .populate('agentId', 'name email phone avatar')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Inquiry.countDocuments(filter),
      ]);

      return reply.send({
        data: inquiries,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // GET /api/v1/agent/inquiries (leads for the agent)
  fastify.get<{ Querystring: { status?: string; page?: string; limit?: string } }>(
    '/api/v1/agent/inquiries',
    { preHandler: [fastify.authenticate, fastify.requireVerifiedAgent] },
    async (request, reply) => {
      const filter: Record<string, any> = { agentId: request.user.id };
      if (request.query.status && request.query.status !== 'all') {
        filter.status = request.query.status;
      }

      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(request.query.limit || '50', 10)));
      const skip = (page - 1) * limit;

      const [inquiries, total] = await Promise.all([
        Inquiry.find(filter)
          .populate('propertyId', 'title slug price location images')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Inquiry.countDocuments(filter),
      ]);

      return reply.send({
        data: inquiries,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // PATCH /api/v1/agent/inquiries/:id/status (agent updates lead pipeline status)
  fastify.patch<{ Params: { id: string }; Body: UpdateInquiryStatusBody }>(
    '/api/v1/agent/inquiries/:id/status',
    {
      schema: { body: UpdateInquiryStatusBodySchema },
      preHandler: [fastify.authenticate, fastify.requireVerifiedAgent],
    },
    async (request, reply) => {
      const { id } = request.params;
      const { status, notes } = request.body;

      const inquiry = await Inquiry.findOne({
        _id: id,
        agentId: request.user.id,
      });

      if (!inquiry) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Inquiry not found or not assigned to you',
            requestId: request.id,
          },
        });
      }

      inquiry.status = status;
      if (notes !== undefined) inquiry.notes = notes;
      await inquiry.save();

      return reply.send({ data: inquiry });
    }
  );

  // GET /api/v1/admin/inquiries (all leads across every agent for admin)
  fastify.get<{ Querystring: { status?: string; agentId?: string; page?: string; limit?: string } }>(
    '/api/v1/admin/inquiries',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const filter: Record<string, any> = {};
      if (request.query.status && request.query.status !== 'all') {
        filter.status = request.query.status;
      }
      if (request.query.agentId) {
        filter.agentId = request.query.agentId;
      }

      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(200, Math.max(1, parseInt(request.query.limit || '100', 10)));
      const skip = (page - 1) * limit;

      const [inquiries, total] = await Promise.all([
        Inquiry.find(filter)
          .populate('propertyId', 'title slug price location images')
          .populate('agentId', 'name email phone')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Inquiry.countDocuments(filter),
      ]);

      return reply.send({
        data: inquiries,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // PATCH /api/v1/admin/inquiries/:id/status (admin updates lead status/notes)
  fastify.patch<{ Params: { id: string }; Body: UpdateInquiryStatusBody }>(
    '/api/v1/admin/inquiries/:id/status',
    {
      schema: { body: UpdateInquiryStatusBodySchema },
      preHandler: [fastify.authenticate, fastify.requireRole('admin')],
    },
    async (request, reply) => {
      const { id } = request.params;
      const { status, notes } = request.body;

      const inquiry = await Inquiry.findById(id);
      if (!inquiry) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Inquiry not found',
            requestId: request.id,
          },
        });
      }

      inquiry.status = status;
      if (notes !== undefined) inquiry.notes = notes;
      await inquiry.save();

      return reply.send({ data: inquiry });
    }
  );
};
