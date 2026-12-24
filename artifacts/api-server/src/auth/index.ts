import session from "express-session";
import type { Express, RequestHandler } from "express";
import connectPg from "connect-pg-simple";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { db } from "../db";
import { users, type User, type SafeUser, type UserRole } from "@workspace/db";
import { and, eq, gt } from "drizzle-orm";
import { captureClientIdentity, enforceClientPolicy, type ClientType } from "../services/client-policy";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    clientType?: ClientType;
    touchDevice?: boolean;
    mobileGoogleOAuthState?: string;
    mobileGoogleCodeChallenge?: string;
    passwordRecoveryVerifiedAt?: number;
  }
}

export function getSession(): RequestHandler {
  // Cookie maxAge in milliseconds (express-session expects ms)
  const sessionMaxAgeMs = 90 * 24 * 60 * 60 * 1000; // 90 days
  // DB TTL in seconds (connect-pg-simple expects seconds, not ms)
  const sessionTtlSeconds = 90 * 24 * 60 * 60; // 90 days

  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: true,
    ttl: sessionTtlSeconds,
    tableName: "sessions",
  });

  const isProduction = process.env.NODE_ENV === "production";
  const configuredSecret = process.env.SESSION_SECRET?.trim() || "";
  if (isProduction && configuredSecret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters in production.");
  }
  const sessionSecret = configuredSecret || randomBytes(32).toString("hex");

  return session({
    secret: sessionSecret,
    store: sessionStore,
    // resave: true — forces a full save to the store on every rolling request
    // instead of a lightweight touch(). This guarantees the DB row's TTL is
    // always refreshed so the session never expires server-side while the
    // browser still holds a valid cookie (the root cause of iOS logout on
    // browser close).
    resave: true,
    saveUninitialized: false,
    rolling: true,
    proxy: true,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      maxAge: sessionMaxAgeMs,
      sameSite: "lax",
    },
  });
}

export async function setupAuth(app: Express): Promise<void> {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(captureClientIdentity);
}

function excludePassword(user: User): SafeUser {
  const { password, verificationCode, verificationCodeExpiresAt, appleRefreshToken: _appleRefreshToken, ...safeUser } = user as User & { appleRefreshToken?: unknown };
  return safeUser as SafeUser;
}

export async function getUserById(id: string): Promise<SafeUser | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user ? excludePassword(user) : null;
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
  return user || null;
}

export async function createUser(data: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role?: UserRole;
  phone?: string;
  verificationCode?: string;
  verificationCodeExpiresAt?: Date;
  hospitalName?: string;
  hospitalAddress?: string;
  hospitalCity?: string;
  hospitalRegistrationNo?: string;
  hospitalRegisteredOrg?: string;
  registrationDocumentUrl?: string;
}): Promise<SafeUser> {
  const hashedPassword = await bcrypt.hash(data.password, 10);
  
  const [user] = await db
    .insert(users)
    .values({
      email: data.email.toLowerCase(),
      password: hashedPassword,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role || "care_seeker",
      phone: data.phone,
      emailVerified: false,
      verificationCode: data.verificationCode,
      verificationCodeExpiresAt: data.verificationCodeExpiresAt,
      hospitalName: data.hospitalName,
      hospitalAddress: data.hospitalAddress,
      hospitalCity: (data.role || "care_seeker") === "care_seeker" ? data.hospitalCity : undefined,
      hospitalRegistrationNo: data.hospitalRegistrationNo,
      hospitalRegisteredOrg: data.hospitalRegisteredOrg,
      registrationDocumentUrl: data.registrationDocumentUrl,
      approvalStatus: "pending",
    })
    .returning();
  
  return excludePassword(user);
}

