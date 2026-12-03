/**
 * Authentication Controllers
 * Handles signup and login logic
 */
import { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { UniqueConstraintError } from 'sequelize';
import { AccountEmailUnavailableError, assertAccountEmailConfigured } from '../../../services/accountEmailTransport';
import { acceptAccountInvite, requestAccountLink, resetAccountPassword, verifyAccountEmail } from '../../../services/accountEmailService';
import { userService, validatePasswordStrength } from '../../../services/userService';
import { tokenService } from '../../../utils/tokenService';
import { sendSuccess, sendError } from '../../../utils/response';
import { logger } from '../../../utils/logger';
import { auditLogService } from '../../../services/auditLog.service';
import { config } from '../../../config/config';
import { clearCsrfCookie, createCsrfToken, csrfCookieName, getCookieValue, setCsrfCookie } from '../../../middleware/csrfProtection';

interface SignupRequest {
  fullName?: string;
  email?: string;
  password?: string;
}

interface LoginRequest {
  email?: string;
  password?: string;
}

const setAuthCookie = (res: Response, token: string): void => {
  res.cookie(config.authCookie.name, token, {
    httpOnly: true,
    secure: config.authCookie.secure,
    sameSite: config.authCookie.sameSite,
    maxAge: config.authCookie.maxAgeMs,
    path: '/',
  });
};

// Returns the CSRF token in the body too: a frontend on another domain cannot read the cookie.
const establishSession = (res: Response, token: string): string => {
  const csrfToken = createCsrfToken();
  setAuthCookie(res, token);
  setCsrfCookie(res, csrfToken);
  return csrfToken;
};

const clearAuthCookie = (res: Response): void => {
  res.clearCookie(config.authCookie.name, {
    httpOnly: true,
    secure: config.authCookie.secure,
    sameSite: config.authCookie.sameSite,
    path: '/',
  });
};

/**
 * Sign up a new user
 * POST /api/v1/auth/signup
 */
export const signup = async (req: Request<ParamsDictionary, unknown, SignupRequest>, res: Response): Promise<void> => {
  try {
    const { fullName, email, password } = req.body;

    // Validation
    if (!fullName || !email || !password) {
      sendError(res, 400, 'Missing required fields: fullName, email, password');
      return;
    }

    try {
      validatePasswordStrength(password);
    } catch (error) {
      sendError(res, 400, (error as Error).message);
      return;
    }

    const user = await userService.registerUser(fullName, email, password);
    sendSuccess(res, 201, 'Check your email to verify your account.');
    await auditLogService.createLog({
      userId: user.id,
      action: 'AUTH_SIGNUP',
      status: 'SUCCESS',
      ipAddress: req.ip,
      metadata: { email },
    });
  } catch (error) {
    if (error instanceof AccountEmailUnavailableError) {
      sendError(res, 503, 'Account email is unavailable. Try again later.');
      return;
    }
    if (error instanceof UniqueConstraintError || (error instanceof Error && error.message === 'User with this email already exists')) {
      sendError(res, 409, 'User with this email already exists');
      return;
    }
    logger.warn('Signup did not complete');
    sendError(res, 500, 'User registration failed');
  }
};

const requestEmail = (purpose: 'verify' | 'reset', message: string) => (req: Request, res: Response): void => {
  try {
    assertAccountEmailConfigured();
  } catch {
    sendError(res, 503, 'Account email is temporarily unavailable. Contact your AquaSense administrator.');
    return;
  }
  // A response independent of the lookup and delivery prevents revealing registered addresses.
  void requestAccountLink(req.body.email, purpose).catch(() => logger.warn('Account email request could not be delivered', { purpose }));
  sendSuccess(res, 200, message);
};

export const sendVerification = requestEmail('verify', 'If the account is awaiting verification, a link will be sent.');
export const forgotPassword = requestEmail('reset', 'If the account can be reset, a link will be sent.');

export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    if (await verifyAccountEmail(req.body.token)) sendSuccess(res, 200, 'Email verified. You can sign in.');
    else sendError(res, 400, 'This link is invalid or expired. Request a new verification email.');
  } catch {
    sendError(res, 500, 'Could not verify the email. Try again later.');
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  const { token, password } = req.body;
  try {
    validatePasswordStrength(password);
  } catch (error) {
    sendError(res, 400, (error as Error).message);
    return;
  }
  try {
    if (await resetAccountPassword(token, password)) sendSuccess(res, 200, 'Password saved. You can sign in.');
    else sendError(res, 400, 'This link is invalid or expired. Request a new email.');
  } catch {
    sendError(res, 500, 'Could not save the password. Try again later.');
  }
};

