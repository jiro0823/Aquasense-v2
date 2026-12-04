import { isIPv4 } from 'node:net';
import { z } from 'zod';
import { renderMode, runtimeEnv, testMode } from './runtimeEnv';

const getEnv = (key: string, fallback?: string): string | undefined => runtimeEnv[key] ?? fallback;

const v2Settings = {
  DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_NAME: 'Aquasense-v2', DB_USER: 'aquasense_v2_app',
  MQTT_BROKER_URL: 'mqtt://127.0.0.1:18884',
  FEEDER_DEVICE_ID: 'aquasense-v2-01',
  MQTT_TOPIC_NAMESPACE: 'aquasense-v2-telemetry', MQTT_CONTROL_TOPIC_NAMESPACE: 'aquasense-v2-control',
  HOST: '127.0.0.1', PORT: '5102',
  AUTH_COOKIE_NAME: 'aquasense_v2_session', ALLOW_UNAUTHENTICATED_DEVICES: 'false',
} as const;

const localDashboardOrigin = 'http://127.0.0.1:3102';
const dashboardOrigin = getEnv('CORS_ORIGIN', localDashboardOrigin)?.trim() || localDashboardOrigin;
const port = Number(renderMode ? getEnv('PORT', '10000') : v2Settings.PORT);
const cloudBrokerUrl = renderMode ? getEnv('MQTT_BROKER_URL')?.trim() : undefined;
const mqttMode = getEnv('MQTT_MODE', 'private')?.trim();
const publicMqttTest = renderMode && mqttMode === 'public-test';
const emqxMqtt = renderMode && mqttMode === 'emqx';
const emqxBrokerUrl = 'mqtts://b1719b4b.ala.asia-southeast1.emqxsl.com:8883';

function isDeployedDashboardOrigin(value: string): boolean {
  try {
    const origin = new URL(value);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
    return origin.origin === value && origin.protocol === 'https:' && !loopback;
  } catch {
    return false;
  }
}

if (dashboardOrigin !== localDashboardOrigin && !isDeployedDashboardOrigin(dashboardOrigin)) {
  throw new Error('CORS_ORIGIN must be the local V2 dashboard origin or its deployed HTTPS origin');
}
if (renderMode && (getEnv('NODE_ENV') !== 'production' || !isDeployedDashboardOrigin(dashboardOrigin) ||
    !Number.isInteger(port) || port < 1 || port > 65535)) {
  throw new Error('Render V2 requires NODE_ENV=production, a deployed HTTPS CORS_ORIGIN, and a valid PORT');
}

const hotspotIp = renderMode ? undefined : getEnv('V2_HOTSPOT_IP')?.trim();
if (hotspotIp && (!isIPv4(hotspotIp) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hotspotIp))) {
  throw new Error('V2_HOTSPOT_IP must be the private IPv4 address of the laptop on the V2 hotspot');
}

if (!testMode && !renderMode) {
  for (const [key, expected] of Object.entries(v2Settings)) {
    if (runtimeEnv[key] !== expected) throw new Error(`Backend/.env requires ${key}=${expected} for AquaSense V2`);
  }
}

function getDatabaseSettings() {
  if (!renderMode) return {
    host: v2Settings.DB_HOST, port: Number(v2Settings.DB_PORT), name: v2Settings.DB_NAME,
    user: v2Settings.DB_USER, password: getEnv('DB_PASSWORD') || '', ssl: false,
  };
  try {
    const url = new URL(getEnv('DATABASE_URL') || '');
    const name = decodeURIComponent(url.pathname.slice(1));
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !/^aquasense[-_]v2(?:[-_]\w+)?$/i.test(name) || !url.hostname ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        !url.username || !url.password || url.hash) {
      throw new Error('Invalid V2 database connection');
    }
    return {
      host: url.hostname, port: Number(url.port || '5432'), name,
      user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      // Render private Postgres hosts use a bare service hostname.
      ssl: url.hostname.includes('.') || url.searchParams.get('sslmode') === 'verify-full',
    };
  } catch {
    throw new Error('DATABASE_URL must point to a dedicated V2 PostgreSQL database named aquasense_v2');
  }
}

