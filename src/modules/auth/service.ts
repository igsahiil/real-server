import crypto from 'crypto';
import { User, IUser } from '../../models/User.js';
import { AgentProfile, IAgentProfile } from '../../models/AgentProfile.js';
import { OtpCode } from '../../models/OtpCode.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { normalizeWhatsAppPhone, sendWhatsAppOtpTemplate } from '../../utils/whatsapp.js';
import { escapeRegex } from '../../utils/regex.js';
import { config } from '../../config/env.js';
import { RegisterBody, RegisterAgentBody, LoginBody } from './schemas.js';
import type { ConsentMeta } from '../../utils/consent.js';

export class AuthService {
  static async registerUser(body: RegisterBody, consentMeta?: ConsentMeta): Promise<{ user: IUser }> {
    const existing = await User.findOne({ email: body.email.toLowerCase() });
    if (existing) {
      const error: any = new Error('An account with this email address already exists');
      error.statusCode = 409;
      error.code = 'EMAIL_EXISTS';
      throw error;
    }

    const passwordHash = await hashPassword(body.password);
    const user = await User.create({
      name: body.name,
      email: body.email.toLowerCase(),
      phone: body.phone,
      passwordHash,
      role: 'user',
      isEmailVerified: false,
      isBlocked: false,
      ...(consentMeta ? { consentMeta } : {}),
    });

    return { user };
  }

  static async registerAgent(
    body: RegisterAgentBody,
    consentMeta?: ConsentMeta
  ): Promise<{ user: IUser; profile: IAgentProfile }> {
    const existing = await User.findOne({ email: body.email.toLowerCase() });
    if (existing) {
      const error: any = new Error('An account with this email address already exists');
      error.statusCode = 409;
      error.code = 'EMAIL_EXISTS';
      throw error;
    }

    const passwordHash = await hashPassword(body.password);
    const user = await User.create({
      name: body.name,
      email: body.email.toLowerCase(),
      phone: body.phone,
      passwordHash,
      role: 'agent',
      isEmailVerified: false,
      isBlocked: false,
      ...(consentMeta ? { consentMeta } : {}),
    });

    const profile = await AgentProfile.create({
      userId: user._id,
      agencyName: body.agencyName,
      licenseNo: body.licenseNo,
      idProofUrl: body.idProofUrl,
      address: body.address,
      bio: body.bio,
      verificationStatus: 'pending',
    });

    return { user, profile };
  }

  static async login(body: LoginBody): Promise<{ user: IUser; profile?: IAgentProfile | null }> {
    const user = await User.findOne({ email: body.email.toLowerCase() });
    if (!user) {
      // Dummy check to protect against user-enumeration timing attacks
      await hashPassword('dummy_constant_time_comparison');
      const error: any = new Error('Invalid email or password');
      error.statusCode = 401;
      error.code = 'INVALID_CREDENTIALS';
      throw error;
    }

    if (user.isBlocked) {
      const error: any = new Error('Your account has been deactivated. Please contact support.');
      error.statusCode = 403;
      error.code = 'ACCOUNT_BLOCKED';
      throw error;
    }

    if (!user.passwordHash) {
      const error: any = new Error('This account uses WhatsApp OTP sign in.');
      error.statusCode = 401;
      error.code = 'INVALID_CREDENTIALS';
      throw error;
    }

    const isValid = await verifyPassword(user.passwordHash, body.password);
    if (!isValid) {
      const error: any = new Error('Invalid email or password');
      error.statusCode = 401;
      error.code = 'INVALID_CREDENTIALS';
      throw error;
    }

    let profile: IAgentProfile | null = null;
    if (user.role === 'agent') {
      profile = await AgentProfile.findOne({ userId: user._id });
    }

    return { user, profile };
  }

