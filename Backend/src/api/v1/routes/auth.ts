/**
 * Authentication Routes
 * Base path: /api/v1/auth
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { signup, login, logout, verifyToken, forgotPassword, resetPassword, sendVerification, verifyEmail, acceptInvitation } from '../controllers/authController';
import { validateBody } from '../../../middleware/validate';
import { z } from 'zod';

const router = Router();
const credentialsSchema = z.object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(256) }).strict();
const signupSchema = credentialsSchema.extend({ fullName: z.string().trim().min(1).max(255) }).strict();
const emailSchema = credentialsSchema.pick({ email: true });
const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const resetSchema = tokenSchema.extend({ password: credentialsSchema.shape.password });
const inviteSchema = resetSchema.extend({ temporaryPassword: z.string().min(1).max(72) });

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many authentication attempts. Please try again later.',
  },
});

/**
 * Authentication endpoints
 */

// Signup route
router.post('/signup', authLimiter, validateBody(signupSchema), signup);

// Login route
router.post('/login', authLimiter, validateBody(credentialsSchema), login);
router.post('/forgot-password', authLimiter, validateBody(emailSchema), forgotPassword);
router.post('/resend-verification', authLimiter, validateBody(emailSchema), sendVerification);
router.post('/verify-email', authLimiter, validateBody(tokenSchema), verifyEmail);
router.post('/reset-password', authLimiter, validateBody(resetSchema), resetPassword);
router.post('/accept-invite', authLimiter, validateBody(inviteSchema), acceptInvitation);

// Logout route
router.post('/logout', logout);

// Verify token route
router.get('/verify', verifyToken);

export default router;
