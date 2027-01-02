import { strict as assert } from 'assert'
import { describe, it, beforeEach, afterEach } from 'node:test'
import sinon from 'sinon'
import jwt from 'jsonwebtoken'
import { Response, NextFunction } from 'express'
import { authorizeJWT, buildJwksUri, clearJwksClients, AuthConfiguration, CloudAdapter, Request } from '../../src'
import { getAuthorizedAudience, getJwksClient } from '../../src/auth/jwt-middleware'

describe('authorizeJWT', () => {
  let req: Request
  let res: Partial<Response>
  let next: NextFunction
  let config: AuthConfiguration
  let connections: Map<string, AuthConfiguration>

  beforeEach(() => {
    clearJwksClients()
    req = {
      headers: {},
      method: 'POST',
      user: { aud: 'client-id' }
    }
    res = {
      status: sinon.stub().returnsThis(),
      send: sinon.stub().returnsThis()
    }

    next = sinon.stub() as unknown as NextFunction

    connections = new Map<string, AuthConfiguration>()
    connections.set('test', {
      clientId: 'client-id',
      tenantId: 'tenant-id',
      issuers: ['issuer'],
      authority: 'http://login.microsoftonline.com'
    })

    config = {
      tenantId: 'tenant-id',
      clientId: 'client-id',
      issuers: ['issuer'],
      connections
    }
  })

  afterEach(() => {
    clearJwksClients()
    sinon.restore()
  })

  it('should call next with no error if token is valid', async () => {
    const token = 'valid-token'
    req.headers.authorization = `Bearer ${token}`
    req.user = { aud: config.clientId }

    const decodeStub = sinon.stub(jwt, 'decode').returns({ aud: config.clientId, iss: 'issuer' })

    const verifyStub = sinon.stub(jwt, 'verify').callsFake((token, secretOrPublicKey, options, callback) => {
      if (callback) {
        callback(null, { aud: config.clientId })
      }
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((next as sinon.SinonStub).calledOnce)
    assert((next as sinon.SinonStub).calledWith())

    decodeStub.restore()
    verifyStub.restore()
  })

  it('should authenticate when the configured client ID is one of multiple token audiences', async () => {
    const token = 'valid-token'
    const audiences = ['secondary-audience', config.clientId!]
    req.headers.authorization = ['Bear', 'er ', token].join('')

    const decodeStub = sinon.stub(jwt, 'decode').returns({ aud: audiences })
    const verifyStub = sinon.stub(jwt, 'verify').callsFake((token, secretOrPublicKey, options, callback) => {
      if (callback) {
        callback(null, { aud: audiences })
      }
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((next as sinon.SinonStub).calledOnce)
    assert((res.status as sinon.SinonStub).notCalled)

    decodeStub.restore()
    verifyStub.restore()
  })

  it('should validate the issuer for and preserve the matched connection audience', async () => {
    const token = 'valid-token'
    const alternateConnection: AuthConfiguration = {
      clientId: 'alternate-client-id',
      tenantId: 'alternate-tenant-id',
      issuers: ['alternate-issuer'],
      validateIssuer: true,
      authority: 'http://login.microsoftonline.com'
    }
    config.connections = new Map([
      ['default', connections.get('test')!],
      ['alternate', alternateConnection]
    ])
    const audiences = ['secondary-audience', alternateConnection.clientId!]
    req.headers.authorization = ['Bear', 'er ', token].join('')

    const decodeStub = sinon.stub(jwt, 'decode').returns({ aud: audiences, iss: 'alternate-issuer' })
    const verifyStub = sinon.stub(jwt, 'verify').callsFake((_token, _secretOrPublicKey, options, callback) => {
      assert.deepStrictEqual(options?.audience, [alternateConnection.clientId, 'https://api.botframework.com'])
      if (callback) {
        callback(null, { aud: audiences, iss: 'alternate-issuer' })
      }
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((next as sinon.SinonStub).calledOnce)
    assert((res.status as sinon.SinonStub).notCalled)
    assert.strictEqual(getAuthorizedAudience(req), alternateConnection.clientId)

    decodeStub.restore()
    verifyStub.restore()
  })

  it('should respond with 401 if token is missing', async () => {
    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'authorization header not found' }))
    const nextStub = next as sinon.SinonStub
    assert(nextStub.notCalled)
  })

  it('keeps the default response when used as a unary callback', async () => {
    const handlers = [config, config].map(authorizeJWT)
    await handlers[1](req, res as Response, next)

    assert.equal(authorizeJWT.length, 1)
    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    const sendStub = res.send as sinon.SinonStub
    assert(sendStub.calledOnceWith({ 'jwt-auth-error': 'authorization header not found' }))
  })

  it('hides verification error details when requested', async () => {
    req.headers.authorization = 'Bearer test-token'
    const error = Object.assign(new Error('internal message'), { description: 'internal description' })
    sinon.stub(jwt, 'decode').throws(error)

    await authorizeJWT(config, { hideErrorDetails: true })(req, res as Response, next)

    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'Unauthorized' }))
    const nextStub = next as sinon.SinonStub
    assert(nextStub.notCalled)
  })

  for (const authorization of [undefined, 'Basic test']) {
    it(`hides details for a ${authorization ? 'malformed' : 'missing'} header when requested`, async () => {
      req.headers.authorization = authorization

      await authorizeJWT(config, { hideErrorDetails: true })(req, res as Response, next)

      assert((res.status as sinon.SinonStub).calledOnceWith(401))
      assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'Unauthorized' }))
      const nextStub = next as sinon.SinonStub
      assert(nextStub.notCalled)
    })
  }

  it('rejects an invalid Bot Framework signature even with a caller policy', async () => {
    config.tokenValidation = { allowedCallers: ['trusted-app'] }
    const token = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJjbGllbnQtaWQiLCJpc3MiOiJodHRwczovL2FwaS5ib3RmcmFtZXdvcmsuY29tIn0.signature'
    req.headers.authorization = `Bearer ${token}`

    const decodeStub = sinon.stub(jwt, 'decode').returns({
      aud: config.clientId,
      iss: 'https://api.botframework.com'
    })

    const verifyStub = sinon.stub(jwt, 'verify').callsFake((token, secretOrPublicKey, options, callback) => {
      if (callback) {
        callback(new jwt.JsonWebTokenError('invalid token'), 'stub error')
      }
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'invalid token' }))
    const nextStub = next as sinon.SinonStub
    assert(nextStub.notCalled)

    decodeStub.restore()
    verifyStub.restore()
  })

  it('should respond with 405 if method not allowed', async () => {
    req.method = 'OPTIONS' // Simulate a method that is not allowed

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((res.status as sinon.SinonStub).calledOnceWith(405))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'Method not allowed' }))
    const nextStub = next as sinon.SinonStub
    assert(nextStub.notCalled)
  })

  it('should authenticate when a valid Bearer token is not the first array entry', async () => {
    const token = 'valid-token'
    // Duplicate Authorization headers preserved as an array, Bearer is second.
    req.headers.authorization = ['Basic dXNlcjpwYXNz', `Bearer ${token}`]
    req.user = { aud: config.clientId }

    const decodeStub = sinon.stub(jwt, 'decode').returns({ aud: config.clientId })
    const verifyStub = sinon.stub(jwt, 'verify').callsFake((token, secretOrPublicKey, options, callback) => {
      if (callback) {
        callback(null, { aud: config.clientId })
      }
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((next as sinon.SinonStub).calledOnce)
    assert((next as sinon.SinonStub).calledWith())
    assert((res.status as sinon.SinonStub).notCalled)

    decodeStub.restore()
    verifyStub.restore()
  })

  it('should respond with 401 when an array Authorization header has no valid Bearer entry', async () => {
    req.headers.authorization = ['Basic dXNlcjpwYXNz', 'NotBearer abc']

    await authorizeJWT(config)(req as Request, res as Response, next)

    const nextStub: sinon.SinonStub = next as sinon.SinonStub
    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'invalid authorization header' }))
    assert(nextStub.notCalled)
  })

  it('should respond with 401 and a stable message when a non-Error is thrown', async () => {
    req.headers.authorization = 'Bearer some-token'
    // A thrown value without `.description` or `.message` must not serialize to {}.
    const thrown: any = { kind: 'not-an-error' }
    const decodeStub = sinon.stub(jwt, 'decode').callsFake(() => {
      throw thrown
    })

    await authorizeJWT(config)(req as Request, res as Response, next)

    assert((res.status as sinon.SinonStub).calledOnceWith(401))
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'unauthorized' }))
    assert((next as sinon.SinonStub).notCalled)

    decodeStub.restore()
  })

  it('should evict least-recently-used JWKS clients after the cache size limit is reached', async () => {
    const firstClient = getJwksClient('https://login.microsoftonline.com/tenant-0/discovery/v2.0/keys')
    let secondClient

    for (let i = 1; i < 100; i++) {
      const client = getJwksClient(`https://login.microsoftonline.com/tenant-${i}/discovery/v2.0/keys`)
      if (i === 1) {
        secondClient = client
      }
    }

    assert.strictEqual(getJwksClient('https://login.microsoftonline.com/tenant-0/discovery/v2.0/keys'), firstClient)

    getJwksClient('https://login.microsoftonline.com/tenant-100/discovery/v2.0/keys')
    assert.strictEqual(getJwksClient('https://login.microsoftonline.com/tenant-0/discovery/v2.0/keys'), firstClient)
    assert.notStrictEqual(getJwksClient('https://login.microsoftonline.com/tenant-1/discovery/v2.0/keys'), secondClient)
    assert.notStrictEqual(getJwksClient('https://login.microsoftonline.com/tenant-1/discovery/v2.0/keys'), secondClient)
  })

  describe('buildJwksUri', () => {
    it('should use botframework keys URI for botframework issuer', () => {
      const authConfig: AuthConfiguration = { clientId: 'client-id', tenantId: 'tenant-id' }
      assert.strictEqual(
        buildJwksUri('https://api.botframework.com', authConfig),
        'https://login.botframework.com/v1/.well-known/keys'
      )
    })

    it('should use the gov botframework keys URI for the gov botframework issuer', () => {
      const authConfig: AuthConfiguration = { clientId: 'client-id', tenantId: 'tenant-id' }
      assert.strictEqual(
        buildJwksUri('https://api.botframework.us', authConfig),
        'https://login.botframework.azure.us/v1/.well-known/keys'
      )
    })

    it('should build JWKS URI from authority and tenantId', () => {
      const authConfig: AuthConfiguration = {
        clientId: 'client-id',
        authority: 'https://login.microsoftonline.com',
        tenantId: 'my-tenant'
      }
      assert.strictEqual(
        buildJwksUri('https://sts.windows.net/my-tenant/', authConfig),
        'https://login.microsoftonline.com/my-tenant/discovery/v2.0/keys'
      )
    })

    it('should build JWKS URI when tenant is embedded in authority', () => {
      const authConfig: AuthConfiguration = {
        clientId: 'client-id',
        authority: 'https://login.microsoftonline.com/my-tenant'
      }
      assert.strictEqual(
        buildJwksUri('https://sts.windows.net/my-tenant/', authConfig),
        'https://login.microsoftonline.com/my-tenant/discovery/v2.0/keys'
      )
    })

    it('should not produce a double-tenant URI when tenant is embedded in authority', () => {
      const authConfig: AuthConfiguration = {
        clientId: 'client-id',
        authority: 'https://login.microsoftonline.com/my-tenant',
        tenantId: 'my-tenant'
      }
      const uri = buildJwksUri('https://sts.windows.net/my-tenant/', authConfig)
      assert.strictEqual(uri, 'https://login.microsoftonline.com/my-tenant/discovery/v2.0/keys')
      assert.ok(!uri.includes('my-tenant/my-tenant'), 'URI should not contain double tenant')
    })

    it('should preserve the configured authority route when the issuer claim is missing or malformed', () => {
      const authConfig: AuthConfiguration = {
        clientId: 'client-id',
        tenantId: 'my-tenant',
        authority: 'https://login.microsoftonline.com'
      }
      const missingIssuer = undefined as unknown as string
      const malformedIssuer = { malformed: true } as unknown as string
      assert.strictEqual(
        buildJwksUri(missingIssuer, authConfig),
        'https://login.microsoftonline.com/my-tenant/discovery/v2.0/keys'
      )
      assert.strictEqual(
        buildJwksUri(malformedIssuer, authConfig),
        'https://login.microsoftonline.com/my-tenant/discovery/v2.0/keys'
      )
    })
  })
})

