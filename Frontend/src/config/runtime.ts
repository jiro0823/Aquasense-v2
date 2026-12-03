import endpoints from '../../v2-endpoints.json';

// On HTTPS deployments the V2 reverse proxy serves both API and sockets.
const localDashboard = window.location.protocol === 'http:' &&
  ['127.0.0.1', 'localhost'].includes(window.location.hostname);
export const WEBSOCKET_URL = localDashboard ? endpoints.backendOrigin : window.location.origin;
export const API_BASE_URL = `${WEBSOCKET_URL}/api/v1`;
export const USER_STORAGE_KEY = 'aquasense_v2_user';
export const PROFILE_STORAGE_KEY = 'aquasense_v2_farmerProfile';
export const CSRF_COOKIE_NAME = 'aquasense_v2_csrf';