export async function setVerificationCode(userId: string, code: string): Promise<void> {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await db
    .update(users)
    .set({ verificationCode: code, verificationCodeExpiresAt: expiresAt, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function consumePasswordResetCode(
  userId: string,
  code: string,
): Promise<SafeUser | null> {
  const now = new Date();
  const [user] = await db
    .update(users)
    .set({
      emailVerified: true,
      verificationCode: null,
      verificationCodeExpiresAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(users.id, userId),
        eq(users.verificationCode, code),
        gt(users.verificationCodeExpiresAt, now),
      ),
    )
    .returning();

  return user ? excludePassword(user) : null;
}

export async function setPasswordAfterRecovery(
  userId: string,
  password: string,
): Promise<boolean> {
  const passwordHash = await bcrypt.hash(password, 10);
  const [updatedUser] = await db
    .update(users)
    .set({ password: passwordHash, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({ id: users.id });

  return Boolean(updatedUser);
}

export async function setGooglePasswordSetupCode(userId: string, code: string): Promise<void> {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await db
    .update(users)
    .set({ verificationCode: code, verificationCodeExpiresAt: expiresAt, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function setGoogleAccountPassword(
  userId: string,
  code: string,
  password: string,
): Promise<{ success: boolean; message: string }> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || !user.googleId) {
    return { success: false, message: "Google account not found" };
  }
  if (user.password) {
    return { success: false, message: "A password is already configured for this account" };
  }
  if (!user.verificationCode || user.verificationCode !== code) {
    return { success: false, message: "Invalid verification code" };
  }
  if (user.verificationCodeExpiresAt && user.verificationCodeExpiresAt < new Date()) {
    return { success: false, message: "Verification code has expired. Request a new code." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await db
    .update(users)
    .set({
      password: passwordHash,
      verificationCode: null,
      verificationCodeExpiresAt: null,
      emailVerified: true,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
  return { success: true, message: "Password created successfully" };
}

export async function verifyEmailCode(userId: string, code: string): Promise<{ success: boolean; message: string }> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) return { success: false, message: "User not found" };
  if (user.emailVerified) return { success: true, message: "Already verified" };
  if (!user.verificationCode) return { success: false, message: "No verification code found. Please request a new one." };
  if (user.verificationCodeExpiresAt && user.verificationCodeExpiresAt < new Date()) {
    return { success: false, message: "Verification code has expired. Please request a new one." };
  }
  if (user.verificationCode !== code) {
    return { success: false, message: "Invalid verification code" };
  }
  await db
    .update(users)
    .set({ emailVerified: true, verificationCode: null, verificationCodeExpiresAt: null, updatedAt: new Date() })
    .where(eq(users.id, userId));
  return { success: true, message: "Email verified successfully" };
}

export async function getRawUserById(id: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user || null;
}

export async function getUserByGoogleId(googleId: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.googleId, googleId));
  return user || null;
}

export async function createGoogleUser(data: {
  email: string;
  googleId: string;
  firstName: string;
  lastName: string;
  profileImageUrl?: string;
  role?: UserRole;
}): Promise<SafeUser> {
  const [user] = await db
    .insert(users)
    .values({
      email: data.email.toLowerCase(),
      googleId: data.googleId,
      firstName: data.firstName,
      lastName: data.lastName,
      profileImageUrl: data.profileImageUrl,
      role: data.role,
      emailVerified: true,
      approvalStatus: "pending",
    })
    .returning();
  
  return excludePassword(user);
}

export async function completeUserProfile(userId: string, data: {
  role: UserRole;
  hospitalName: string;
  hospitalAddress: string;
  hospitalCity?: string;
  hospitalRegistrationNo: string;
  hospitalRegisteredOrg?: string;
  registrationDocumentUrl?: string;
  phone?: string;
}): Promise<SafeUser | null> {
  const [user] = await db
    .update(users)
    .set({
      role: data.role,
      hospitalName: data.hospitalName,
      hospitalAddress: data.hospitalAddress,
      hospitalCity: data.role === "care_seeker" ? data.hospitalCity : undefined,
      hospitalRegistrationNo: data.hospitalRegistrationNo,
      hospitalRegisteredOrg: data.hospitalRegisteredOrg,
      registrationDocumentUrl: data.registrationDocumentUrl,
      phone: data.phone,
      approvalStatus: "pending",
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return user ? excludePassword(user) : null;
}

export async function linkGoogleId(userId: string, googleId: string, profileImageUrl?: string): Promise<SafeUser | null> {
  const updates: any = { googleId, emailVerified: true, updatedAt: new Date() };
  if (profileImageUrl) updates.profileImageUrl = profileImageUrl;
  const [user] = await db
    .update(users)
    .set(updates)
    .where(eq(users.id, userId))
    .returning();
  return user ? excludePassword(user) : null;
}

export async function verifyPassword(plainPassword: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, hashedPassword);
}

export async function updateUserRole(userId: string, role: UserRole): Promise<SafeUser | null> {
  const [user] = await db
    .update(users)
    .set({ role, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  
  return user ? excludePassword(user) : null;
}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  if (!req.session.userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  const user = await getUserById(req.session.userId);
  if (!user || !user.isActive) {
    req.session.destroy(() => {});
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  if (!user.emailVerified && !user.googleId) {
    res.status(403).json({ message: "Email not verified", needsVerification: true });
    return;
  }

  if (user.approvalStatus === "pending" && user.role !== "admin") {
    res.status(403).json({ message: "Your registration is pending admin approval", needsApproval: true });
    return;
  }

  if (user.approvalStatus === "rejected" && user.role !== "admin") {
    res.status(403).json({ message: "Your registration has been rejected. Please contact support.", registrationRejected: true });
    return;
  }
  
  (req as any).user = user;
  const clientPolicy = enforceClientPolicy(req, user.role || "");
  if (clientPolicy) {
    res.status(403).json(clientPolicy);
    return;
  }
  next();
};

export const isAdmin: RequestHandler = async (req, res, next) => {
  if (!req.session.userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  const user = await getUserById(req.session.userId);
  if (!user || !user.isActive) {
    req.session.destroy(() => {});
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  if (user.role !== "admin") {
    res.status(403).json({ message: "Admin access required" });
    return;
  }
  
  (req as any).user = user;
  next();
};

export const isProvider: RequestHandler = async (req, res, next) => {
  if (!req.session.userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  const user = await getUserById(req.session.userId);
  if (!user || !user.isActive) {
    req.session.destroy(() => {});
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  if (user.role !== "provider" && user.role !== "admin") {
    res.status(403).json({ message: "Provider access required" });
    return;
  }
  
  (req as any).user = user;
  next();
};

// Lightweight guard — only checks a session exists.
// Does NOT enforce email verification, approval status, or role.
// Use this for endpoints (like file upload) that must work for pending users.
export const isLoggedIn: RequestHandler = (req, res, next) => {
  if (!req.session?.userId) {
    res.status(401).json({ message: "Please log in to upload files." });
    return;
  }
  next();
};

export const isUser: RequestHandler = async (req, res, next) => {
  if (!req.session.userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  const user = await getUserById(req.session.userId);
  if (!user || !user.isActive) {
    req.session.destroy(() => {});
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  
  if (user.role !== "care_seeker" && user.role !== "admin") {
    res.status(403).json({ message: "User access required" });
    return;
  }
  
  (req as any).user = user;
  next();
};

export { excludePassword };