describe('authorizeJWT caller authorization', () => {
  const tenant = '12345678-1234-1234-1234-123456789012'
  const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`
  const connection = { clientId: 'agent', tenantId: tenant }
  const config: AuthConfiguration = {
    ...connection,
    connections: new Map([['agent', connection]]),
    tokenValidation: { allowedCallers: ['Trusted-App'] }
  }
  afterEach(() => {
    clearJwksClients()
    sinon.restore()
  })

  async function check (claims: jwt.JwtPayload, policy = config) {
    const verified = { aud: 'agent', iss: issuer, tid: tenant, ...claims }
    sinon.stub(jwt, 'decode').returns({ ...verified, azp: 'Trusted-App' })
    sinon.stub(jwt, 'verify').callsFake((_token, _key, _options, callback) => {
      callback?.(null, verified)
    })
    const req: Request = { method: 'POST', headers: { authorization: 'Bearer fixture' } }
    const res = { status: sinon.stub().returnsThis(), send: sinon.stub().returnsThis() }
    const next = sinon.stub()
    await authorizeJWT(policy)(req, res as unknown as Response, next)
    return { req, res, next }
  }

  async function assertCallerDenied (claims: jwt.JwtPayload) {
    const { req, res, next } = await check(claims)
    assert(res.status.calledOnceWith(401))
    assert(res.send.calledOnceWith({ 'jwt-auth-error': 'Caller application is not authorized' }))
    assert(next.notCalled)
    assert.equal(req.user, undefined)
  }

  it('accepts a listed v2 caller case-insensitively', async () => {
    const { next } = await check({ azp: 'trusted-app' })
    assert(next.calledOnce)
  })

  it('accepts a listed v1 caller when azp is absent', async () => {
    const { next } = await check({ iss: `https://sts.windows.net/${tenant}/`, appid: 'trusted-app' })
    assert(next.calledOnce)
  })

  it('rejects an unlisted verified caller with the same tenant and audience', async () => {
    await assertCallerDenied({ azp: 'another-app' })
  })

  it('requires a caller claim when the policy is restricted', async () => {
    await assertCallerDenied({})
  })

  it('rejects a null azp even when appid is listed', async () => {
    await assertCallerDenied({ azp: null, appid: 'trusted-app' })
  })

  it('rejects an unlisted azp even when appid is listed', async () => {
    await assertCallerDenied({ azp: 'another-app', appid: 'trusted-app' })
  })

  it('applies the list to first-party Entra tokens', async () => {
    const microsoftTenant = 'd6d49420-f39b-4df7-a1dc-d59a935871db'
    await assertCallerDenied({ iss: `https://login.microsoftonline.com/${microsoftTenant}/v2.0`, tid: microsoftTenant })
  })

  it('checks the issuer for a listed caller even with no validateIssuer setting', async () => {
    const { res, next } = await check({ iss: 'untrusted-issuer', azp: 'trusted-app' })
    assert(res.send.calledOnceWith({ 'jwt-auth-error': 'Issuer mismatch' }))
    assert(next.notCalled)
  })

  it('accepts the canonical v2 issuer for a configured tenant domain', async () => {
    const alias = { ...connection, tenantId: 'contoso.onmicrosoft.com' }
    const discovery = sinon.stub(globalThis, 'fetch').resolves(globalThis.Response.json({ issuer }))
    const { next } = await check({ azp: 'trusted-app' }, {
      ...config, connections: new Map([['agent', alias]])
    })

    assert(discovery.calledOnceWith('https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0/.well-known/openid-configuration'))
    assert(next.calledOnce)
  })

  it('accepts the canonical v1 issuer for a tenant domain in the authority path', async () => {
    const alias = { ...connection, authorityEndpoint: 'https://login.microsoftonline.com/contoso.onmicrosoft.com' }
    const v1Issuer = `https://sts.windows.net/${tenant}/`
    const discovery = sinon.stub(globalThis, 'fetch').resolves(globalThis.Response.json({ issuer: v1Issuer }))
    const { next } = await check({ iss: v1Issuer, appid: 'trusted-app' }, {
      ...config, connections: new Map([['agent', alias]])
    })

    assert(discovery.calledOnceWith('https://login.microsoftonline.com/contoso.onmicrosoft.com/.well-known/openid-configuration'))
    assert(next.calledOnce)
  })

  it('rejects a different tenant even when its caller is listed and the host uses a domain', async () => {
    const alias = { ...connection, tenantId: 'contoso.onmicrosoft.com' }
    const otherTenant = '87654321-4321-4321-4321-210987654321'
    const discovery = sinon.stub(globalThis, 'fetch').resolves(globalThis.Response.json({ issuer }))
    const { res, next } = await check({
      iss: `https://login.microsoftonline.com/${otherTenant}/v2.0`,
      tid: otherTenant,
      azp: 'trusted-app'
    }, { ...config, connections: new Map([['agent', alias]]) })

    assert(discovery.calledOnce)
    assert(res.send.calledOnceWith({ 'jwt-auth-error': 'Issuer mismatch' }))
    assert(next.notCalled)
  })

  it('rejects alias-based issuer validation when discovery is unavailable', async () => {
    const alias = { ...connection, tenantId: 'contoso.onmicrosoft.com' }
    sinon.stub(globalThis, 'fetch').resolves(new globalThis.Response(null, { status: 503 }))
    const { res, next } = await check({ azp: 'trusted-app' }, {
      ...config, connections: new Map([['agent', alias]])
    })

    assert(res.send.calledOnceWith({ 'jwt-auth-error': 'Issuer mismatch' }))
    assert(next.notCalled)
  })

  it('does not resolve a tenant alias omitted from an explicit issuer list', async () => {
    const alias = { ...connection, tenantId: 'contoso.onmicrosoft.com', issuers: ['https://issuer.example'] }
    const discovery = sinon.stub(globalThis, 'fetch')
    const { res, next } = await check({ azp: 'trusted-app' }, {
      ...config, connections: new Map([['agent', alias]])
    })

    assert(discovery.notCalled)
    assert(res.send.calledOnceWith({ 'jwt-auth-error': 'Issuer mismatch' }))
    assert(next.notCalled)
  })

  it('accepts a verified public Bot Framework token without a caller ID', async () => {
    const { next } = await check({ iss: 'https://api.botframework.com' })
    assert(next.calledOnce)
  })

  it('accepts a verified government Bot Framework token without a caller ID', async () => {
    const gov = { ...connection, authority: 'https://login.microsoftonline.us' }
    const { next } = await check({ iss: 'https://api.botframework.us' }, {
      ...config, connections: new Map([['gov', gov]])
    })
    assert(next.calledOnce)
  })

  it('supports an explicit wildcard on a fixed tenant', async () => {
    const { next } = await check({}, { ...config, tokenValidation: { allowedCallers: ['trusted-app', '*'] } })
    assert(next.calledOnce)
  })

  it('allows a fixed tenant to supply an empty list', async () => {
    const { next } = await check({}, { ...config, tokenValidation: { allowedCallers: [] } })
    assert(next.calledOnce)
  })

  it('rejects a named dynamic tenant with no caller policy at startup', () => {
    const connections = new Map([['fixed', connection], ['dynamic', { clientId: 'dynamic', tenantId: 'organizations' }]])
    assert.throws(() => authorizeJWT({ ...connection, connections }), /specific application IDs/)
  })

  it('starts with a fixed inbound audience and a dynamic outbound connection without a client ID', () => {
    const connections = new Map<string, AuthConfiguration>([
      ['fixed', connection],
      ['outbound', { tenantId: 'organizations' }]
    ])
    const connectionsMap = [
      { serviceUrl: 'https://outbound.example', connection: 'outbound' },
      { serviceUrl: '*', connection: 'fixed' }
    ]
    assert.doesNotThrow(() => new CloudAdapter({ ...connection, connections, connectionsMap }))
  })

  it('rejects a wildcard for common in the authority path at startup', () => {
    const dynamic = { ...connection, authority: 'https://login.microsoftonline.com/common' }
    const connections = new Map([['agent', dynamic]])
    assert.throws(() => authorizeJWT({ connections, tokenValidation: { allowedCallers: ['app', '*'] } }), /specific application IDs/)
  })

  it('rejects an empty list on a dynamic tenant at startup', () => {
    const connections = new Map([['agent', { ...connection, tenantId: 'common' }]])
    assert.throws(() => authorizeJWT({ connections, tokenValidation: { allowedCallers: [] } }), /specific application IDs/)
  })

  it('checks newly added connections against the dynamic-tenant requirement', async () => {
    const connections = new Map([['fixed', connection]])
    const middleware = authorizeJWT({ ...connection, connections })
    connections.set('dynamic', { clientId: 'dynamic-agent', tenantId: 'common' })
    sinon.stub(jwt, 'decode').returns({ aud: 'dynamic-agent' })
    const req: Request = { method: 'POST', headers: { authorization: 'Bearer fixture' } }
    const res = { status: sinon.stub().returnsThis(), send: sinon.stub().returnsThis() }
    const next = sinon.stub()

    await middleware(req, res as unknown as Response, next)

    assert(res.status.calledOnceWith(401))
    assert(next.notCalled)
  })

  it('rejects malformed configuration even alongside a wildcard', () => {
    assert.throws(() => authorizeJWT({ ...config, tokenValidation: { allowedCallers: ['*', ' '] } }), /allowedCallers/)
  })
})

