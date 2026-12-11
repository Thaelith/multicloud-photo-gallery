import { beforeAll, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { accessTokenVerifier, microsoftKeys } from '../server/auth.js';

const microsoft = 'https://login.microsoftonline.com';
const tenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
const otherTenant = 'eaa613f8-011d-4a18-8ecc-07b4a8983058';
const issuer = microsoft + '/' + tenant + '/v2.0';
const template = microsoft + '/{tenantid}/v2.0';
const api = 'a66c202e-5f4f-4ad2-8704-6a61f13a588e';
const client = '04d4d8a6-c072-478a-b388-ac7292358be9';
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwk: Awaited<ReturnType<typeof exportJWK>>;
beforeAll(async () => {
  keys = await generateKeyPair('RS256');
  jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256' };
});

async function bearer(claims: JWTPayload = {}, privateKey = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    iss: issuer,
    tid: tenant,
    sub: 'opaque-consumer-subject',
    aud: api,
    scp: 'access_as_user',
    azp: client,
    ver: '2.0',
    iat: now,
    exp: now + 900,
    nbf: now,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .sign(privateKey);
  return 'Bearer ' + token;
}

describe('Entra access tokens', () => {
  const verify = accessTokenVerifier(api, client, async () => keys.publicKey);
  it('accepts a personal account issued by the Microsoft consumer tenant', async () => {
    const header = await bearer();
    expect(await verify(header)).toMatch(/^[a-f0-9]{64}$/);
    expect(await verify(header)).toBe(await verify(await bearer()));
  });
  it('rejects different issuers, audiences, clients, times, and signatures', async () => {
    for (const claims of [
      { iss: microsoft + '/' + otherTenant + '/v2.0' },
      { aud: '00000003-0000-0000-c000-000000000000' },
      { aud: client },
      { azp: 'other-client' },
      { exp: 1 },
      { nbf: 4_000_000_000 },
      { ver: '1.0' },
    ]) {
      await expect(verify(await bearer(claims))).rejects.toMatchObject({ status: 401 });
    }
    const foreign = await generateKeyPair('RS256');
    await expect(verify(await bearer({}, foreign.privateKey))).rejects.toMatchObject({
      status: 401,
    });
    await expect(verify()).rejects.toMatchObject({ status: 401 });
  });
  it('requires the gallery delegated scope', async () => {
    for (const scp of [undefined, 'User.Read', 'access_as_user_extended']) {
      await expect(verify(await bearer({ scp }))).rejects.toMatchObject({ status: 403 });
    }
  });
  it('uses tenant-scoped Microsoft signing keys and caches discovery', async () => {
    const mocks = vi.fn(async (url: string) =>
      Response.json(
        url.includes('openid-configuration')
          ? { issuer: template, jwks_uri: microsoft + '/common/discovery/v2.0/keys' }
          : { keys: [{ ...jwk, issuer }] },
      ),
    );
    vi.stubGlobal('fetch', mocks);
    try {
      const verifyRemote = accessTokenVerifier(api, client, microsoftKeys());
      expect(await verifyRemote(await bearer())).toMatch(/^[a-f0-9]{64}$/);
      const differentIssuer = microsoft + '/' + otherTenant + '/v2.0';
      await expect(
        verifyRemote(await bearer({ iss: differentIssuer, tid: otherTenant })),
      ).rejects.toMatchObject({ status: 401 });
      expect(mocks).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
