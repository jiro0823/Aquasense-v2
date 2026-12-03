#pragma once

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
}