describe('authorizeJWT issuer validation', () => {
  let res: Partial<Response>
  let next: NextFunction

  beforeEach(() => {
    res = {
      status: sinon.stub().returnsThis(),
      send: sinon.stub().returnsThis()
    }
    next = sinon.stub() as unknown as NextFunction
  })

  afterEach(() => {
    sinon.restore()
  })

  const makeConfig = (connection: AuthConfiguration): AuthConfiguration => {
    const connections = new Map<string, AuthConfiguration>([['default', connection]])
    return { clientId: connection.clientId, tenantId: connection.tenantId, connections }
  }

  // Drives authorizeJWT with a decoded token whose `aud` matches the connection, whose `iss` is
  // the provided value and whose `tid` is the optional provided value. jwt.verify is stubbed to
  // succeed so the only gates exercised are the issuer allow-list and tenant-binding checks.
  const run = async (connection: AuthConfiguration, iss: unknown, tid?: unknown) => {
    const effectiveConnection = { validateIssuer: true, ...connection }
    const config = makeConfig(effectiveConnection)
    const req = { headers: { authorization: 'Bearer token' }, method: 'POST', user: {} } as unknown as Request
    sinon.stub(jwt, 'decode').returns({ aud: effectiveConnection.clientId, iss, tid } as unknown as Record<string, unknown>)
    sinon.stub(jwt, 'verify').callsFake((_t, _k, _o, cb) => {
      if (typeof cb === 'function') {
        cb(null, { aud: effectiveConnection.clientId, iss, tid })
      }
    })
    await authorizeJWT(config)(req, res as Response, next)
    return req
  }

  const assertRejected = () => {
    assert((res.status as sinon.SinonStub).calledOnceWith(401), 'expected 401')
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'Issuer mismatch' }), 'expected issuer mismatch body')
    assert((next as sinon.SinonStub).notCalled, 'next should not be called')
  }

  const assertAccepted = (req: Request) => {
    assert((next as sinon.SinonStub).calledOnce, 'next should be called once')
    assert((res.status as sinon.SinonStub).notCalled, 'status should not be set on success')
    assert.ok(req.user, 'req.user should be populated')
  }

  it('does not validate the issuer unless explicitly enabled', async () => {
    const req = await run(
      {
        clientId: 'client-id',
        tenantId: 'home-tenant',
        issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'],
        validateIssuer: false
      },
      'https://unrelated.example.com/token'
    )
    assertAccepted(req)
  })

  it('rejects a signature-valid token from an unrelated tenant (cross-tenant bypass)', async () => {
    await run(
      {
        clientId: 'client-id',
        tenantId: 'home-tenant',
        issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'],
        authority: 'https://login.microsoftonline.com'
      },
      'https://login.microsoftonline.com/attacker-tenant/v2.0'
    )
    assertRejected()
  })

  it('rejects a token with a missing issuer claim', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'home-tenant', issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'] },
      undefined
    )
    assertRejected()
  })

  it('rejects a token with a non-string issuer claim', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'home-tenant', issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'] },
      { evil: true }
    )
    assertRejected()
  })

  it('accepts a token whose issuer matches the configured connection issuer', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'home-tenant', issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'] },
      'https://login.microsoftonline.com/home-tenant/v2.0'
    )
    assertAccepted(req)
  })

  it('accepts the Bot Framework channel issuer (api.botframework.com)', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'home-tenant', issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'] },
      'https://api.botframework.com'
    )
    assertAccepted(req)
  })

  it('accepts a well-known Microsoft first-party tenant issuer not present in configured issuers', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'home-tenant', issuers: ['https://login.microsoftonline.com/home-tenant/v2.0'] },
      'https://sts.windows.net/f8cdef31-a31e-4b4a-93e4-5f571e91255a/',
      'f8cdef31-a31e-4b4a-93e4-5f571e91255a'
    )
    assertAccepted(req)
  })

  it('matches issuers case-insensitively (tolerates tenant GUID casing)', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'My-Tenant', issuers: ['https://STS.windows.net/My-Tenant/'] },
      'https://sts.windows.net/my-tenant/'
    )
    assertAccepted(req)
  })

  it('falls back to tenant-scoped defaults when the matched connection has no configured issuers', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'my-tenant', authority: 'https://login.microsoftonline.com' },
      'https://login.microsoftonline.com/my-tenant/v2.0'
    )
    assertAccepted(req)
  })

  it('rejects a public-tenant token when the connection has no issuers and a different tenant', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'my-tenant', authority: 'https://login.microsoftonline.com' },
      'https://login.microsoftonline.com/other-tenant/v2.0'
    )
    assertRejected()
  })

  it('accepts the government Bot Framework issuer when authority is a gov endpoint', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'gov-tenant', authority: 'https://login.microsoftonline.us' },
      'https://api.botframework.us'
    )
    assertAccepted(req)
  })

  it('rejects the public Bot Framework issuer for a gov connection with no configured issuers', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'gov-tenant', authority: 'https://login.microsoftonline.us' },
      'https://api.botframework.com'
    )
    assertRejected()
  })
})

