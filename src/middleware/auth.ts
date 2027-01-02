import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { getOrCreateUser } from '../db/users.ts';
import {
  isAuthorizedAdminEmail,
  verifyAdminSessionTokenAsync,
} from '../services/adminSession.service.ts';
import {
  ADMIN_SESSION_COOKIE,
  extractBearerToken,
  getCookieValue,
  passesCookieCsrfCheck,
} from '../lib/sessionCookies.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  adminSession?: {
    userId: string;
    email: string;
    name: string;
    role: string;
    authMethod: 'OTP_SESSION' | 'FIREBASE_ADMIN';
  };
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    name: string | null;
    role: string;
    permissions: string;
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    if (decodedToken.uid && decodedToken.email) {
      req.dbUser = await getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || decodedToken.email.split('@')[0]
      );
    }
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requireAdminAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const bearerToken = extractBearerToken(req);
  const cookieToken = !bearerToken ? getCookieValue(req, ADMIN_SESSION_COOKIE) : null;
  const usingCookie = !bearerToken && Boolean(cookieToken);
  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({
      error: 'Admin authentication required. Please sign in at /admin.',
    });
  }

  if (usingCookie && !passesCookieCsrfCheck(req)) {
    return res.status(403).json({
      error: 'Forbidden: Cross-site request blocked.',
    });
  }

  // 1. Check server-issued persisted admin session token
  if (token.startsWith('adm_live_')) {
    const session = await verifyAdminSessionTokenAsync(token);
    if (!session) {
      return res.status(401).json({
        error: 'Admin session expired or invalid. Please sign in again at /admin.',
      });
    }
    req.adminSession = {
      userId: session.userId,
      email: session.email,
      name: session.name,
      role: session.role,
      authMethod: 'OTP_SESSION',
    };
    req.dbUser = {
      id: 0,
      uid: session.userId,
      email: session.email,
      name: session.name,
      role: session.role,
      permissions: '["*"]',
    };
    return next();
  }

  // 2. Otherwise verify Firebase ID token and confirm email is authorized as Admin
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    const email = decodedToken.email || '';
    const isAdmin = await isAuthorizedAdminEmail(email);
    if (!isAdmin) {
      return res.status(403).json({
        error: 'Forbidden: This account does not have administrator access.',
      });
    }
    req.user = decodedToken;
    if (decodedToken.uid && decodedToken.email) {
      req.dbUser = await getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || decodedToken.email.split('@')[0]
      );
    }
    req.adminSession = {
      userId: email.toLowerCase(),
      email: email.toLowerCase(),
      name: decodedToken.name || email.split('@')[0] || 'Administrator',
      role: req.dbUser?.role || 'Super Administrator',
      authMethod: 'FIREBASE_ADMIN',
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Admin session expired or invalid. Please sign in again at /admin.',
    });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const bearerToken = extractBearerToken(req);
  const cookieToken = !bearerToken ? getCookieValue(req, ADMIN_SESSION_COOKIE) : null;
  const token = bearerToken || cookieToken;
  if (token) {
    if (token.startsWith('adm_live_')) {
      const session = await verifyAdminSessionTokenAsync(token);
      if (session) {
        req.adminSession = {
          userId: session.userId,
          email: session.email,
          name: session.name,
          role: session.role,
          authMethod: 'OTP_SESSION',
        };
        req.dbUser = {
          id: 0,
          uid: session.userId,
          email: session.email,
          name: session.name,
          role: session.role,
          permissions: '["*"]',
        };
      }
      return next();
    }
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
      if (decodedToken.uid && decodedToken.email) {
        req.dbUser = await getOrCreateUser(
          decodedToken.uid,
          decodedToken.email,
          decodedToken.name || decodedToken.email.split('@')[0]
        );
      }
    } catch {
      // Fallback for unauthenticated or demo preview requests
    }
  }
  next();
};
