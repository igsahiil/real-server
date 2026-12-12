import mongoose, { Schema, Document } from 'mongoose';

export interface IOtpCode extends Document {
  phone: string; // E.164 digits without +, e.g. 919876543210
  otpHash: string;
  attempts: number;
  expiresAt: Date;
  createdAt: Date;
}

const OtpCodeSchema = new Schema<IOtpCode>(
  {
    phone: { type: String, required: true, index: true },
    otpHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

export const OtpCode =
  mongoose.models.OtpCode || mongoose.model<IOtpCode>('OtpCode', OtpCodeSchema);
