import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

export const testMode = process.env.NODE_ENV === 'test';
export const renderMode = !testMode && (
  process.env.RENDER === 'true' || process.env.V2_DEPLOYMENT?.trim() === 'render'
);
const localEnvPath = path.resolve(__dirname, '../../.env');

export const runtimeEnv: Record<string, string | undefined> = testMode ? {
  NODE_ENV: 'test',
  JWT_SECRET: process.env.JWT_SECRET,
  DB_PASSWORD: process.env.DB_PASSWORD,
} : renderMode ? process.env : dotenv.parse(fs.readFileSync(localEnvPath));
