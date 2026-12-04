import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { config, validateConfiguration } from '../config/config';

test('configuration requires a strong JWT secret', () => {
  const missing = validateConfiguration({ ...config, jwt: { ...config.jwt, secret: '' } }, 'development');
  assert.ok(missing.some((issue) => issue.includes('JWT_SECRET')));

  const short = validateConfiguration({ ...config, jwt: { ...config.jwt, secret: 'too-short' } }, 'development');
  assert.ok(short.some((issue) => issue.includes('32 characters')));

  const valid = validateConfiguration({ ...config, jwt: { ...config.jwt, secret: 'a'.repeat(48) } }, 'development');
  assert.equal(valid.some((issue) => issue.includes('JWT_SECRET')), false);
});

test('UniSMS credentials are optional and missing values do not invalidate core configuration', () => {
  const issues = validateConfiguration({
    ...config,
    jwt: { ...config.jwt, secret: 'a'.repeat(48) },
    sms: { ...config.sms, apiSecretKey: undefined, senderId: undefined },
  }, 'development');
  assert.equal(issues.some((issue) => issue.includes('UNISMS_API_SECRET_KEY')), false);
});

test('database credentials cannot remain template placeholders', () => {
  const issues = validateConfiguration({
    ...config,
    jwt: { ...config.jwt, secret: 'a'.repeat(48) },
    database: { ...config.database, password: '<your-local-database-password>' },
  }, 'development');
  assert.ok(issues.some((issue) => issue.includes('DB_PASSWORD')));
});

test('production authentication configuration remains strict without exposing secret values', () => {
  const secret = 'super-secret-value-that-must-not-be-reported';
  const issues = validateConfiguration({
    ...config,
    jwt: { ...config.jwt, secret },
    device: { ...config.device, keys: {} },
  }, 'production');
  assert.ok(issues.some((issue) => issue.includes('DEVICE_KEYS')));
  assert.equal(issues.some((issue) => issue.includes(secret)), false);
});

test('production accepts the deployed dashboard HTTPS origin and rejects loopback origins', () => {
  const candidate = (origin: string) => ({ ...config, cors: { ...config.cors, origin: [origin] } });
  const hasCorsError = (origin: string) => validateConfiguration(candidate(origin), 'production')
    .some(issue => issue.includes('CORS_ORIGIN'));
  assert.equal(hasCorsError('https://v2.example.test'), false);
  assert.equal(hasCorsError('http://127.0.0.1:3102'), true);
  assert.equal(hasCorsError('https://localhost'), true);
});

test('Render MQTT isolates the HiveMQ demo from the authenticated EMQX deployment', () => {
  const publicBroker = 'mqtts://broker.hivemq.com:8883';
  const emqxBroker = 'mqtts://b1719b4b.ala.asia-southeast1.emqxsl.com:8883';
  const run = (mode: string, brokerUrl: string, deviceKeys = `aquasense-v2-01:${'a'.repeat(48)}`, username = 'test-backend',
    deploymentEnv: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', `
      const { config } = require('./src/config/config');
      const mqtt = config.mqtt;
      console.log(JSON.stringify({ enabled: mqtt.enabled, emqx: mqtt.emqx, publicTest: mqtt.publicTest,
        remoteControl: mqtt.actuatorCommandsEnabled, brokerAuth: Boolean(mqtt.username && mqtt.password),
        topic: mqtt.topics.readings, control: mqtt.controlTopicNamespace }));
    `], { encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'production', V2_DEPLOYMENT: 'render', PORT: '10000',
      CORS_ORIGIN: 'https://v2.example.test', DATABASE_URL: 'postgres://v2:test@v2-database/aquasense_v2',
      JWT_SECRET: 'a'.repeat(48), DEVICE_KEYS: deviceKeys, MQTT_MODE: mode, MQTT_BROKER_URL: brokerUrl,
      MQTT_USERNAME: username, MQTT_PASSWORD: 'test-password', MQTT_ACTUATOR_COMMANDS_ENABLED: 'true',
      ...deploymentEnv,
    } });

  const publicTest = run('public-test', publicBroker);
  assert.equal(publicTest.status, 0, publicTest.stderr);
  assert.deepEqual(JSON.parse(publicTest.stdout), {
    enabled: true, emqx: false, publicTest: true, remoteControl: false, brokerAuth: false,
    topic: 'aquasense-v2-public-9c6e4a7b/devices/aquasense-v2-01/telemetry/frame',
    control: 'aquasense-v2-control',
  });
  assert.match(run('private', publicBroker).stderr, /private V2 TLS broker/);
  assert.match(run('public-test', 'mqtt://broker.hivemq.com:1883').stderr, /requires MQTT_BROKER_URL/);
  assert.match(run('public-test', publicBroker, '').stderr, /DEVICE_KEYS must contain only the V2 device/);

  const emqx = run('emqx', emqxBroker);
  assert.equal(emqx.status, 0, emqx.stderr);
  assert.deepEqual(JSON.parse(emqx.stdout), {
    enabled: true, emqx: true, publicTest: false, remoteControl: true, brokerAuth: true,
    topic: 'aquasense-v2-emqx-telemetry/devices/aquasense-v2-01/telemetry/frame',
    control: 'aquasense-v2-emqx-control',
  });
  assert.match(run('emqx', publicBroker).stderr, /dedicated AquaSense V2 EMQX TLS endpoint/);
  assert.match(run('emqx', emqxBroker, undefined, '').stderr, /requires dedicated V2 MQTT credentials/);
  const detectedRender = run('emqx', emqxBroker, undefined, undefined, { RENDER: 'true', V2_DEPLOYMENT: '' });
  assert.equal(detectedRender.status, 0, detectedRender.stderr);
  assert.deepEqual(JSON.parse(detectedRender.stdout), JSON.parse(emqx.stdout));
});
