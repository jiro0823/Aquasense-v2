import { DataTypes, Model } from 'sequelize';
import { getDatabase } from '../connection';
import type { UserRole } from '../../services/userRoles';

/**
 * User model for AquaSense database
 */
export class User extends Model {
  declare id: string;
  declare fullName: string;
  declare email: string;
  declare role: UserRole;
  declare employerUserId: string | null;
  declare passwordHash: string;
  declare emailVerified: boolean;
  declare mustChangePassword: boolean;
  declare sessionVersion: number;
  declare accountEmailTokenHash: string | null;
  declare accountEmailPurpose: string | null;
  declare accountEmailExpiresAt: Date | null;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Initialize User model
 */
export const initializeUserModel = (): void => {
  const sequelize = getDatabase();

  User.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      fullName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
        validate: {
          isEmail: true,
        },
      },
      role: {
        type: DataTypes.ENUM('admin', 'farmer', 'staff', 'guest'),
        allowNull: false,
        defaultValue: 'farmer',
      },
      employerUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'employer_user_id',
      },
      passwordHash: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      emailVerified: { type: DataTypes.BOOLEAN, field: 'email_verified', allowNull: false, defaultValue: true },
      mustChangePassword: { type: DataTypes.BOOLEAN, field: 'must_change_password', allowNull: false, defaultValue: false },
      sessionVersion: { type: DataTypes.INTEGER, field: 'session_version', allowNull: false, defaultValue: 0 },
      accountEmailTokenHash: { type: DataTypes.CHAR(64), field: 'account_email_token_hash', unique: true },
      accountEmailPurpose: { type: DataTypes.STRING(16), field: 'account_email_purpose' },
      accountEmailExpiresAt: { type: DataTypes.DATE, field: 'account_email_expires_at' },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'users',
      timestamps: true,
    }
  );
};
