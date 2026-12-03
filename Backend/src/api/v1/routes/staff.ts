import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticateToken, requireRole, type AuthenticatedRequest } from '../../../middleware/authMiddleware';
import { validateBody, validateParams, createStaffSchema, idParamSchema } from '../../../middleware/validate';
import { createStaffAccount, listStaffAccounts, removeStaffAccount, resendStaffInvite } from '../controllers/staffController';

const router = Router();
const invitationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  keyGenerator: (req: AuthenticatedRequest) => req.userId!,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, statusCode: 429, message: 'Too many invitation requests. Try again later.' },
});

router.get('/staff', authenticateToken, requireRole(['admin', 'farmer']), listStaffAccounts);
router.post('/staff', authenticateToken, requireRole(['admin', 'farmer']), invitationLimiter, validateBody(createStaffSchema), createStaffAccount);
router.post('/staff/:id/resend-invite', authenticateToken, requireRole(['admin', 'farmer']), invitationLimiter, validateParams(idParamSchema), resendStaffInvite);
router.delete('/staff/:id', authenticateToken, requireRole(['admin', 'farmer']), validateParams(idParamSchema), removeStaffAccount);

export default router;