export const acceptInvitation = async (req: Request, res: Response): Promise<void> => {
  const { token, temporaryPassword, password } = req.body;
  try {
    validatePasswordStrength(password);
    if (password === temporaryPassword) throw new Error('Choose a password different from the temporary password.');
  } catch (error) {
    sendError(res, 400, (error as Error).message);
    return;
  }
  try {
    if (await acceptAccountInvite(token, temporaryPassword, password)) {
      sendSuccess(res, 200, 'Email verified and password saved. You can sign in.');
    } else {
      sendError(res, 400, 'The invitation link or temporary password is invalid or expired. Use the latest invitation or request a new one.');
    }
  } catch {
    sendError(res, 500, 'Could not activate the account. Try again later.');
  }
};

/**
 * Login user
 * POST /api/v1/auth/login
 */
export const login = async (req: Request<ParamsDictionary, unknown, LoginRequest>, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      sendError(res, 400, 'Missing required fields: email, password');
      return;
    }

    // Authenticate user
    const user = await userService.authenticateUser(email, password);

    if (!user) {
      logger.warn('Login failed - invalid credentials', { email });
      await auditLogService.createLog({
        action: 'AUTH_LOGIN',
        status: 'FAILURE',
        ipAddress: req.ip,
        metadata: { email, reason: 'invalid_credentials' },
      });
      sendError(res, 401, 'Invalid email or password');
      return;
    }

    if (user.mustChangePassword) {
      sendError(res, 403, 'Open your invitation email to verify your address and replace the temporary password before signing in.');
      return;
    }
    if (!user.emailVerified) {
      sendError(res, 403, 'Check your email to verify your address before signing in.');
      return;
    }
    const token = tokenService.generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      sessionVersion: user.sessionVersion,
    });

    const csrfToken = establishSession(res, token);
    const publicUser = userService.getPublicUser(user);

    sendSuccess(res, 200, 'Login successful', {
      user: publicUser,
      csrfToken,
    });

    logger.info('User login successful', { email: user.email });
    await auditLogService.createLog({
      userId: user.id,
      action: 'AUTH_LOGIN',
      status: 'SUCCESS',
      ipAddress: req.ip,
      metadata: { email: user.email },
    });
  } catch (error) {
    logger.error('Login error', error);
    sendError(res, 500, 'Login failed');
  }
};

/**
 * Verify token
 * GET /api/v1/auth/verify
 */
export const verifyToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const authHeader = req.headers['authorization'];
    const bearerToken = authHeader && authHeader.split(' ')[1];
    const token = getCookieValue(req, config.authCookie.name) || bearerToken;

    if (!token) {
      sendError(res, 401, 'No token provided');
      return;
    }

    const payload = tokenService.verifyToken(token);

    if (!payload) {
      sendError(res, 401, 'Invalid or expired token');
      return;
    }

    // Prefer the live database role so Settings can show Staff accounts after a promotion.
    const user = await userService.getUserForSession(payload.userId, payload.sessionVersion);
    if (!user) {
      sendError(res, 401, 'Session expired. Sign in again.');
      return;
    }

    let csrfToken = getCookieValue(req, csrfCookieName);
    if (!csrfToken) {
      csrfToken = createCsrfToken();
      setCsrfCookie(res, csrfToken);
    }

    sendSuccess(res, 200, 'Token is valid', {
      userId: payload.userId,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      csrfToken,
    });
  } catch (error) {
    logger.error('Token verification error', error);
    sendError(res, 500, 'Token verification failed');
  }
};

/**
 * Logout user
 * POST /api/v1/auth/logout
 */
export const logout = (_req: Request, res: Response): void => {
  const authHeader = _req.headers.authorization;
  const bearerToken = authHeader && authHeader.split(' ')[1];
  const cookieToken = getCookieValue(_req, config.authCookie.name);
  if (cookieToken) tokenService.revokeToken(cookieToken);
  if (bearerToken) tokenService.revokeToken(bearerToken);
  clearAuthCookie(res);
  clearCsrfCookie(res);
  sendSuccess(res, 200, 'Logout successful');
};