  static async findUserByPhone(normalizedPhone: string): Promise<IUser | null> {
    const last10 = normalizedPhone.slice(-10);
    return User.findOne({
      $or: [
        { phone: normalizedPhone },
        { phone: `+${normalizedPhone}` },
        { phone: last10 },
        { phone: new RegExp(`${escapeRegex(last10)}$`) },
      ],
    });
  }

  static async sendWhatsAppOtp(rawPhone: string): Promise<{
    exists: boolean;
    phone: string;
    devOtp?: string;
  }> {
    const phone = normalizeWhatsAppPhone(rawPhone);
    if (phone.length < 10 || phone.length > 15) {
      const err: any = new Error('Please enter a valid 10-digit mobile number.');
      err.statusCode = 400;
      err.code = 'INVALID_PHONE';
      throw err;
    }

    const existingUser = await this.findUserByPhone(phone);
    if (existingUser?.isBlocked) {
      const err: any = new Error('Your account has been deactivated. Please contact support.');
      err.statusCode = 403;
      err.code = 'ACCOUNT_BLOCKED';
      throw err;
    }
    if (existingUser?.role === 'admin') {
      const err: any = new Error('Admin accounts must sign in using email and password.');
      err.statusCode = 403;
      err.code = 'ADMIN_OTP_DISABLED';
      throw err;
    }

    // 60-second resend cooldown
    const recent = await OtpCode.findOne({ phone }).sort({ createdAt: -1 });
    if (recent && Date.now() - recent.createdAt.getTime() < 60_000) {
      const waitSec = Math.ceil((60_000 - (Date.now() - recent.createdAt.getTime())) / 1000);
      const err: any = new Error(`Please wait ${waitSec}s before requesting a new OTP.`);
      err.statusCode = 429;
      err.code = 'OTP_COOLDOWN';
      throw err;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(`${phone}:${otp}`).digest('hex');

    await OtpCode.deleteMany({ phone });
    await OtpCode.create({
      phone,
      otpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    const { sentViaApi } = await sendWhatsAppOtpTemplate(phone, otp);

    return {
      exists: Boolean(existingUser),
      phone,
      ...(sentViaApi ? {} : { devOtp: otp }),
    };
  }

  static async verifyWhatsAppOtp(params: {
    phone: string;
    otp: string;
    name?: string;
  }): Promise<{ user: IUser; profile?: IAgentProfile | null }> {
    const phone = normalizeWhatsAppPhone(params.phone);
    const otpRecord = await OtpCode.findOne({ phone }).sort({ createdAt: -1 });

    if (!otpRecord || otpRecord.expiresAt.getTime() < Date.now()) {
      const err: any = new Error('OTP expired or not found. Please request a new OTP.');
      err.statusCode = 400;
      err.code = 'OTP_EXPIRED';
      throw err;
    }

    if (otpRecord.attempts >= 5) {
      await OtpCode.deleteMany({ phone });
      const err: any = new Error('Too many incorrect attempts. Please request a new OTP.');
      err.statusCode = 429;
      err.code = 'OTP_MAX_ATTEMPTS';
      throw err;
    }

    const candidateHash = crypto
      .createHash('sha256')
      .update(`${phone}:${params.otp.trim()}`)
      .digest('hex');

    if (candidateHash !== otpRecord.otpHash) {
      otpRecord.attempts += 1;
      await otpRecord.save();
      const err: any = new Error('Invalid OTP code. Please try again.');
      err.statusCode = 400;
      err.code = 'INVALID_OTP';
      throw err;
    }

    // Valid OTP — consume it
    await OtpCode.deleteMany({ phone });

    let user = await this.findUserByPhone(phone);
    if (!user) {
      const cleanName = params.name?.trim();
      if (!cleanName || cleanName.length < 2) {
        const err: any = new Error('Please enter your full name to create your account.');
        err.statusCode = 400;
        err.code = 'NAME_REQUIRED';
        throw err;
      }
      user = await User.create({
        name: cleanName,
        phone,
        role: 'user',
        isEmailVerified: false,
        isBlocked: false,
      });
    } else if (user.isBlocked) {
      const err: any = new Error('Your account has been deactivated. Please contact support.');
      err.statusCode = 403;
      err.code = 'ACCOUNT_BLOCKED';
      throw err;
    }

    let profile: IAgentProfile | null = null;
    if (user.role === 'agent') {
      profile = await AgentProfile.findOne({ userId: user._id });
    }

    return { user, profile };
  }

  static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const user = await User.findById(userId);
    if (!user) {
      const err: any = new Error('User not found.');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    if (user.passwordHash) {
      const isValid = await verifyPassword(user.passwordHash, currentPassword);
      if (!isValid) {
        const err: any = new Error('Current password is incorrect.');
        err.statusCode = 400;
        err.code = 'INVALID_CURRENT_PASSWORD';
        throw err;
      }
    }

    user.passwordHash = await hashPassword(newPassword);
    await user.save();
  }

  static async sendPasswordResetOtp(rawPhone: string): Promise<{
    phone: string;
    devOtp?: string;
  }> {
    const phone = normalizeWhatsAppPhone(rawPhone);
    if (phone.length < 10 || phone.length > 15) {
      const err: any = new Error('Please enter a valid 10-digit mobile number.');
      err.statusCode = 400;
      err.code = 'INVALID_PHONE';
      throw err;
    }

    const existingUser = await this.findUserByPhone(phone);
    if (!existingUser) {
      const err: any = new Error('No account found with this mobile number.');
      err.statusCode = 404;
      err.code = 'ACCOUNT_NOT_FOUND';
      throw err;
    }
    if (existingUser.isBlocked) {
      const err: any = new Error('Your account has been deactivated. Please contact support.');
      err.statusCode = 403;
      err.code = 'ACCOUNT_BLOCKED';
      throw err;
    }
    if (existingUser.role === 'admin') {
      const err: any = new Error(
        'Admin accounts cannot reset password via OTP. Please sign in and change it from Admin Security Settings.'
      );
      err.statusCode = 403;
      err.code = 'ADMIN_OTP_DISABLED';
      throw err;
    }

    const recent = await OtpCode.findOne({ phone }).sort({ createdAt: -1 });
    if (recent && Date.now() - recent.createdAt.getTime() < 60_000) {
      const waitSec = Math.ceil((60_000 - (Date.now() - recent.createdAt.getTime())) / 1000);
      const err: any = new Error(`Please wait ${waitSec}s before requesting a new OTP.`);
      err.statusCode = 429;
      err.code = 'OTP_COOLDOWN';
      throw err;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(`${phone}:${otp}`).digest('hex');

    await OtpCode.deleteMany({ phone });
    await OtpCode.create({
      phone,
      otpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    const { sentViaApi } = await sendWhatsAppOtpTemplate(phone, otp);

    return {
      phone,
      ...(sentViaApi ? {} : { devOtp: otp }),
    };
  }

  static async resetPasswordWithOtp(params: {
    phone: string;
    otp: string;
    newPassword: string;
  }): Promise<void> {
    const phone = normalizeWhatsAppPhone(params.phone);
    const otpRecord = await OtpCode.findOne({ phone }).sort({ createdAt: -1 });

    if (!otpRecord || otpRecord.expiresAt.getTime() < Date.now()) {
      const err: any = new Error('OTP expired or not found. Please request a new OTP.');
      err.statusCode = 400;
      err.code = 'OTP_EXPIRED';
      throw err;
    }

    if (otpRecord.attempts >= 5) {
      await OtpCode.deleteMany({ phone });
      const err: any = new Error('Too many incorrect attempts. Please request a new OTP.');
      err.statusCode = 429;
      err.code = 'OTP_MAX_ATTEMPTS';
      throw err;
    }

    const candidateHash = crypto
      .createHash('sha256')
      .update(`${phone}:${params.otp.trim()}`)
      .digest('hex');

    if (candidateHash !== otpRecord.otpHash) {
      otpRecord.attempts += 1;
      await otpRecord.save();
      const err: any = new Error('Invalid OTP code. Please try again.');
      err.statusCode = 400;
      err.code = 'INVALID_OTP';
      throw err;
    }

    const user = await this.findUserByPhone(phone);
    if (!user) {
      const err: any = new Error('No account found with this mobile number.');
      err.statusCode = 404;
      err.code = 'ACCOUNT_NOT_FOUND';
      throw err;
    }
    if (user.role === 'admin') {
      const err: any = new Error('Admin password cannot be reset via OTP.');
      err.statusCode = 403;
      err.code = 'ADMIN_OTP_DISABLED';
      throw err;
    }

    await OtpCode.deleteMany({ phone });
    user.passwordHash = await hashPassword(params.newPassword);
    await user.save();
  }

  static async loginWithGoogle(
    idToken: string,
    consentMeta?: ConsentMeta
  ): Promise<{ user: IUser; profile?: IAgentProfile | null }> {
    if (!config.googleClientIds.length) {
      const err: any = new Error('Google Sign-In is not configured on the server.');
      err.statusCode = 500;
      err.code = 'GOOGLE_AUTH_NOT_CONFIGURED';
      throw err;
    }

    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!res.ok) {
      const err: any = new Error('Invalid or expired Google sign-in token.');
      err.statusCode = 401;
      err.code = 'INVALID_GOOGLE_TOKEN';
      throw err;
    }

    const payload = (await res.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      exp?: string;
    };

    if (!payload.aud || !config.googleClientIds.includes(payload.aud)) {
      const err: any = new Error('Google token audience does not match this application.');
      err.statusCode = 401;
      err.code = 'INVALID_GOOGLE_AUDIENCE';
      throw err;
    }

    const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!payload.sub || !payload.email || !emailVerified) {
      const err: any = new Error('Google account email could not be verified.');
      err.statusCode = 401;
      err.code = 'GOOGLE_EMAIL_UNVERIFIED';
      throw err;
    }

    const email = payload.email.toLowerCase();
    let user = await User.findOne({
      $or: [{ googleId: payload.sub }, { email }],
    });

    if (user) {
      if (user.isBlocked) {
        const err: any = new Error('Your account has been deactivated. Please contact support.');
        err.statusCode = 403;
        err.code = 'ACCOUNT_BLOCKED';
        throw err;
      }
      if (user.role === 'admin') {
        const err: any = new Error('Admin accounts must sign in using email and password.');
        err.statusCode = 403;
        err.code = 'ADMIN_SOCIAL_DISABLED';
        throw err;
      }
      let dirty = false;
      if (!user.googleId) {
        user.googleId = payload.sub;
        dirty = true;
      }
      if (!user.isEmailVerified) {
        user.isEmailVerified = true;
        dirty = true;
      }
      if (!user.avatar && payload.picture) {
        user.avatar = payload.picture;
        dirty = true;
      }
      if (dirty) await user.save();
    } else {
      user = await User.create({
        name: (payload.name || email.split('@')[0] || 'User').trim(),
        email,
        role: 'user',
        authProvider: 'google',
        googleId: payload.sub,
        isEmailVerified: true,
        isBlocked: false,
        avatar: payload.picture,
        ...(consentMeta ? { consentMeta } : {}),
      });
    }

    let profile: IAgentProfile | null = null;
    if (user.role === 'agent') {
      profile = await AgentProfile.findOne({ userId: user._id });
    }

    return { user, profile };
  }

  static async getMe(userId: string): Promise<{ user: IUser; profile?: IAgentProfile | null }> {
    const user = await User.findById(userId);
    if (!user) {
      const error: any = new Error('User not found');
      error.statusCode = 404;
      error.code = 'USER_NOT_FOUND';
      throw error;
    }

    let profile: IAgentProfile | null = null;
    if (user.role === 'agent') {
      profile = await AgentProfile.findOne({ userId: user._id });
    }

    return { user, profile };
  }
}
