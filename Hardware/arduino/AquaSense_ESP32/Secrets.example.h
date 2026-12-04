#pragma once

// Enable only on the V2 demo board. Uses HiveMQ Public with signed telemetry only.
// #define AQUASENSE_PUBLIC_MQTT_TEST
// Enable for the dedicated V2 EMQX broker and fill in the EMQX values below.
// #define AQUASENSE_EMQX_MQTT

// Copy to ignored Secrets.h and fill in the credentials for the V2 bench.
namespace Secrets {
constexpr const char* WIFI_SSID = "";
constexpr const char* WIFI_PASSWORD = "";
constexpr const char* V2_BROKER_HOST = ""; // V2 laptop's hotspot address.
constexpr const char* MQTT_USERNAME = "aquasense_v2";
constexpr const char* MQTT_PASSWORD = "";
constexpr const char* MQTT_CA_CERT = "";
constexpr const char* DEVICE_KEY = ""; // Match the V2 backend DEVICE_KEYS entry.
constexpr const char* BACKEND_HTTP_URL = ""; // http://<hotspot-IP>:5102/api/v1
constexpr const char* EMQX_MQTT_USERNAME = "";
constexpr const char* EMQX_MQTT_PASSWORD = "";
constexpr const char* EMQX_DEVICE_KEY = "";
}
