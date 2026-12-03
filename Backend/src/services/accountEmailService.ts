import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { literal, Op, type Transaction } from 'sequelize';
import { getDatabase } from '../database/connection';
import { User } from '../database/models/User';
import { logger } from '../utils/logger';
import { buildAccountEmail } from './accountEmailTemplates';
import { getAccountEmailOrigin, sendAccountEmail } from './accountEmailTransport';

type Purpose = 'verify' | 'invite' | 'reset';

const emailPaths = { verify: '/verify-email', invite: '/accept-invite', reset: '/reset-password' };

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const createTemporaryPassword = (): string => randomBytes(24).toString('base64url') + '!aA7';

export async function sendAccountLink(user: User, purpose: Purpose, transaction: Transaction, initialPassword?: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const lifetimeMinutes = purpose === 'reset' ? 30 : 1440;
  const url = new URL(emailPaths[purpose], getAccountEmailOrigin());
  url.hash = new URLSearchParams({ token }).toString();
  const temporaryPassword = purpose === 'invite' ? initialPassword ?? createTemporaryPassword() : undefined;
  await user.update({
    ...(temporaryPassword && !initialPassword ? { passwordHash: await bcrypt.hash(temporaryPassword, 10) } : {}),
    accountEmailTokenHash: hashToken(token),
    accountEmailPurpose: purpose,
    accountEmailExpiresAt: new Date(Date.now() + lifetimeMinutes * 60_000),
  }, { transaction });
  await sendAccountEmail(user.email, buildAccountEmail(purpose, { url, temporaryPassword }));
}

const recentlySent = (user: User, purpose: Purpose): boolean => {
  const lifetimeMs = (purpose === 'reset' ? 30 : 1440) * 60_000;
  return user.accountEmailPurpose === purpose &&
    (user.accountEmailExpiresAt?.getTime() ?? 0) > Date.now() + lifetimeMs - 60_000;
};

export async function requestAccountLink(email: string, request: 'verify' | 'reset'): Promise<void> {
  await getDatabase().transaction(async (transaction) => {
    const user = await User.findOne({ where: { email: email.toLowerCase() }, transaction, lock: transaction.LOCK.UPDATE });
    if (!user) return;
    if (request === 'reset' && (!user.emailVerified || user.mustChangePassword)) return;
    if (request === 'verify' && user.emailVerified) return;
    const purpose = request === 'verify' && user.mustChangePassword ? 'invite' : request;
    if (!recentlySent(user, purpose)) await sendAccountLink(user, purpose, transaction);
  });
}

export async function resendManagedInvite(employerUserId: string, id: string): Promise<boolean> {
  return getDatabase().transaction(async (transaction) => {
    const user = await User.findOne({
      where: { id, employerUserId, role: { [Op.in]: ['staff', 'guest'] }, emailVerified: false, mustChangePassword: true },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user) return false;
    if (!recentlySent(user, 'invite')) await sendAccountLink(user, 'invite', transaction);
    return true;
  });
}

const validToken = (token: string) => ({
  accountEmailTokenHash: hashToken(token),
  accountEmailExpiresAt: { [Op.gt]: new Date() },
});

const usedToken = { accountEmailTokenHash: null, accountEmailPurpose: null, accountEmailExpiresAt: null };

async function sendPasswordChangeConfirmation(email: string): Promise<void> {
  try {
    const url = new URL('/login', getAccountEmailOrigin());
    await sendAccountEmail(email, buildAccountEmail('password-changed', { url }));
  } catch {
    // Password and session changes have already committed. The notice is best effort.
    logger.warn('Password changed, but the confirmation email could not be sent');
  }
}

export async function verifyAccountEmail(token: string): Promise<boolean> {
  const [updated] = await User.update({ ...usedToken, emailVerified: true }, {
    where: { ...validToken(token), accountEmailPurpose: 'verify', emailVerified: false, mustChangePassword: false },
  });
  return updated === 1;
}

export async function resetAccountPassword(token: string, password: string): Promise<boolean> {
  const passwordHash = await bcrypt.hash(password, 10);
  const [updated, users] = await User.update({
    ...usedToken,
    passwordHash,
    sessionVersion: literal('session_version + 1'),
  }, {
    returning: ['email'],
    where: {
      ...validToken(token),
      accountEmailPurpose: 'reset',
      emailVerified: true,
      mustChangePassword: false,
    },
  });
  if (updated === 1) void sendPasswordChangeConfirmation(users[0].email);
  return updated === 1;
}

export async function acceptAccountInvite(token: string, temporaryPassword: string, password: string): Promise<boolean> {
  const pending = { accountEmailPurpose: 'invite', emailVerified: false, mustChangePassword: true };
  const user = await User.findOne({ where: { ...pending, ...validToken(token) } });
  if (!user || !(await bcrypt.compare(temporaryPassword, user.passwordHash))) return false;
  const [updated, users] = await User.update({
    ...usedToken,
    emailVerified: true,
    mustChangePassword: false,
    passwordHash: await bcrypt.hash(password, 10),
    sessionVersion: literal('session_version + 1'),
  }, { returning: ['email'], where: { ...pending, ...validToken(token), id: user.id, passwordHash: user.passwordHash } });
  if (updated === 1) void sendPasswordChangeConfirmation(users[0].email);
  return updated === 1;
}
