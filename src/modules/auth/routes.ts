import { FastifyPluginAsync } from 'fastify';
import { AuthService } from './service.js';
import { extractConsentMeta } from '../../utils/consent.js';
import { User } from '../../models/User.js';
import { AgentProfile } from '../../models/AgentProfile.js';
import {
  RegisterBodySchema,
  RegisterAgentBodySchema,
  LoginBodySchema,
  GoogleLoginBodySchema,
  WhatsAppSendOtpBodySchema,
  WhatsAppVerifyOtpBodySchema,
  ChangePasswordBodySchema,
  ForgotPasswordSendOtpBodySchema,
  ForgotPasswordResetBodySchema,
  RegisterBody,
  RegisterAgentBody,
  LoginBody,
  GoogleLoginBody,
  WhatsAppSendOtpBody,
  WhatsAppVerifyOtpBody,
  ChangePasswordBody,
  ForgotPasswordSendOtpBody,
  ForgotPasswordResetBody,
} from './schemas.js';

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  const isProd = process.env.NODE_ENV === 'production';
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    secure: isProd,
    sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
    maxAge: 7 * 24 * 60 * 60, // 7 days
  };

  // POST /api/v1/auth/register (User)
  fastify.post<{ Body: RegisterBody }>(
    '/api/v1/auth/register',
    { schema: { body: RegisterBodySchema } },
    async (request, reply) => {
      const { user } = await AuthService.registerUser(request.body, extractConsentMeta(request));

      const token = fastify.jwt.sign(
        { id: user._id.toString(), email: user.email || '', role: user.role },
        { expiresIn: '7d' }
      );

      reply.setCookie('token', token, cookieOptions);

      return reply.status(201).send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
          },
          token,
        },
      });
    }
  );

  // POST /api/v1/auth/register-agent
  fastify.post<{ Body: RegisterAgentBody }>(
    '/api/v1/auth/register-agent',
    { schema: { body: RegisterAgentBodySchema } },
    async (request, reply) => {
      const { user, profile } = await AuthService.registerAgent(request.body, extractConsentMeta(request));

      const token = fastify.jwt.sign(
        { id: user._id.toString(), email: user.email || '', role: user.role },
        { expiresIn: '7d' }
      );

      reply.setCookie('token', token, cookieOptions);

      return reply.status(201).send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
          },
          agentProfile: {
            id: profile._id,
            agencyName: profile.agencyName,
            licenseNo: profile.licenseNo,
            verificationStatus: profile.verificationStatus,
            jantriEnabled: Boolean(profile.jantriEnabled),
          },
          token,
        },
      });
    }
  );

  // POST /api/v1/auth/login
  fastify.post<{ Body: LoginBody }>(
    '/api/v1/auth/login',
    { schema: { body: LoginBodySchema } },
    async (request, reply) => {
      const { user, profile } = await AuthService.login(request.body);

      const token = fastify.jwt.sign(
        { id: user._id.toString(), email: user.email || '', role: user.role },
        { expiresIn: '7d' }
      );

      reply.setCookie('token', token, cookieOptions);

      return reply.send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
          },
          agentProfile: profile
            ? {
                id: profile._id,
                agencyName: profile.agencyName,
                licenseNo: profile.licenseNo,
                verificationStatus: profile.verificationStatus,
                rejectionReason: profile.rejectionReason,
                jantriEnabled: Boolean(profile.jantriEnabled),
              }
            : undefined,
          token,
        },
      });
    }
  );

  // POST /api/v1/auth/google
  fastify.post<{ Body: GoogleLoginBody }>(
    '/api/v1/auth/google',
    { schema: { body: GoogleLoginBodySchema } },
    async (request, reply) => {
      const { user, profile } = await AuthService.loginWithGoogle(
        request.body.idToken,
        extractConsentMeta(request)
      );

      const token = fastify.jwt.sign(
        { id: user._id.toString(), email: user.email || '', role: user.role },
        { expiresIn: '7d' }
      );

      reply.setCookie('token', token, cookieOptions);

      return reply.send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
            avatar: user.avatar,
          },
          agentProfile: profile
            ? {
                id: profile._id,
                agencyName: profile.agencyName,
                licenseNo: profile.licenseNo,
                verificationStatus: profile.verificationStatus,
                rejectionReason: profile.rejectionReason,
                jantriEnabled: Boolean(profile.jantriEnabled),
              }
            : undefined,
          token,
        },
      });
    }
  );

  // POST /api/v1/auth/whatsapp/send-otp
  fastify.post<{ Body: WhatsAppSendOtpBody }>(
    '/api/v1/auth/whatsapp/send-otp',
    { schema: { body: WhatsAppSendOtpBodySchema } },
    async (request, reply) => {
      const result = await AuthService.sendWhatsAppOtp(request.body.phone);
      return reply.send({ data: result });
    }
  );

  // POST /api/v1/auth/whatsapp/verify-otp
  fastify.post<{ Body: WhatsAppVerifyOtpBody }>(
    '/api/v1/auth/whatsapp/verify-otp',
    { schema: { body: WhatsAppVerifyOtpBodySchema } },
    async (request, reply) => {
      const { user, profile } = await AuthService.verifyWhatsAppOtp(request.body);

      const token = fastify.jwt.sign(
        { id: user._id.toString(), email: user.email || '', role: user.role },
        { expiresIn: '7d' }
      );

      reply.setCookie('token', token, cookieOptions);

      return reply.send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
          },
          agentProfile: profile
            ? {
                id: profile._id,
                agencyName: profile.agencyName,
                licenseNo: profile.licenseNo,
                verificationStatus: profile.verificationStatus,
                rejectionReason: profile.rejectionReason,
                jantriEnabled: Boolean(profile.jantriEnabled),
              }
            : undefined,
          token,
        },
      });
    }
  );

  // POST /api/v1/auth/logout
  fastify.post('/api/v1/auth/logout', async (request, reply) => {
    reply.clearCookie('token', {
      path: '/',
      secure: isProd,
      sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
    });
    return reply.send({ data: { message: 'Logged out successfully' } });
  });

  // POST /api/v1/auth/change-password (Authenticated: admin, agent, user)
  fastify.post<{ Body: ChangePasswordBody }>(
    '/api/v1/auth/change-password',
    {
      preHandler: [fastify.authenticate],
      schema: { body: ChangePasswordBodySchema },
    },
    async (request, reply) => {
      await AuthService.changePassword(
        request.user.id,
        request.body.currentPassword,
        request.body.newPassword
      );
      return reply.send({ data: { message: 'Password updated successfully.' } });
    }
  );

  // POST /api/v1/auth/forgot-password/send-otp (Agent / User mobile OTP)
  fastify.post<{ Body: ForgotPasswordSendOtpBody }>(
    '/api/v1/auth/forgot-password/send-otp',
    { schema: { body: ForgotPasswordSendOtpBodySchema } },
    async (request, reply) => {
      const result = await AuthService.sendPasswordResetOtp(request.body.phone);
      return reply.send({ data: result });
    }
  );

  // POST /api/v1/auth/forgot-password/reset (Agent / User mobile OTP reset)
  fastify.post<{ Body: ForgotPasswordResetBody }>(
    '/api/v1/auth/forgot-password/reset',
    { schema: { body: ForgotPasswordResetBodySchema } },
    async (request, reply) => {
      await AuthService.resetPasswordWithOtp(request.body);
      return reply.send({ data: { message: 'Password reset successfully. Please sign in.' } });
    }
  );

  // GET /api/v1/auth/me
  fastify.get(
    '/api/v1/auth/me',
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { user, profile } = await AuthService.getMe(request.user.id);

      return reply.send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
            avatar: user.avatar,
          },
          agentProfile: profile
            ? {
                id: profile._id,
                agencyName: profile.agencyName,
                licenseNo: profile.licenseNo,
                idProofUrl: profile.idProofUrl,
                address: profile.address,
                bio: profile.bio,
                verificationStatus: profile.verificationStatus,
                rejectionReason: profile.rejectionReason,
                jantriEnabled: Boolean(profile.jantriEnabled),
              }
            : undefined,
        },
      });
    }
  );

  // PATCH /api/v1/auth/profile
  fastify.patch<{
    Body: {
      name?: string;
      phone?: string;
      agencyName?: string;
      licenseNo?: string;
      address?: string;
      bio?: string;
    };
  }>(
    '/api/v1/auth/profile',
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { name, phone, agencyName, licenseNo, address, bio } = request.body || {};

      const userUpdates: Record<string, string> = {};
      if (typeof name === 'string' && name.trim().length >= 2) {
        userUpdates.name = name.trim();
      }
      if (typeof phone === 'string') {
        userUpdates.phone = phone.trim();
      }

      if (Object.keys(userUpdates).length > 0) {
        await User.findByIdAndUpdate(request.user.id, { $set: userUpdates });
      }

      if (request.user.role === 'agent') {
        const profileUpdates: Record<string, string> = {};
        if (typeof agencyName === 'string') profileUpdates.agencyName = agencyName.trim();
        if (typeof licenseNo === 'string') profileUpdates.licenseNo = licenseNo.trim();
        if (typeof address === 'string') profileUpdates.address = address.trim();
        if (typeof bio === 'string') profileUpdates.bio = bio.trim();

        if (Object.keys(profileUpdates).length > 0) {
          await AgentProfile.findOneAndUpdate(
            { userId: request.user.id },
            { $set: profileUpdates }
          );
        }
      }

      const { user, profile } = await AuthService.getMe(request.user.id);
      return reply.send({
        data: {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
            avatar: user.avatar,
          },
          agentProfile: profile
            ? {
                id: profile._id,
                agencyName: profile.agencyName,
                licenseNo: profile.licenseNo,
                idProofUrl: profile.idProofUrl,
                address: profile.address,
                bio: profile.bio,
                verificationStatus: profile.verificationStatus,
                rejectionReason: profile.rejectionReason,
                jantriEnabled: Boolean(profile.jantriEnabled),
              }
            : undefined,
        },
      });
    }
  );
};
