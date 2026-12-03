const fs = require('node:fs');
const path = require('node:path');
const { networkInterfaces } = require('node:os');
const mqtt = require('../Backend/node_modules/mqtt');
const { parse } = require('../Broker/node_modules/dotenv');
const settings = parse(fs.readFileSync(path.join(__dirname, '../Broker/.env')));
const localAddresses = Object.values(networkInterfaces()).flat().map(({ address }) => address);
const hosts = ['127.0.0.1'];
if (settings.V2_HOTSPOT_IP && !process.argv.includes('--loopback-only')) hosts.push(settings.V2_HOTSPOT_IP);
if (!hosts.every(host => localAddresses.includes(host))) process.exit(1);

async function probe(host) {
  const client = await mqtt.connectAsync('mqtt://' + host + ':18884', {
    username: 'aquasense_v2_backend', password: settings.BACKEND_PASSWORD,
    reconnectPeriod: 0, connectTimeout: 1000,
  });
  await client.endAsync();
}
const timer = setTimeout(() => process.exit(1), 2000);
Promise.all(hosts.map(probe)).then(() => clearTimeout(timer), () => process.exit(1));
