import { Type, Static } from '@sinclair/typebox';

export const RegisterBodySchema = Type.Object({
  name: Type.String({ minLength: 2, maxLength: 100 }),
  email: Type.String({ format: 'email' }),
  password: Type.String({ minLength: 6, maxLength: 100 }),
  phone: Type.Optional(Type.String({ minLength: 7, maxLength: 20 })),
});
export type RegisterBody = Static<typeof RegisterBodySchema>;

export const RegisterAgentBodySchema = Type.Object({
  name: Type.String({ minLength: 2, maxLength: 100 }),
  email: Type.String({ format: 'email' }),
  password: Type.String({ minLength: 6, maxLength: 100 }),
  phone: Type.Optional(Type.String({ minLength: 7, maxLength: 20 })),
  agencyName: Type.Optional(Type.String({ minLength: 2, maxLength: 150 })),
  licenseNo: Type.Optional(Type.String({ minLength: 2, maxLength: 100 })),
  idProofUrl: Type.Optional(Type.String({ minLength: 2 })),
  address: Type.Optional(Type.String({ minLength: 5, maxLength: 300 })),
  bio: Type.Optional(Type.String({ maxLength: 1000 })),
});
export type RegisterAgentBody = Static<typeof RegisterAgentBodySchema>;

export const LoginBodySchema = Type.Object({
  email: Type.String({ format: 'email' }),
  password: Type.String({ minLength: 1 }),
});
export type LoginBody = Static<typeof LoginBodySchema>;

export const GoogleLoginBodySchema = Type.Object({
  idToken: Type.String({ minLength: 20 }),
});
export type GoogleLoginBody = Static<typeof GoogleLoginBodySchema>;

export const WhatsAppSendOtpBodySchema = Type.Object({
  phone: Type.String({ minLength: 10, maxLength: 20 }),
});
export type WhatsAppSendOtpBody = Static<typeof WhatsAppSendOtpBodySchema>;

export const WhatsAppVerifyOtpBodySchema = Type.Object({
  phone: Type.String({ minLength: 10, maxLength: 20 }),
  otp: Type.String({ minLength: 4, maxLength: 8 }),
  name: Type.Optional(Type.String({ minLength: 2, maxLength: 100 })),
});
export type WhatsAppVerifyOtpBody = Static<typeof WhatsAppVerifyOtpBodySchema>;

export const VerifyAgentBodySchema = Type.Object({
  status: Type.Union([
    Type.Literal('approved'),
    Type.Literal('rejected'),
    Type.Literal('suspended'),
  ]),
  rejectionReason: Type.Optional(Type.String({ maxLength: 500 })),
});
export type VerifyAgentBody = Static<typeof VerifyAgentBodySchema>;

export const ChangePasswordBodySchema = Type.Object({
  currentPassword: Type.String({ minLength: 1 }),
  newPassword: Type.String({ minLength: 6, maxLength: 100 }),
});
export type ChangePasswordBody = Static<typeof ChangePasswordBodySchema>;

export const ForgotPasswordSendOtpBodySchema = Type.Object({
  phone: Type.String({ minLength: 10, maxLength: 20 }),
});
export type ForgotPasswordSendOtpBody = Static<typeof ForgotPasswordSendOtpBodySchema>;

export const ForgotPasswordResetBodySchema = Type.Object({
  phone: Type.String({ minLength: 10, maxLength: 20 }),
  otp: Type.String({ minLength: 4, maxLength: 8 }),
  newPassword: Type.String({ minLength: 6, maxLength: 100 }),
});
export type ForgotPasswordResetBody = Static<typeof ForgotPasswordResetBodySchema>;
