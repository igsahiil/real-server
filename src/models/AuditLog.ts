import mongoose, { Schema, Document, Types } from 'mongoose';

export type AuditAction =
  | 'PROPERTY_APPROVED'
  | 'PROPERTY_REJECTED'
  | 'PROPERTY_FEATURED'
  | 'AGENT_VERIFIED'
  | 'USER_BLOCKED'
  | 'USER_UNBLOCKED'
  | 'SHARE_TOKEN_GENERATED'
  | 'SHARE_TOKEN_REVOKED';

export interface IAuditLog extends Document {
  actorId: Types.ObjectId;
  actorRole: string;
  action: AuditAction;
  targetType: 'Property' | 'AgentProfile' | 'User';
  targetId: Types.ObjectId;
  metadata?: Record<string, unknown>;
  ip?: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorRole: { type: String, required: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, enum: ['Property', 'AgentProfile', 'User'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true, index: true },
    metadata: { type: Schema.Types.Mixed },
    ip: { type: String },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

AuditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
AuditLogSchema.index({ createdAt: -1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