describe('authorizeJWT tenant binding (signing key issuer validation)', () => {
  let res: Partial<Response>
  let next: NextFunction

  beforeEach(() => {
    res = {
      status: sinon.stub().returnsThis(),
      send: sinon.stub().returnsThis()
    }
    next = sinon.stub() as unknown as NextFunction
  })

  afterEach(() => {
    sinon.restore()
  })

  const TENANT_A = '11111111-1111-1111-1111-111111111111'
  const TENANT_B = '22222222-2222-2222-2222-222222222222'

  const makeConfig = (connection: AuthConfiguration): AuthConfiguration => {
    const connections = new Map<string, AuthConfiguration>([['default', connection]])
    return { clientId: connection.clientId, tenantId: connection.tenantId, connections }
  }

  const run = async (
    connection: AuthConfiguration,
    iss: unknown,
    tid: unknown,
    verifiedIss: unknown = iss,
    verifiedTid: unknown = tid
  ) => {
    const config = makeConfig(connection)
    const req = { headers: { authorization: 'Bearer token' }, method: 'POST', user: {} } as unknown as Request
    sinon.stub(jwt, 'decode').returns({ aud: connection.clientId, iss, tid } as unknown as Record<string, unknown>)
    sinon.stub(jwt, 'verify').callsFake((_t, _k, _o, cb) => {
      if (typeof cb === 'function') {
        cb(null, { aud: connection.clientId, iss: verifiedIss, tid: verifiedTid })
      }
    })
    await authorizeJWT(config)(req, res as Response, next)
    return req
  }

  const assertTenantRejected = () => {
    assert((res.status as sinon.SinonStub).calledOnceWith(401), 'expected 401')
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': 'Tenant mismatch' }), 'expected tenant mismatch body')
    assert((next as sinon.SinonStub).notCalled, 'next should not be called')
  }

  const assertAccepted = (req: Request) => {
    assert((next as sinon.SinonStub).calledOnce, 'next should be called once')
    assert((res.status as sinon.SinonStub).notCalled, 'status should not be set on success')
    assert.ok(req.user, 'req.user should be populated')
  }

  it('rejects a token whose tid claim does not match the issuer tenant (v2 issuer)', async () => {
    await run(
      { clientId: 'client-id', tenantId: TENANT_A, issuers: [`https://login.microsoftonline.com/${TENANT_A}/v2.0`] },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      TENANT_B
    )
    assertTenantRejected()
  })

  it('rejects a token whose tid claim does not match the issuer tenant (v1 issuer)', async () => {
    await run(
      { clientId: 'client-id', tenantId: TENANT_A, issuers: [`https://sts.windows.net/${TENANT_A}/`] },
      `https://sts.windows.net/${TENANT_A}/`,
      TENANT_B
    )
    assertTenantRejected()
  })

  it('accepts an Entra token that is missing the tid claim', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A, issuers: [`https://login.microsoftonline.com/${TENANT_A}/v2.0`] },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      undefined
    )
    assertAccepted(req)
  })

  it('accepts an Entra token whose tid claim is not a string', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      42
    )
    assertAccepted(req)
  })

  it('validates the signed payload rather than the unverified decoded claims', async () => {
    await run(
      { clientId: 'client-id', tenantId: TENANT_A },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      TENANT_A,
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      TENANT_B
    )
    assertTenantRejected()
  })

  it('accepts a token whose tid matches the issuer tenant (case-insensitive)', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A, issuers: [`https://login.microsoftonline.com/${TENANT_A}/v2.0`] },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
      TENANT_A.toUpperCase()
    )
    assertAccepted(req)
  })

  it('does not bind alias-based issuers (non-GUID tenant segment) to the tid claim', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'contoso', issuers: ['https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0'] },
      'https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0',
      TENANT_A
    )
    assertAccepted(req)
  })

  it('does not bind a v1 issuer without its canonical trailing slash', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A },
      `https://sts.windows.net/${TENANT_A}`,
      TENANT_B
    )
    assertAccepted(req)
  })

  it('does not bind a v2 issuer with a noncanonical trailing slash', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A },
      `https://login.microsoftonline.com/${TENANT_A}/v2.0/`,
      TENANT_B
    )
    assertAccepted(req)
  })

  it('does not bind a v2 issuer with noncanonical path casing', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A },
      `https://login.microsoftonline.com/${TENANT_A}/V2.0`,
      TENANT_B
    )
    assertAccepted(req)
  })

  it('does not bind the Azure Bot Service issuer (no tid claim) to a tenant', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: TENANT_A, issuers: [`https://login.microsoftonline.com/${TENANT_A}/v2.0`] },
      'https://api.botframework.com',
      undefined
    )
    assertAccepted(req)
  })
})

