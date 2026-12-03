import net from 'node:net';
import fs from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { parse } from 'dotenv';
import { Aedes } from 'aedes';

const settings = parse(fs.readFileSync(new URL('.env', import.meta.url)));
const users = new Map([
  ['aquasense_v2', settings.DEVICE_PASSWORD],
  ['aquasense_v2_backend', settings.BACKEND_PASSWORD],
]);
if ([...users.values()].some(value => !value || value.length < 32)) throw Error('Missing V2 MQTT credentials');
const telemetry = 'aquasense-v2-telemetry/devices/aquasense-v2-01/telemetry/';
const control = 'aquasense-v2-control/aquasense-v2-01/';
const broker = new Aedes({
  maxClientsIdLength: 96,
  authenticate(client, username, password, done) {
    const expected = Buffer.from(users.get(username) || '');
    const ok = expected.length > 0 && expected.length === password?.length && timingSafeEqual(expected, password);
    if (ok) client.v2Backend = username === 'aquasense_v2_backend';
    done(null, ok);
  },
  authorizePublish(client, packet, done) {
    const topic = packet.topic;
    const allowed = client.v2Backend
      ? [control + 'command', control + 'schedules'].includes(topic)
      : topic.startsWith(telemetry) || topic === control + 'state';
    done(allowed ? null : new Error('Outside V2 topic permissions'));
  },
  authorizeSubscribe(client, sub, done) {
    const allowed = client.v2Backend
      ? [telemetry + '+', control + 'state'].includes(sub.topic)
      : [control + 'command', control + 'schedules'].includes(sub.topic);
    done(null, allowed ? sub : null);
  },
});
await broker.listen();
for (const host of ['127.0.0.1', settings.V2_HOTSPOT_IP].filter(Boolean)) {
  if (!net.isIPv4(host) || (host !== '127.0.0.1' && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))) throw Error('Expected a private hotspot IPv4 address');
  await new Promise((resolve, reject) => {
    net.createServer(broker.handle).once('error', reject).listen(18884, host, resolve);
  });
  console.log('V2 MQTT listening on ' + host + ':18884');
}