if (!testMode && mqttMode !== 'private' && !publicMqttTest && !emqxMqtt) {
  throw new Error('MQTT_MODE must be private, or emqx/public-test on the V2 Render deployment');
}
if (emqxMqtt && cloudBrokerUrl !== emqxBrokerUrl) {
  throw new Error('MQTT_MODE=emqx requires the dedicated AquaSense V2 EMQX TLS endpoint on port 8883');
}
if (publicMqttTest && cloudBrokerUrl !== 'mqtts://broker.hivemq.com:8883') {
  throw new Error('MQTT_MODE=public-test requires MQTT_BROKER_URL=mqtts://broker.hivemq.com:8883');
}
if (cloudBrokerUrl && !publicMqttTest) {
  try {
    const broker = new URL(cloudBrokerUrl);
    if (!['mqtts:', 'wss:'].includes(broker.protocol) || !broker.hostname ||
        broker.username || broker.password || broker.hash ||
        /^(broker\.hivemq\.com|test\.mosquitto\.org)$/i.test(broker.hostname)) {
      throw new Error('Invalid V2 broker');
    }
  } catch {
    throw new Error('MQTT_BROKER_URL must use a private V2 TLS broker and separate credentials');
  }
}

const getOptionalCredential = (key: string): string | undefined => {
  const value = getEnv(key)?.trim();
  if (!value || /^<[^>]+>$|replace-with|changeme|your[-_]/i.test(value)) {
    return undefined;
  }
  return value;
};

export type SmsProvider = 'unisms' | 'semaphore' | 'iprogsms' | 'mensaheko';

/** SMS_PROVIDER picks the gateway: mensaheko (default), iprogsms, semaphore, or unisms. */
const smsProviderRaw = (getEnv('SMS_PROVIDER', 'mensaheko') || 'mensaheko').trim().toLowerCase();
const smsProvider: SmsProvider = smsProviderRaw === 'semaphore'
  ? 'semaphore'
  : smsProviderRaw === 'unisms'
    ? 'unisms'
    : smsProviderRaw === 'iprogsms' || smsProviderRaw === 'iprog'
      ? 'iprogsms'
      : 'mensaheko';

const smsCredentialKey = (provider: SmsProvider): string => {
  if (provider === 'semaphore') return 'SEMAPHORE_API_KEY';
  if (provider === 'iprogsms') {
    // Prefer IPROG_SMS_API_TOKEN; accept IPROG_API_TOKEN as an alias.
    return getOptionalCredential('IPROG_SMS_API_TOKEN') ? 'IPROG_SMS_API_TOKEN' : 'IPROG_API_TOKEN';
  }
  if (provider === 'mensaheko') {
    return getOptionalCredential('MENSAHEKO_API_KEY') ? 'MENSAHEKO_API_KEY' : 'MENSAHE_API_KEY';
  }
  return 'UNISMS_API_SECRET_KEY';
};

const smsSenderKey = (provider: SmsProvider): string | undefined => {
  if (provider === 'semaphore') return 'SEMAPHORE_SENDER_NAME';
  if (provider === 'unisms') return 'UNISMS_SENDER_ID';
  return undefined; // IPROG / MensaheKo use account defaults
};

const iprogNetworkProvider = Math.min(2, Math.max(0, parseInt(getEnv('IPROG_SMS_NETWORK_PROVIDER', '2') || '2', 10) || 2));

const parseDeviceKeys = (raw?: string): Record<string, string> => {
  if (!raw) {
    return {};
  }

  return raw
    .split(',')
    .map((pair) => pair.trim())
    .filter((pair) => pair.length > 0)
    .reduce<Record<string, string>>((acc, pair) => {
      const [deviceId, key] = pair.split(':').map((part) => part.trim());
      if (deviceId && key) {
        acc[deviceId] = key;
      }
      return acc;
    }, {});
};

