import { Response } from 'express';
import { UniqueConstraintError } from 'sequelize';
import type { AuthenticatedRequest } from '../../../middleware/authMiddleware';
import { userService } from '../../../services/userService';
import { sendError, sendSuccess } from '../../../utils/response';
import { logger } from '../../../utils/logger';
import { auditLogService } from '../../../services/auditLog.service';
import { canManageSubAccounts, subAccountRoleFor, type SubAccountAccess } from '../../../services/userRoles';
import { resendManagedInvite } from '../../../services/accountEmailService';
import { AccountEmailUnavailableError } from '../../../services/accountEmailTransport';

export const listStaffAccounts = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.userId || !canManageSubAccounts(req.userRole)) {
      sendError(res, 403, 'Only the farm owner can manage staff and viewer accounts');
      return;
    }
    const staff = await userService.listStaffForEmployer(req.userId);
    sendSuccess(res, 200, 'Staff accounts', staff.map((user) => userService.getPublicUser(user)));
  } catch (error) {
    logger.error('Failed to list staff accounts', error);
    sendError(res, 500, 'Failed to list staff accounts');
  }
};

export const createStaffAccount = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.userId || !canManageSubAccounts(req.userRole)) {
      sendError(res, 403, 'Only the farm owner can create staff or viewer accounts');
      return;
    }
    const { fullName, email, access } = req.body as { fullName: string; email: string; access?: SubAccountAccess };
    const staff = await userService.createStaffAccount(req.userId, fullName, email, subAccountRoleFor(access));
    await auditLogService.createLog({
      userId: req.userId,
      action: 'STAFF_CREATE',
      status: 'SUCCESS',
      ipAddress: req.ip,
      metadata: { staffUserId: staff.id, email: staff.email, role: staff.role },
    });
    sendSuccess(res, 201, staff.role === 'guest' ? 'Viewer invitation created' : 'Staff invitation created', userService.getPublicUser(staff));
  } catch (error) {
    if (error instanceof AccountEmailUnavailableError) {
      sendError(res, 503, error.message);
    } else if (error instanceof UniqueConstraintError || (error instanceof Error && error.message === 'User with this email already exists')) {
      sendError(res, 409, 'User with this email already exists');
    } else {
      logger.warn('Failed to create managed account');
      sendError(res, 500, 'Failed to create the account');
    }
  }
};

export const resendStaffInvite = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!req.userId || !canManageSubAccounts(req.userRole)) {
    sendError(res, 403, 'Only the farm owner can resend invitations');
    return;
  }
  try {
    if (await resendManagedInvite(req.userId, req.params.id)) sendSuccess(res, 200, 'Invitation requested. Allow a minute between requests.');
    else sendError(res, 404, 'Pending invitation not found');
  } catch (error) {
    sendError(res, 503, error instanceof AccountEmailUnavailableError ? error.message : 'Could not send the invitation. Try again later.');
  }
};

export const removeStaffAccount = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.userId || !canManageSubAccounts(req.userRole)) {
      sendError(res, 403, 'Only the farm owner can remove staff or viewer accounts');
      return;
    }
    const staffUserId = req.params.id;
    const removed = await userService.removeStaffAccount(req.userId, staffUserId);
    if (!removed) {
      sendError(res, 404, 'Account not found');
      return;
    }
    await auditLogService.createLog({
      userId: req.userId,
      action: 'STAFF_REMOVE',
      status: 'SUCCESS',
      ipAddress: req.ip,
      metadata: { staffUserId },
    });
    sendSuccess(res, 200, 'Account removed');
  } catch (error) {
    logger.error('Failed to remove staff account', error);
    sendError(res, 500, 'Failed to remove staff account');
  }
};
