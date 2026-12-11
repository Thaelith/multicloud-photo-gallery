import { createApp } from './app.js';
import { accessTokenVerifier } from './auth.js';
import { runtimeConfig } from './cloud.js';
import { logEvent } from './photos.js';

const { ENTRA_API_ID, ENTRA_FRONTEND_ID, ALLOWED_ORIGINS, PORT = '8080' } = process.env;
if (!ENTRA_API_ID || !ENTRA_FRONTEND_ID || !ALLOWED_ORIGINS)
  throw new Error('Set Entra IDs and origins.');

createApp({
  ...runtimeConfig(),
  origins: ALLOWED_ORIGINS.split(',').map((origin) => new URL(origin.trim()).origin),
  verify: accessTokenVerifier(ENTRA_API_ID, ENTRA_FRONTEND_ID),
}).listen(Number(PORT), '0.0.0.0', () => logEvent('api_listening'));