const nodeEnv = getEnv('NODE_ENV', 'development') || 'development';
// Legacy ingestion and controller tests use these fixture identifiers. Test
// mode has no broker or database connections.
const mqttNamespace = testMode ? 'aquasense' : publicMqttTest ? 'aquasense-v2-public-9c6e4a7b'
  : emqxMqtt ? 'aquasense-v2-emqx-telemetry' : v2Settings.MQTT_TOPIC_NAMESPACE;
const mqttControlNamespace = emqxMqtt ? 'aquasense-v2-emqx-control' : v2Settings.MQTT_CONTROL_TOPIC_NAMESPACE;
const telemetryDeviceId = testMode ? 'esp32-feeder-1' : v2Settings.FEEDER_DEVICE_ID;
const deviceKeys = parseDeviceKeys(getEnv('DEVICE_KEYS'));

if (!testMode && (!renderMode || cloudBrokerUrl)) {
  if (!publicMqttTest && (!getOptionalCredential('MQTT_USERNAME') || !getOptionalCredential('MQTT_PASSWORD'))) {
    throw new Error('Backend/.env requires dedicated V2 MQTT credentials');
  }
  if (Object.keys(deviceKeys).length !== 1 || (deviceKeys[telemetryDeviceId]?.length ?? 0) < 32 ||
      /replace-with|changeme|<[^>]+>/i.test(deviceKeys[telemetryDeviceId])) {
    throw new Error('DEVICE_KEYS must contain only the V2 device and its dedicated 32+ character key');
  }
}

/**
 * Application configuration
 */
