import { FastifyPluginAsync } from 'fastify';
import { User } from '../../models/User.js';
import { AgentProfile } from '../../models/AgentProfile.js';
import { Property } from '../../models/Property.js';
import { Inquiry } from '../../models/Inquiry.js';
import { MasterData } from '../../models/MasterData.js';
import { AuditLog } from '../../models/AuditLog.js';
import { escapeRegex } from '../../utils/regex.js';

export const adminDashboardRoutes: FastifyPluginAsync = async (fastify) => {
  // GET /api/v1/admin/stats (Platform KPI Analytics via consolidated aggregations)
  fastify.get(
    '/api/v1/admin/stats',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const [userCounts, propertyCounts, pendingAgents, totalInquiries, recentProperties] =
        await Promise.all([
          User.aggregate([
            { $match: { role: { $in: ['user', 'agent'] } } },
            { $group: { _id: '$role', count: { $sum: 1 } } },
          ]),
          Property.aggregate([
            {
              $group: {
                _id: null,
                total: { $sum: 1 },
                approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
                pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
              },
            },
          ]),
          AgentProfile.countDocuments({ verificationStatus: 'pending' }),
          Inquiry.countDocuments(),
          Property.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .select('title price status location createdAt')
            .lean(),
        ]);

      const totalUsers = userCounts.find((u) => u._id === 'user')?.count || 0;
      const totalAgents = userCounts.find((u) => u._id === 'agent')?.count || 0;
      const propStats = propertyCounts[0] || { total: 0, approved: 0, pending: 0 };

      return reply.send({
        data: {
          metrics: {
            totalUsers,
            totalAgents,
            pendingAgents,
            totalProperties: propStats.total,
            approvedProperties: propStats.approved,
            pendingProperties: propStats.pending,
            totalInquiries,
          },
          recentProperties,
        },
      });
    }
  );

  // GET /api/v1/admin/users (Manage users and agents with pagination & safe regex)
  fastify.get<{ Querystring: { role?: string; search?: string; page?: string; limit?: string } }>(
    '/api/v1/admin/users',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const filter: Record<string, any> = {};
      if (request.query.role && request.query.role !== 'all') {
        filter.role = request.query.role;
      }
      if (request.query.search && request.query.search.trim()) {
        const safePattern = new RegExp(escapeRegex(request.query.search.trim()), 'i');
        filter.$or = [{ name: safePattern }, { email: safePattern }];
      }

      const page = Math.max(1, parseInt(request.query.page || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(request.query.limit || '50', 10)));
      const skip = (page - 1) * limit;

      const [users, total] = await Promise.all([
        User.find(filter)
          .select('-passwordHash')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(filter),
      ]);

      return reply.send({
        data: users,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    }
  );

  // PATCH /api/v1/admin/users/:id/block (Deactivate / Activate user)
  fastify.patch<{ Params: { id: string }; Body: { isBlocked: boolean } }>(
    '/api/v1/admin/users/:id/block',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const existing = await User.findById(request.params.id).select('role').lean();
      if (!existing) {
        return reply.status(404).send({
          error: { code: 'NOT_FOUND', message: 'User not found', requestId: request.id },
        });
      }

      // Safeguard: Do not block fellow admins
      if (existing.role === 'admin' && request.body.isBlocked) {
        return reply.status(403).send({
          error: { code: 'FORBIDDEN', message: 'Platform Administrator accounts cannot be blocked', requestId: request.id },
        });
      }

      const user = await User.findByIdAndUpdate(
        request.params.id,
        { isBlocked: request.body.isBlocked },
        { new: true }
      ).select('_id isBlocked').lean();

      if (!user) {
        return reply.status(404).send({
          error: { code: 'NOT_FOUND', message: 'User not found', requestId: request.id },
        });
      }

      await AuditLog.create({
        actorId: request.user.id,
        actorRole: request.user.role,
        action: user.isBlocked ? 'USER_BLOCKED' : 'USER_UNBLOCKED',
        targetType: 'User',
        targetId: user._id,
        ip: request.ip,
      });

      return reply.send({ data: { id: user._id, isBlocked: user.isBlocked } });
    }
  );

  // POST /api/v1/admin/master (Add city, locality, property type, or amenity)
  fastify.post<{
    Body: { type: 'city' | 'locality' | 'property_type' | 'amenity'; name: string; category?: string; parent?: string };
  }>(
    '/api/v1/admin/master',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      const { type, name, category, parent } = request.body;

      const item = await MasterData.create({
        type,
        name,
        category,
        parent,
        isActive: true,
      });

      return reply.status(201).send({ data: item });
    }
  );

  // DELETE /api/v1/admin/master/:id
  fastify.delete<{ Params: { id: string } }>(
    '/api/v1/admin/master/:id',
    { preHandler: [fastify.authenticate, fastify.requireRole('admin')] },
    async (request, reply) => {
      await MasterData.findByIdAndDelete(request.params.id);
      return reply.send({ data: { message: 'Master item deleted' } });
    }
  );
};