describe('authorizeJWT multi-tenant (blueprint) issuer validation', () => {
  let res: Partial<Response>
  let next: NextFunction

  beforeEach(() => {
    res = {
      status: sinon.stub().returnsThis(),
      send: sinon.stub().returnsThis()
    }
    next = sinon.stub() as unknown as NextFunction
  })

  afterEach(() => {
    sinon.restore()
  })

  const CALLER_TENANT = '33333333-3333-3333-3333-333333333333'
  const OTHER_TENANT = '44444444-4444-4444-4444-444444444444'

  const makeConfig = (connection: AuthConfiguration): AuthConfiguration => {
    const connections = new Map<string, AuthConfiguration>([['default', connection]])
    return { clientId: connection.clientId, tenantId: connection.tenantId, connections }
  }

  const run = async (connection: AuthConfiguration, iss: unknown, tid: unknown) => {
    const effectiveConnection = { validateIssuer: true, ...connection }
    const config = makeConfig(effectiveConnection)
    config.tokenValidation = { allowedCallers: ['blueprint-caller'] }
    const req = { headers: { authorization: 'Bearer token' }, method: 'POST', user: {} } as unknown as Request
    sinon.stub(jwt, 'decode').returns({ aud: effectiveConnection.clientId, iss, tid } as unknown as Record<string, unknown>)
    sinon.stub(jwt, 'verify').callsFake((_t, _k, _o, cb) => {
      if (typeof cb === 'function') {
        cb(null, { aud: effectiveConnection.clientId, iss, tid, azp: 'blueprint-caller' })
      }
    })
    await authorizeJWT(config)(req, res as Response, next)
    return req
  }

  const assertRejectedWith = (body: string) => {
    assert((res.status as sinon.SinonStub).calledOnceWith(401), 'expected 401')
    assert((res.send as sinon.SinonStub).calledOnceWith({ 'jwt-auth-error': body }), `expected body ${body}`)
    assert((next as sinon.SinonStub).notCalled, 'next should not be called')
  }

  const assertAccepted = (req: Request) => {
    assert((next as sinon.SinonStub).calledOnce, 'next should be called once')
    assert((res.status as sinon.SinonStub).notCalled, 'status should not be set on success')
    assert.ok(req.user, 'req.user should be populated')
  }

  it('accepts an arbitrary consented tenant issuer when authority is /common', async () => {
    const req = await run(
      { clientId: 'client-id', authority: 'https://login.microsoftonline.com/common' },
      `https://login.microsoftonline.com/${CALLER_TENANT}/v2.0`,
      CALLER_TENANT
    )
    assertAccepted(req)
  })

  it('accepts an arbitrary consented tenant issuer when tenantId is "organizations"', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'organizations', authority: 'https://login.microsoftonline.com' },
      `https://login.microsoftonline.com/${CALLER_TENANT}/v2.0`,
      CALLER_TENANT
    )
    assertAccepted(req)
  })

  it('still enforces the tid binding for an accepted multi-tenant issuer', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'common' },
      `https://login.microsoftonline.com/${CALLER_TENANT}/v2.0`,
      OTHER_TENANT
    )
    assertRejectedWith('Tenant mismatch')
  })

  it('rejects a non-Entra issuer even in multi-tenant mode', async () => {
    await run(
      { clientId: 'client-id', tenantId: 'common' },
      'https://evil.example.com/token',
      CALLER_TENANT
    )
    assertRejectedWith('Issuer mismatch')
  })

  it('still accepts the Azure Bot Service channel issuer in multi-tenant mode', async () => {
    const req = await run(
      { clientId: 'client-id', tenantId: 'common' },
      'https://api.botframework.com',
      undefined
    )
    assertAccepted(req)
  })

  it('enforces cloud affinity: a public-cloud /common agent rejects a gov-cloud issuer', async () => {
    await run(
      { clientId: 'client-id', authority: 'https://login.microsoftonline.com/common' },
      `https://login.microsoftonline.us/${CALLER_TENANT}/v2.0`,
      CALLER_TENANT
    )
    assertRejectedWith('Issuer mismatch')
  })

  it('enforces cloud affinity: a gov-cloud /common agent accepts a gov-cloud issuer', async () => {
    const req = await run(
      { clientId: 'client-id', authority: 'https://login.microsoftonline.us/common' },
      `https://login.microsoftonline.us/${CALLER_TENANT}/v2.0`,
      CALLER_TENANT
    )
    assertAccepted(req)
  })

  it('enforces cloud affinity: a gov-cloud /common agent rejects a public-cloud issuer', async () => {
    await run(
      { clientId: 'client-id', authority: 'https://login.microsoftonline.us/common' },
      `https://login.microsoftonline.com/${CALLER_TENANT}/v2.0`,
      CALLER_TENANT
    )
    assertRejectedWith('Issuer mismatch')
  })

  it('does not weaken single-tenant agents: a concrete-tenant agent still rejects another tenant', async () => {
    await run(
      {
        clientId: 'client-id',
        tenantId: CALLER_TENANT,
        issuers: [`https://login.microsoftonline.com/${CALLER_TENANT}/v2.0`],
        authority: 'https://login.microsoftonline.com'
      },
      `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
      OTHER_TENANT
    )
    assertRejectedWith('Issuer mismatch')
  })
})