export const config = {
  server: {
    nodeEnv,
    port,
    host: renderMode ? '0.0.0.0' : v2Settings.HOST,
    hotspotIp,
  },
  api: {
    version: getEnv('API_VERSION', 'v1') || 'v1',
  },
  logging: {
    level: getEnv('LOG_LEVEL', 'info') || 'info',
  },
  cors: {
    origin: [dashboardOrigin],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Key', 'X-CSRF-Token'],
  },
  database: {
    ...getDatabaseSettings(),
    dialect: (getEnv('DB_DIALECT', 'postgres') as 'postgres') || 'postgres',
  },
  jwt: {
    secret: getEnv('JWT_SECRET') || '',
    expiry: getEnv('JWT_EXPIRY', '24h') || '24h',
  },
  authCookie: {
    name: v2Settings.AUTH_COOKIE_NAME,
    secure: getEnv('AUTH_COOKIE_SECURE', nodeEnv === 'production' ? 'true' : 'false') === 'true',
    sameSite: (getEnv('AUTH_COOKIE_SAMESITE', nodeEnv === 'production' ? 'none' : 'lax') || 'lax') as
      | 'lax'
      | 'strict'
      | 'none',
    maxAgeMs: parseInt(getEnv('AUTH_COOKIE_MAX_AGE_MS', '86400000') || '86400000', 10),
  },
  device: {
    keys: deviceKeys,
    allowUnauthenticatedDevelopment: false,
  },
  sms: {
    provider: smsProvider as SmsProvider,
    // Key and sender of the selected provider. Semaphore's sender name is optional:
    // without it, Semaphore uses the account's default approved sender name.
    // IPROG / MensaheKo do not require a separate sender id in the API request.
    apiSecretKey: getOptionalCredential(smsCredentialKey(smsProvider)),
    senderId: smsSenderKey(smsProvider) ? getOptionalCredential(smsSenderKey(smsProvider) as string) : undefined,
    /** IPROG sms_provider: 0/1/2. Use 2 for broad PH network coverage. */
    iprogNetworkProvider,
    /** Override only if IPROG publishes a different API host. */
    iprogBaseUrl: (getEnv('IPROG_SMS_BASE_URL', 'https://sms.iprogtech.com/api/v1') || 'https://sms.iprogtech.com/api/v1').replace(/\/$/, ''),
    /** MensaheKo external blast endpoint (X-Api-Key). */
    mensahekoBlastUrl: (getEnv('MENSAHEKO_BLAST_URL', 'https://nssimssms.mensaheko.com/api/v1/blast')
      || 'https://nssimssms.mensaheko.com/api/v1/blast').replace(/\/$/, ''),
    /** Up to 3 GSM segments so alert SMS can list every sensor reading. */
    maxMessageLength: parseInt(getEnv('SMS_MAX_MESSAGE_LENGTH', '480') || '480', 10),
    failureThreshold: parseInt(getEnv('SMS_FAILURE_THRESHOLD', '5') || '5', 10),
    circuitCooldownMs: parseInt(getEnv('SMS_CIRCUIT_COOLDOWN_MS', '60000') || '60000', 10),
  },
  mqtt: {
    emqx: emqxMqtt,
    publicTest: publicMqttTest,
    enabled: !renderMode || Boolean(cloudBrokerUrl),
    brokerUrl: cloudBrokerUrl || v2Settings.MQTT_BROKER_URL,
    // Existing protocol flags select signed frames and signed commands on one broker.
    publicTelemetryOnly: !testMode,
    publicCommandsEnabled: !testMode && !publicMqttTest,
    controlTopicNamespace: testMode ? mqttNamespace : mqttControlNamespace,
    topicNamespace: String(mqttNamespace),
    deviceScopedTopics: !testMode,
    controlBrokerUrl: undefined as string | undefined,
    controlUsername: undefined as string | undefined,
    controlPassword: undefined as string | undefined,
    controlCaCertPath: undefined as string | undefined,
    actuatorCommandsEnabled: !publicMqttTest && (!renderMode || Boolean(cloudBrokerUrl)) &&
      getEnv('MQTT_ACTUATOR_COMMANDS_ENABLED', renderMode ? 'false' : 'true') === 'true',
    telemetryDeviceId: String(telemetryDeviceId),
    username: publicMqttTest ? undefined : getOptionalCredential('MQTT_USERNAME'),
    password: publicMqttTest ? undefined : getOptionalCredential('MQTT_PASSWORD'),
    topics: {
      readings: `${mqttNamespace}/devices/${telemetryDeviceId}/telemetry/frame`,
      sensorWildcard: `${mqttNamespace}/devices/${telemetryDeviceId}/telemetry/+`,
      commands: `${mqttControlNamespace}/${telemetryDeviceId}/command`,
      status: `${mqttControlNamespace}/${telemetryDeviceId}/state`,
    },
  },
  feeding: {
    deviceId: telemetryDeviceId,
    timezone: getEnv('FEEDING_TIMEZONE', 'Asia/Manila') || 'Asia/Manila',
  },
  farm: {
    farmerName: getEnv('FARMER_NAME', 'Farmer') || 'Farmer',
    farmName: getEnv('FARM_NAME', 'AquaSense Farm') || 'AquaSense Farm',
    tankName: getEnv('TANK_NAME'),
    recipientPhone: getEnv('FARMER_PHONE'),
  },
};

