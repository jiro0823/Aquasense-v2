import { getDatabase } from '../database/connection';
import { createTemporaryPassword, sendAccountLink } from './accountEmailService';
import { assertAccountEmailConfigured } from './accountEmailTransport';
/**
 * User Service - Handles user management and authentication
 * Using PostgreSQL database with Sequelize ORM
 */
import bcryptjs from 'bcryptjs';
import { logger } from '../utils/logger';
import { User as UserModel } from '../database/models/User';
import { Op } from 'sequelize';
import { canManageSubAccounts, SUB_ACCOUNT_ROLES, type SubAccountRole, type UserRole } from './userRoles';

export interface User {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  employerUserId?: string | null;
  passwordHash?: string;
  emailVerified: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export const validatePasswordStrength = (password: string): void => {
  if (Buffer.byteLength(password, 'utf8') > 72) throw new Error('Password must be at most 72 bytes');
  if (
    password.length < 12 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/\d/.test(password) ||
    !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)
  ) {
    throw new Error('Password must be at least 12 characters and include uppercase, lowercase, number, and special character');
  }
};

class UserService {
  /**
   * Register a new user
   */
  async registerUser(fullName: string, email: string, password: string): Promise<User> {
    try {
      // Validate email
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        throw new Error('Invalid email format');
      }

      validatePasswordStrength(password);

      // Check if user already exists
      const existingUser = await UserModel.findOne({
        where: { email: email.toLowerCase() },
      });

      if (existingUser) {
        throw new Error('User with this email already exists');
      }

      // Hash password
      const saltRounds = 10;
      const passwordHash = await bcryptjs.hash(password, saltRounds);

      assertAccountEmailConfigured();
      const user = await getDatabase().transaction(async (transaction) => {
        const account = await UserModel.create({
          fullName,
          email: email.toLowerCase(),
          passwordHash,
          emailVerified: false,
        }, { transaction });
        await sendAccountLink(account, 'verify', transaction);
        return account;
      });
      return this.mapUserModel(user);
    } catch (error) {
      logger.warn('Account registration did not complete');
      throw error;
    }
  }

  /**
   * An admin or farmer creates a staff or viewer account that shares their tank
   * devices. Viewers are stored as the read-only `guest` role.
   */
  async createStaffAccount(
    employerUserId: string,
    fullName: string,
    email: string,
    role: SubAccountRole = 'staff',
  ): Promise<User> {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) throw new Error('Invalid email format');
    if (!SUB_ACCOUNT_ROLES.includes(role)) throw new Error('Invalid account type');

    const employer = await UserModel.findByPk(employerUserId);
    if (!employer || !canManageSubAccounts(employer.role)) {
      throw new Error('Only the farm owner can create staff or viewer accounts');
    }

    const existingUser = await UserModel.findOne({ where: { email: email.toLowerCase() } });
    if (existingUser) throw new Error('User with this email already exists');

    assertAccountEmailConfigured();
    const temporaryPassword = createTemporaryPassword();
    const passwordHash = await bcryptjs.hash(temporaryPassword, 10);
    const user = await getDatabase().transaction(async (transaction) => {
      const account = await UserModel.create({
        fullName: fullName.trim(),
        email: email.toLowerCase(),
        role,
        employerUserId,
        passwordHash,
        emailVerified: false,
        mustChangePassword: true,
      }, { transaction });
      await sendAccountLink(account, 'invite', transaction, temporaryPassword);
      return account;
    });
    logger.info('Sub-account created', { id: user.id, email: user.email, role, employerUserId });
    return this.mapUserModel(user);
  }

  async listStaffForEmployer(employerUserId: string): Promise<User[]> {
    const rows = await UserModel.findAll({
      where: { employerUserId, role: { [Op.in]: SUB_ACCOUNT_ROLES } },
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.mapUserModel(row));
  }

  async removeStaffAccount(employerUserId: string, staffUserId: string): Promise<boolean> {
    const staff = await UserModel.findOne({ where: { id: staffUserId, employerUserId, role: { [Op.in]: SUB_ACCOUNT_ROLES } } });
    if (!staff) return false;
    await staff.destroy();
    logger.info('Staff account removed', { staffUserId, employerUserId });
    return true;
  }

  /**
   * Authenticate user (login)
   */
  async authenticateUser(email: string, password: string): Promise<User | null> {
    try {
      const user = await UserModel.findOne({
        where: { email: email.toLowerCase() },
      });

      if (!user) {
        logger.warn('Login attempt with non-existent email', { email });
        return null;
      }

      // Compare password
      const isPasswordValid = await bcryptjs.compare(password, user.passwordHash);

      if (!isPasswordValid) {
        logger.warn('Login attempt with invalid password', { email });
        return null;
      }

      logger.info('User authenticated', { id: user.id, email: user.email });
      return this.mapUserModel(user);
    } catch (error) {
      logger.error('Error authenticating user', error);
      return null;
    }
  }

  /**
   * Get user by ID
   */
  async getUserById(id: string): Promise<User | null> {
    try {
      const user = await UserModel.findByPk(id);
      return user ? this.mapUserModel(user) : null;
    } catch (error) {
      logger.error('Error fetching user by ID', error);
      return null;
    }
  }

  /**
   * Get user by email
   */
  async getUserByEmail(email: string): Promise<User | null> {
    try {
      const user = await UserModel.findOne({
        where: { email: email.toLowerCase() },
      });
      return user ? this.mapUserModel(user) : null;
    } catch (error) {
      logger.error('Error fetching user by email', error);
      return null;
    }
  }

  /**
   * Get user without password hash
   */
  getPublicUser(user: User): Omit<User, 'passwordHash' | 'sessionVersion'> {
    const { passwordHash, sessionVersion, ...publicUser } = user;
    return publicUser;
  }

  async getUserForSession(userId: string, sessionVersion = 0): Promise<User | null> {
    const user = await this.getUserById(userId);
    return user?.emailVerified && !user.mustChangePassword && user.sessionVersion === sessionVersion ? user : null;
  }

  /**
   * Map Sequelize User model to User interface
   */
  private mapUserModel(user: UserModel): User {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      employerUserId: user.employerUserId,
      passwordHash: user.passwordHash,
      emailVerified: user.emailVerified,
      mustChangePassword: user.mustChangePassword,
      sessionVersion: user.sessionVersion,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}

export const userService = new UserService();
