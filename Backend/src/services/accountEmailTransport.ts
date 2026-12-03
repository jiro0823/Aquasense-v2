import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { parse } from 'dotenv';
import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';

const testMode = process.env.NODE_ENV === 'test';
const settings = testMode ? {} : parse(readFileSync(path.resolve(__dirname, '../../.env')));

export class AccountEmailUnavailableError extends Error {}

function getEmailSettings(): { origin: string; user: string; password: string } {
  if (settings.ACCOUNT_EMAIL_MODE?.trim() !== 'gmail-smtp') {
    throw new AccountEmailUnavailableError('Account email is disabled. Configure account email delivery first.');
  }

  let origin: URL;
  try {
    origin = new URL(settings.ACCOUNT_EMAIL_ORIGIN?.trim() || '');
  } catch {
    throw new AccountEmailUnavailableError('Configure a valid account email link origin.');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  const production = settings.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';
  const localDemo = loopback && !production;
  if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
      (production && loopback) ||
      (origin.protocol !== 'https:' && !(localDemo && origin.protocol === 'http:'))) {
    throw new AccountEmailUnavailableError('Account email links require a reachable HTTPS origin or a loopback origin for a local demo.');
  }
  if (!localDemo && origin.origin !== settings.CORS_ORIGIN?.trim()) {
    throw new AccountEmailUnavailableError('The V2 account email origin must match the deployed dashboard CORS_ORIGIN.');
  }

  const user = settings.GMAIL_SMTP_USER?.trim().toLowerCase();
  const password = settings.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (user !== 'aquasense.notifications@gmail.com' || !password || !/^[a-z]{16}$/i.test(password)) {
    throw new AccountEmailUnavailableError('Configure the AquaSense V2 Gmail sender and its Google App Password.');
  }
  return { origin: origin.origin, user, password };
}

export function assertAccountEmailConfigured(): void {
  getEmailSettings();
}

export function getAccountEmailOrigin(): string {
  return getEmailSettings().origin;
}

function gmailTransport(email: ReturnType<typeof getEmailSettings>) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: email.user, pass: email.password },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

type SmtpFailure = { code?: string; responseCode?: number; command?: string };

function describeFailure(error: unknown): SmtpFailure {
  if (!(error instanceof Error)) return {};
  const failure = error as Error & SmtpFailure;
  return {
    code: /^(EAUTH|ECONNECTION|ETIMEDOUT|ESOCKET|EDNS|EENVELOPE|EMESSAGE|ESTREAM)$/.test(failure.code ?? '')
      ? failure.code : undefined,
    responseCode: Number.isInteger(failure.responseCode) ? failure.responseCode : undefined,
    command: failure.command === 'CONN' ? 'CONN' : undefined,
  };
}

export async function verifyAccountEmailSmtp(): Promise<void> {
  const transport = gmailTransport(getEmailSettings());
  try {
    await transport.verify();
  } catch (error) {
    const failure = describeFailure(error);
    logger.warn('Gmail SMTP verification failed', failure);
    throw accountEmailError(failure);
  }
}

function accountEmailError(failure: SmtpFailure): AccountEmailUnavailableError {
  if (failure.code === 'EAUTH' || failure.responseCode === 535) {
    return new AccountEmailUnavailableError('Gmail rejected the SMTP credentials. Check the V2 sender and Google App Password.');
  }
  return new AccountEmailUnavailableError('Gmail could not send the account email. Try again later.');
}

export async function sendAccountEmail(to: string, message: { subject: string; text: string; html: string }): Promise<void> {
  const email = getEmailSettings();
  const transport = gmailTransport(email);
  const mail = {
    ...message,
    from: { name: 'AquaSense V2', address: email.user },
    to: [{ address: to, name: '' }],
    messageId: `<${randomUUID()}@gmail.com>`,
  };

  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await transport.sendMail(mail);
      if (!result.accepted.some(address => String(address).toLowerCase() === to.toLowerCase())) {
        throw new AccountEmailUnavailableError('Gmail did not accept the account email recipient.');
      }
      return;
    } catch (error) {
      if (error instanceof AccountEmailUnavailableError) throw error;
      const failure = describeFailure(error);
      // A clear temporary rejection or pre-connection failure is safe to retry.
      // A disconnect after the message body may mean Gmail already accepted it.
      const temporaryRejection = failure.responseCode !== undefined && failure.responseCode >= 400 && failure.responseCode < 500;
      const connectionFailure = failure.code === 'EDNS' || (failure.command === 'CONN' &&
        ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET'].includes(failure.code ?? ''));
      if (attempt >= 1 || !(temporaryRejection || connectionFailure)) {
        logger.warn('Gmail did not confirm account email submission', failure);
        throw accountEmailError(failure);
      }
      await delay(750);
    }
  }
}
