import { Type, Static } from '@sinclair/typebox';

export const PropertyLocationSchema = Type.Object({
  country: Type.Optional(Type.String()),
  state: Type.Optional(Type.String()),
  district: Type.Optional(Type.String()),
  taluka: Type.Optional(Type.String()),
  village: Type.Optional(Type.String()),
  city: Type.String({ minLength: 2 }),
  locality: Type.String({ minLength: 2 }),
  society: Type.Optional(Type.String()),
  pincode: Type.String({ minLength: 4 }),
  address: Type.Optional(Type.String()),
  coordinates: Type.Tuple([Type.Number(), Type.Number()]), // [lng, lat]
  boundary: Type.Optional(
    Type.Object({
      type: Type.Literal('Polygon'),
      coordinates: Type.Array(Type.Array(Type.Tuple([Type.Number(), Type.Number()]))),
    })
  ),
});

export const PropertyImageSchema = Type.Object({
  url: Type.String({ minLength: 5 }),
  publicId: Type.Optional(Type.String()),
  isCover: Type.Boolean({ default: false }),
});

export const PropertyDocumentSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  url: Type.String({ minLength: 5 }),
});

export const CreatePropertyBodySchema = Type.Object({
  title: Type.String({ minLength: 5, maxLength: 200 }),
  description: Type.Optional(Type.String({ maxLength: 5000 })),
  listingType: Type.Union([Type.Literal('sale'), Type.Literal('rent'), Type.Literal('lease')]),
  category: Type.Union([Type.Literal('residential'), Type.Literal('commercial'), Type.Literal('plot_land')]),
  propertyType: Type.String({ minLength: 2 }),
  price: Type.Number({ minimum: 1 }),
  priceNegotiable: Type.Optional(Type.Boolean({ default: false })),
  maintenance: Type.Optional(Type.Number()),
  securityDeposit: Type.Optional(Type.Number()),
  location: PropertyLocationSchema,
  details: Type.Optional(Type.Record(Type.String(), Type.Any())),
  amenities: Type.Optional(Type.Array(Type.String())),
  images: Type.Array(PropertyImageSchema, { minItems: 1 }),
  videoUrl: Type.Optional(Type.String()),
  floorPlanUrl: Type.Optional(Type.String()),
  documents: Type.Optional(Type.Array(PropertyDocumentSchema)),
  visibility: Type.Optional(Type.Union([Type.Literal('public'), Type.Literal('private')])),
  hideContact: Type.Optional(Type.Boolean({ default: false })),
  guestContact: Type.Optional(
    Type.Object({
      name: Type.String({ minLength: 2, maxLength: 100 }),
      phone: Type.String({ minLength: 6, maxLength: 20 }),
      email: Type.Optional(Type.String({ maxLength: 150 })),
    })
  ),
});
export type CreatePropertyBody = Static<typeof CreatePropertyBodySchema>;

export const UpdatePropertyBodySchema = Type.Partial(CreatePropertyBodySchema);
export type UpdatePropertyBody = Static<typeof UpdatePropertyBodySchema>;

export const VerifyPropertyBodySchema = Type.Object({
  status: Type.Union([Type.Literal('approved'), Type.Literal('rejected')]),
  rejectionReason: Type.Optional(Type.String({ maxLength: 500 })),
});
export type VerifyPropertyBody = Static<typeof VerifyPropertyBodySchema>;

export const GenerateShareTokenBodySchema = Type.Object({
  expiresInDays: Type.Optional(Type.Number({ minimum: 1, maximum: 365 })),
});
export type GenerateShareTokenBody = Static<typeof GenerateShareTokenBodySchema>;

export const UpdateVisibilityBodySchema = Type.Object({
  visibility: Type.Union([Type.Literal('public'), Type.Literal('private')]),
});
export type UpdateVisibilityBody = Static<typeof UpdateVisibilityBodySchema>;