const configSchema = z.object({
  database: z.object({
    host: z.string().min(1, 'DB_HOST is required'),
    port: z.number().int().min(1).max(65535),
    name: z.string().min(1, 'DB_NAME is required'),
    user: z.string().min(1, 'DB_USER is required'),
    password: z.string().min(1, 'DB_PASSWORD is required'),
    dialect: z.literal('postgres'),
  }),
  jwt: z.object({
    secret: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  }),
  authCookie: z.object({
    name: z.string().min(1, 'AUTH_COOKIE_NAME is required'),
    sameSite: z.enum(['lax', 'strict', 'none']),
    maxAgeMs: z.number().int().min(60000),
  }),
  sms: z.object({
    provider: z.enum(['unisms', 'semaphore', 'iprogsms', 'mensaheko']),
    apiSecretKey: z.string().min(1).optional(),
    senderId: z.string().min(1).optional(),
    iprogNetworkProvider: z.number().int().min(0).max(2),
    iprogBaseUrl: z.string().url(),
    mensahekoBlastUrl: z.string().url(),
    maxMessageLength: z.number().int().min(1).max(480),
    failureThreshold: z.number().int().min(1).max(20),
    circuitCooldownMs: z.number().int().min(1000).max(3600000),
  }),
  mqtt: z.object({
    brokerUrl: z.string().url('MQTT_BROKER_URL must be a valid URL'),
    username: z.string().min(1).optional(),
    password: z.string().min(1).optional(),
    topics: z.object({
      readings: z.string().min(1),
      sensorWildcard: z.string().min(1),
      commands: z.string().min(1),
      status: z.string().min(1),
    }),
    publicTelemetryOnly: z.boolean(),
    publicCommandsEnabled: z.boolean(),
    controlTopicNamespace: z.string().min(1),
    topicNamespace: z.string().min(1),
    deviceScopedTopics: z.boolean(),
    actuatorCommandsEnabled: z.boolean(),
    controlBrokerUrl: z.string().url().optional(),
    controlUsername: z.string().min(1).optional(),
    controlPassword: z.string().min(1).optional(),
    controlCaCertPath: z.string().min(1).optional(),
    telemetryDeviceId: z.string().min(1),
  }),
  feeding: z.object({
    deviceId: z.string().min(1),
    timezone: z.string().min(1),
  }),
});

export const validateConfiguration = (candidate: unknown, environment: string = config.server.nodeEnv): string[] => {
  const issues: string[] = [];
  const validated = configSchema.safeParse(candidate);
  if (!validated.success) issues.push(...validated.error.issues.map((issue) => issue.message));

  const candidateConfig = candidate as typeof config;
  if (candidateConfig.jwt?.secret && /<[^>]+>|replace-with|changeme|your_jwt_secret/i.test(candidateConfig.jwt.secret)) {
    issues.push('JWT_SECRET must not use a placeholder value');
  }
  if (candidateConfig.database?.password && /<[^>]+>|replace-with|changeme|your_database_password|your-local-database-password/i.test(candidateConfig.database.password)) {
    issues.push('DB_PASSWORD must use the actual local database password');
  }

  if (environment === 'production') {
    const productionConfig = candidateConfig;
    if (!productionConfig.jwt?.secret || /change_in_production|replace-with|changeme|your_jwt_secret/i.test(productionConfig.jwt.secret)) {
      issues.push('JWT_SECRET must be a strong non-placeholder secret in production');
    }
    if ((!renderMode || productionConfig.mqtt?.enabled) &&
        (!productionConfig.device?.keys || Object.keys(productionConfig.device.keys).length === 0)) {
      issues.push('DEVICE_KEYS must include registered ESP32 device keys in production');
    }
    if (productionConfig.device?.keys && Object.values(productionConfig.device.keys).some((key) => /replace-with|changeme|your[-_]?device[-_]?key/i.test(key))) {
      issues.push('DEVICE_KEYS must not contain placeholder values in production');
    }
    if (productionConfig.authCookie?.secure !== true || productionConfig.authCookie?.sameSite !== 'none') {
      issues.push('AUTH_COOKIE_SECURE=true and AUTH_COOKIE_SAMESITE=none are required in production');
    }
    if (productionConfig.cors && Array.isArray(productionConfig.cors.origin) &&
        !productionConfig.cors.origin.every(isDeployedDashboardOrigin)) {
      issues.push('CORS_ORIGIN must be the deployed V2 HTTPS origin in production');
    }
  }
  return issues;
};

const configurationIssues = validateConfiguration(config);
if (configurationIssues.length > 0) {
  throw new Error(`Invalid application configuration:\n- ${configurationIssues.join('\n- ')}`);
}
