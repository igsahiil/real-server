import mongoose, { Schema, Document } from 'mongoose';

export type UserRole = 'admin' | 'agent' | 'user';

export interface IUser extends Document {
  name: string;
  email?: string;
  phone?: string;
  passwordHash?: string;
  role: UserRole;
  isEmailVerified: boolean;
  isBlocked: boolean;
  avatar?: string;
  consentMeta?: {
    acceptedAt?: Date;
    ip?: string;
    userAgent?: string;
    policyVersion?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true, index: true },
    passwordHash: { type: String },
    role: { type: String, enum: ['admin', 'agent', 'user'], default: 'user', index: true },
    isEmailVerified: { type: Boolean, default: false },
    isBlocked: { type: Boolean, default: false },
    avatar: { type: String },
    consentMeta: {
      acceptedAt: { type: Date },
      ip: { type: String },
      userAgent: { type: String },
      policyVersion: { type: String },
    },
  },
  {
    timestamps: true,
  }
);

export const User = mongoose.model<IUser>('User', UserSchema);
