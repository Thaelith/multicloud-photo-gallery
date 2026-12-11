import { createHash } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, jwtVerify, type JWK, type JWTVerifyGetKey } from 'jose';
import { HttpError } from './photos.js';

const microsoft = 'https://login.microsoftonline.com';
const issuerTemplate = microsoft + '/{tenantid}/v2.0';
const tenantId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
type IssuerKey = JWK & { issuer?: string };

export function microsoftKeys(): JWTVerifyGetKey {
  let cache: { expires: number; keys: IssuerKey[] } | undefined;
  let refresh: Promise<{ expires: number; keys: IssuerKey[] }> | undefined;

  async function loadKeys() {
    const metadata = await fetch(microsoft + '/common/v2.0/.well-known/openid-configuration', {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!metadata.ok) throw new Error('Microsoft discovery unavailable');
    const { issuer, jwks_uri: uri } = await metadata.json();
    if (
      issuer !== issuerTemplate ||
      typeof uri !== 'string' ||
      new URL(uri).origin !== microsoft ||
      new URL(uri).username ||
      new URL(uri).password
    ) {
      throw new Error('Unexpected Microsoft discovery response');
    }
    const response = await fetch(uri, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Microsoft signing keys unavailable');
    const { keys } = await response.json();
    if (!Array.isArray(keys)) throw new Error('Invalid Microsoft keys response');
    return { keys: keys as IssuerKey[], expires: Date.now() + 300_000 };
  }

  return async (header, token) => {
    if (!cache || cache.expires <= Date.now()) {
      refresh ??= loadKeys().finally(() => {
        refresh = undefined;
      });
      cache = await refresh;
    }
    const { iss } = decodeJwt(
      token.payload ? [token.protected, token.payload, token.signature].join('.') : '',
    );
    const keys = cache.keys.filter((key) => key.issuer === issuerTemplate || key.issuer === iss);
    return createLocalJWKSet({ keys })(header, token);
  };
}

export function accessTokenVerifier(audience: string, clientId: string, keys = microsoftKeys()) {
  return async (authorization?: string) => {
    const token = authorization?.match(/^Bearer ([\w.-]+)$/i)?.[1];
    if (!token) throw new HttpError(401, 'Sign in to continue.');
    try {
      const { tid } = decodeJwt(token);
      if (typeof tid !== 'string' || !tenantId.test(tid)) throw new Error('Invalid tenant');
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        audience,
        issuer: issuerTemplate.replace('{tenantid}', tid),
        requiredClaims: ['exp', 'nbf', 'iat', 'sub', 'tid', 'ver', 'azp'],
        clockTolerance: 5,
      });
      if (
        payload.aud !== audience ||
        payload.ver !== '2.0' ||
        payload.azp !== clientId ||
        !payload.sub ||
        payload.tid !== tid ||
        typeof payload.iat !== 'number' ||
        payload.iat > Date.now() / 1000 + 5
      ) {
        throw new Error('Invalid token claims');
      }
      if (typeof payload.scp !== 'string' || !payload.scp.split(' ').includes('access_as_user')) {
        throw new HttpError(403, 'This account has not granted gallery access.');
      }
      return createHash('sha256')
        .update(JSON.stringify([payload.iss, payload.sub]))
        .digest('hex');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(401, 'Your session is invalid or expired. Sign in again.');
    }
  };
}
