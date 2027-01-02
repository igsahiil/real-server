import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),
  host: process.env.HOST || '0.0.0.0',
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/realestate_portal',
  jwtSecret: process.env.JWT_SECRET || 'dev_jwt_secret_change_in_production_12345',
  cookieSecret: process.env.COOKIE_SECRET || 'dev_cookie_secret_change_in_production_12345',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
  googleClientIds: (process.env.GOOGLE_CLIENT_IDS || process.env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  dataGovApiKey: process.env.DATA_GOV_API_KEY || '',
  dataGovPincodeResourceId:
    process.env.DATA_GOV_PINCODE_RESOURCE_ID || '5c2f62fe-5afa-4119-a499-fec9d604d5bd',
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    otpTemplateName: process.env.WHATSAPP_OTP_TEMPLATE_NAME || '',
    otpTemplateLang: process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'en_US',
    otpHasButton: (process.env.WHATSAPP_OTP_HAS_BUTTON || 'true').toLowerCase() === 'true',
  },
  isDev: (process.env.NODE_ENV || 'development') === 'development',
  isTest: (process.env.NODE_ENV || 'development') === 'test',
  isProd: process.env.NODE_ENV === 'production',
};
