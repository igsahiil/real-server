import mongoose, { Schema, Document } from 'mongoose';

export interface ILocationDirectory extends Document {
  state: string;
  district: string;
  taluka: string;
  village: string;
  type?: string;
  districtCode?: number;
  talukaCode?: number;
  villageCode?: number;
}

const LocationDirectorySchema = new Schema<ILocationDirectory>(
  {
    state: { type: String, required: true, trim: true, index: true },
    district: { type: String, required: true, trim: true, index: true },
    taluka: { type: String, required: true, trim: true, index: true },
    village: { type: String, required: true, trim: true },
    type: { type: String, trim: true },
    districtCode: { type: Number },
    talukaCode: { type: Number },
    villageCode: { type: Number },
  },
  { timestamps: false }
);

LocationDirectorySchema.index({ state: 1, district: 1, taluka: 1, village: 1 });

export const LocationDirectory =
  mongoose.models.LocationDirectory ||
  mongoose.model<ILocationDirectory>('LocationDirectory', LocationDirectorySchema);
