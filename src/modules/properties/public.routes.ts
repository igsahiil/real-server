import { FastifyPluginAsync } from 'fastify';
import { Property } from '../../models/Property.js';
import { extractConsentMeta } from '../../utils/consent.js';

function stripContactIfHidden<T extends Record<string, any>>(prop: T): T {
  if (!prop || !prop.hideContact) return prop;
  const copy: Record<string, any> = { ...prop };
  delete copy.agentId;
  delete copy.guestContact;
  return copy as T;
}
import { AgentProfile } from '../../models/AgentProfile.js';
import { escapeRegex } from '../../utils/regex.js';
import { generatePropertySlug } from '../../utils/slug.js';
import { CreatePropertyBodySchema, CreatePropertyBody } from './schemas.js';

interface PublicPropertyQuery {
  page?: string;
  limit?: string;
  listingType?: string;
  category?: string;
  propertyType?: string;
  city?: string;
  locality?: string;
  minPrice?: string;
  maxPrice?: string;
  bedrooms?: string;
  amenities?: string;
  isFeatured?: string;
  q?: string;
  lat?: string;
  lng?: string;
  radiusKm?: string;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'views';
  view?: 'map' | 'full';
}

export const publicPropertyRoutes: FastifyPluginAsync = async (fastify) => {
  // GET /api/v1/properties (public faceted search)
  fastify.get<{ Querystring: PublicPropertyQuery }>(
    '/api/v1/properties',
    async (request, reply) => {
      const q = request.query;
      const page = Math.max(1, parseInt(q.page || '1', 10));
      const limit = Math.min(50, Math.max(1, parseInt(q.limit || '12', 10)));
      const skip = (page - 1) * limit;

      // Invariant: Public discovery MUST only return approved properties and public visibility
      const filter: Record<string, any> = {
        status: 'approved',
        visibility: { $ne: 'private' },
      };

      if (q.listingType) filter.listingType = q.listingType;
      if (q.category) filter.category = q.category;
      if (q.propertyType) filter.propertyType = q.propertyType;
      if (q.city) filter['location.city'] = new RegExp(`^${escapeRegex(q.city.trim())}$`, 'i');
      if (q.locality) {
        const localities = q.locality.split(',').map((l) => l.trim()).filter(Boolean);
        filter['location.locality'] = {
          $in: localities.map((l) => new RegExp(escapeRegex(l), 'i')),
        };
      }

      if (q.minPrice || q.maxPrice) {
        filter.price = {};
        if (q.minPrice) filter.price.$gte = Number(q.minPrice);
        if (q.maxPrice) filter.price.$lte = Number(q.maxPrice);
      }

      if (q.bedrooms) {
        const bCount = Number(q.bedrooms);
        filter.$or = [
          { 'details.bedrooms': bCount },
          { 'features.bedrooms': bCount },
        ];
      }

      if (q.amenities) {
        const amenitiesList = q.amenities.split(',').map((a) => a.trim());
        filter.amenities = { $all: amenitiesList };
      }

      if (q.isFeatured !== undefined) {
        filter.isFeatured = q.isFeatured === 'true';
      }

      // Keyword text search
      if (q.q && q.q.trim()) {
        filter.$text = { $search: q.q.trim() };
      }

      // Geospatial radius search (if coordinates provided)
      // Note: MongoDB countDocuments() does NOT support $nearSphere, so we use $geoWithin/$centerSphere for countFilter
      const countFilter: Record<string, any> = { ...filter };
      if (q.lat && q.lng) {
        const lat = parseFloat(q.lat);
        const lng = parseFloat(q.lng);
        const radiusKm = Math.max(0.1, parseFloat(q.radiusKm || '10'));
        const radiusMeters = radiusKm * 1000;

        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          filter['location.geo'] = {
            $nearSphere: {
              $geometry: {
                type: 'Point',
                coordinates: [lng, lat],
              },
              $maxDistance: radiusMeters,
            },
          };

          countFilter['location.geo'] = {
            $geoWithin: {
              $centerSphere: [[lng, lat], radiusKm / 6378.1],
            },
          };
        }
      }

      // Sorting
      let sortOptions: Record<string, 1 | -1> = { createdAt: -1 };
      if (q.sort === 'price_asc') sortOptions = { price: 1 };
      else if (q.sort === 'price_desc') sortOptions = { price: -1 };
      else if (q.sort === 'views') sortOptions = { views: -1 };

      // Lightweight projection when rendering map markers
      const isMapView = q.view === 'map';
      const findQuery = Property.find(filter)
        .sort(filter['location.geo'] ? undefined : sortOptions) // $nearSphere does not support sort
        .skip(skip)
        .limit(limit);

      if (isMapView) {
        findQuery.select(
          'title slug price listingType category propertyType location.city location.locality location.geo images features details.bedrooms details.bathrooms details.carpetArea'
        );
      } else {
        findQuery.populate('agentId', 'name email phone avatar');
      }

      // Execute query and total count in parallel
      const [properties, total] = await Promise.all([
        findQuery.lean(),
        Property.countDocuments(countFilter),
      ]);

      return reply.send({
        data: properties.map((p) => stripContactIfHidden(p as Record<string, any>)),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      });
    }
  );

  // GET /api/v1/properties/stats (live public counts & verified partners)
  fastify.get('/api/v1/properties/stats', async (_request, reply) => {
    const publicMatch = {
      status: 'approved',
      visibility: { $ne: 'private' },
    };

    const [
      totalProperties,
      verifiedPartnersCount,
      distinctCities,
      distinctLocalities,
      categoryAgg,
      villaCount,
      flatCount,
      cityAgg,
      partnersRaw,
    ] = await Promise.all([
      Property.countDocuments(publicMatch),
      AgentProfile.countDocuments({ verificationStatus: 'approved' }),
      Property.distinct('location.city', publicMatch),
      Property.distinct('location.locality', publicMatch),
      Property.aggregate([
        { $match: publicMatch },
        { $group: { _id: '$category', count: { $sum: 1 } } },
      ]),
      Property.countDocuments({
        ...publicMatch,
        category: 'residential',
        propertyType: { $regex: /villa|bungalow/i },
      }),
      Property.countDocuments({
        ...publicMatch,
        category: 'residential',
        propertyType: { $regex: /apartment|flat|penthouse|duplex|studio/i },
      }),
      Property.aggregate([
        { $match: publicMatch },
        {
          $group: {
            _id: { $toLower: { $trim: { input: '$location.city' } } },
            name: { $first: '$location.city' },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]),
      AgentProfile.find({ verificationStatus: 'approved' })
        .populate('userId', 'name')
        .select('agencyName licenseNo userId')
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
    ]);

    const categoryMap: Record<string, number> = {};
    for (const row of categoryAgg) {
      if (row._id) categoryMap[String(row._id)] = row.count;
    }

    const cityCounts: Record<string, number> = {};
    for (const row of cityAgg) {
      if (row._id) cityCounts[String(row._id)] = row.count;
    }

    const partners = partnersRaw.map((p: any) => ({
      id: String(p._id),
      agencyName: p.agencyName || p.userId?.name || 'Verified Partner',
      agentName: p.userId?.name || '',
      licenseNo: p.licenseNo || '',
    }));

    return reply.send({
      data: {
        totalProperties,
        verifiedPartners: verifiedPartnersCount,
        citiesCovered: distinctCities.filter(Boolean).length,
        localitiesCovered: distinctLocalities.filter(Boolean).length,
        categories: {
          residential: categoryMap.residential || 0,
          flats: flatCount,
          villas: villaCount,
          commercial: categoryMap.commercial || 0,
          plot_land: categoryMap.plot_land || 0,
        },
        cityCounts,
        topCities: cityAgg.slice(0, 4).map((c: any) => ({
          name: c.name,
          count: c.count,
        })),
        partners,
      },
    });
  });

  // GET /api/v1/properties/featured
  fastify.get('/api/v1/properties/featured', async (request, reply) => {
    const featured = await Property.find({
      status: 'approved',
      visibility: { $ne: 'private' },
      isFeatured: true,
    })
      .populate('agentId', 'name email phone avatar')
      .limit(6)
      .sort({ createdAt: -1 })
      .lean();

    return reply.send({ data: featured.map((p) => stripContactIfHidden(p as Record<string, any>)) });
  });

  // GET /api/v1/properties/private/:token (Direct token access for off-market / private listings)
  fastify.get<{ Params: { token: string } }>(
    '/api/v1/properties/private/:token',
    async (request, reply) => {
      const { token } = request.params;
      const property = await Property.findOneAndUpdate(
        { shareToken: token, isShareTokenActive: true },
        { $inc: { views: 1 } },
        { new: true }
      )
        .populate('agentId', 'name email phone avatar')
        .lean();

      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Private listing not found or the share link is invalid/revoked',
            requestId: request.id,
          },
        });
      }

      // Check token expiration if set
      if (property.shareTokenExpiresAt && new Date(property.shareTokenExpiresAt) < new Date()) {
        return reply.status(410).send({
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'This private property share link has expired. Please contact the listing agent for an updated link.',
            requestId: request.id,
          },
        });
      }

      const agentUserId =
        typeof property.agentId === 'object' && property.agentId !== null
          ? (property.agentId as any)._id
          : property.agentId;

      // Parallelize agent profile and related listings fetch
      const [agentProfile, related] = await Promise.all([
        AgentProfile.findOne({ userId: agentUserId })
          .select('agencyName licenseNo bio verificationStatus')
          .lean(),
        Property.find({
          _id: { $ne: property._id },
          status: 'approved',
          visibility: { $ne: 'private' },
          category: property.category,
          'location.city': property.location.city,
        })
          .limit(3)
          .select('title slug price listingType category propertyType location images details')
          .lean(),
      ]);

      return reply.send({
        data: {
          property: stripContactIfHidden(property as Record<string, any>),
          agentProfile: !property.hideContact && agentProfile
            ? {
                agencyName: agentProfile.agencyName,
                licenseNo: agentProfile.licenseNo,
                bio: agentProfile.bio,
                verificationStatus: agentProfile.verificationStatus,
              }
            : undefined,
          related: related.map((r) => stripContactIfHidden(r as Record<string, any>)),
          isPrivateView: true,
        },
      });
    }
  );

  // GET /api/v1/properties/:slug
  fastify.get<{ Params: { slug: string }; Querystring: { shareToken?: string } }>(
    '/api/v1/properties/:slug',
    async (request, reply) => {
      const { slug } = request.params;
      const { shareToken } = request.query;

      // 1. First check if it's an approved public listing
      let property = await Property.findOneAndUpdate(
        { slug, status: 'approved', visibility: { $ne: 'private' } },
        { $inc: { views: 1 } },
        { new: true }
      )
        .populate('agentId', 'name email phone avatar')
        .lean();

      // 2. If not found as public, check if accessible via valid shareToken
      if (!property && shareToken) {
        const privateProp = await Property.findOne({
          slug,
          shareToken,
          isShareTokenActive: true,
        })
          .populate('agentId', 'name email phone avatar')
          .lean();

        if (privateProp) {
          // Verify expiration
          if (privateProp.shareTokenExpiresAt && new Date(privateProp.shareTokenExpiresAt) < new Date()) {
            return reply.status(410).send({
              error: {
                code: 'TOKEN_EXPIRED',
                message: 'This private property share link has expired.',
                requestId: request.id,
              },
            });
          }
          await Property.findByIdAndUpdate(privateProp._id, { $inc: { views: 1 } });
          property = privateProp;
        }
      }

      if (!property) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Property listing not found or is no longer publicly available',
            requestId: request.id,
          },
        });
      }

      const agentUserId =
        typeof property.agentId === 'object' && property.agentId !== null
          ? (property.agentId as any)._id
          : property.agentId;

      // Parallelize agent profile and related listings fetch
      const [agentProfile, related] = await Promise.all([
        agentUserId
          ? AgentProfile.findOne({ userId: agentUserId })
              .select('agencyName licenseNo bio verificationStatus')
              .lean()
          : Promise.resolve(null),
        Property.find({
          _id: { $ne: property._id },
          status: 'approved',
          visibility: { $ne: 'private' },
          category: property.category,
          'location.city': property.location.city,
        })
          .limit(3)
          .select('title slug price listingType category propertyType location images details')
          .lean(),
      ]);

      return reply.send({
        data: {
          property: stripContactIfHidden(property as Record<string, any>),
          agentProfile: !property.hideContact && agentProfile
            ? {
                agencyName: agentProfile.agencyName,
                licenseNo: agentProfile.licenseNo,
                bio: agentProfile.bio,
                verificationStatus: agentProfile.verificationStatus,
              }
            : undefined,
          related: related.map((r) => stripContactIfHidden(r as Record<string, any>)),
          isPrivateView: property.visibility === 'private',
        },
      });
    }
  );

  // POST /api/v1/properties (open property submission for guests, normal users, agents, and admins)
  fastify.post<{ Body: CreatePropertyBody }>(
    '/api/v1/properties',
    { schema: { body: CreatePropertyBodySchema } },
    async (request, reply) => {
      const body = request.body;

      // Check optional JWT authentication
      let authUser: { id: string; role: 'user' | 'agent' | 'admin' } | null = null;
      const token =
        request.cookies.token ||
        request.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (token) {
        try {
          const decoded: any = fastify.jwt.verify(token);
          if (decoded?.id) {
            authUser = { id: decoded.id, role: decoded.role || 'user' };
          }
        } catch {
          // Treat invalid/expired token as guest submission
        }
      }

      if (!authUser) {
        if (!body.guestContact?.name?.trim() || !body.guestContact?.phone?.trim()) {
          return reply.status(400).send({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Your name and phone number are required to post a property as a guest',
              requestId: request.id,
            },
          });
        }
      }

      const postedByType = authUser ? authUser.role : 'guest';
      const initialStatus = authUser?.role === 'admin' ? 'approved' : 'pending';
      const slug = generatePropertySlug(body.title, body.location.city, body.location.locality);

      const property = await Property.create({
        agentId: authUser ? authUser.id : undefined,
        postedByType,
        guestContact: !authUser && body.guestContact
          ? {
              name: body.guestContact.name.trim(),
              phone: body.guestContact.phone.trim(),
              email: body.guestContact.email?.trim() || undefined,
            }
          : undefined,
        title: body.title,
        slug,
        description: body.description || '',
        listingType: body.listingType,
        category: body.category,
        propertyType: body.propertyType,
        price: body.price,
        priceNegotiable: body.priceNegotiable ?? false,
        maintenance: body.maintenance,
        securityDeposit: body.securityDeposit,
        location: {
          country: body.location.country || 'India',
          state: body.location.state || 'Gujarat',
          district: body.location.district,
          taluka: body.location.taluka,
          village: body.location.village,
          city: body.location.city,
          locality: body.location.locality,
          society: body.location.society,
          pincode: body.location.pincode,
          address: body.location.address || '',
          geo: {
            type: 'Point',
            coordinates: body.location.coordinates,
          },
          boundary: body.location.boundary,
        },
        details: body.details || {},
        amenities: body.amenities || [],
        images: body.images,
        videoUrl: body.videoUrl,
        floorPlanUrl: body.floorPlanUrl,
        documents: body.documents || [],
        consentMeta: extractConsentMeta(request),
        visibility: body.visibility || 'public',
        hideContact: Boolean(body.hideContact),
        status: initialStatus,
        approvedAt: initialStatus === 'approved' ? new Date() : undefined,
        approvedBy: initialStatus === 'approved' ? authUser?.id : undefined,
      });

      return reply.status(201).send({ data: property });
    }
  );
};
