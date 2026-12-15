// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { strict as assert } from 'assert'
import { createRequire } from 'node:module'
import { afterEach, describe, it } from 'node:test'
import sinon from 'sinon'
import { Activity, ActivityTypes, ConversationParameters, ConversationReference, DeliveryModes } from '@microsoft/agents-activity'
import {
  AuthConfiguration,
  CloudAdapter,
  CloudAdapterOptions,
  MsalConnectionManager,
  OutboundUrlPolicy,
  OutboundHostValidator,
  Request,
  TurnContext,
  UserTokenClient
} from '../../../src'
import {
  createConfigurationContext,
  preloadConfigurationSources,
  resetConfigurationSourcesForTest
} from '../../../src/configuration/configuration'
import { ConnectorClient } from '../../../src/connector-client/connectorClient'
import { Errors } from '../../../src/errorHelper'
import { Response } from 'express'
import { JwtPayload } from 'jsonwebtoken'

/**
 * Tests for the CloudAdapter options surface ported from Agents-for-net PR #838:
 *   - `validateServiceUrl` (origin comparison between `serviceurl` claim and Activity.serviceUrl)
 *   - `emitStackTrace` (default onTurnError stack-trace toggle)
 *   - Logging the invalid-activity payload on 400 BadRequest
 *   - Env-var fallback
 */
describe('CloudAdapter options (PR #838 parity)', () => {
  const authentication: AuthConfiguration = {
    tenantId: 'tenantId',
    clientId: 'clientId',
    clientSecret: 'clientSecret',
    issuers: ['issuers']
  }

  // --- Test scaffolding ----------------------------------------------------

  function buildAdapter (options?: CloudAdapterOptions, outboundHostValidator?: OutboundUrlPolicy) {
    const mockConnectorClient = sinon.createStubInstance(ConnectorClient)
    const mockConnectionManager = sinon.createStubInstance(MsalConnectionManager)
    const mockUserTokenClient = sinon.createStubInstance(UserTokenClient)

    const adapter = new CloudAdapter(authentication, undefined, undefined, options, outboundHostValidator)
    const adapterAny = adapter as any
    adapterAny.connectionManager = mockConnectionManager
    sinon.stub(adapterAny, 'createConnectorClient').returns(mockConnectorClient)
    sinon.stub(adapterAny, 'createUserTokenClient').returns(mockUserTokenClient)
    sinon.stub(adapterAny, 'createConnectorClientWithIdentity').returns(mockConnectorClient)
    return adapter
  }

  function getResolvedOptions (
    adapter: CloudAdapter
  ): Required<Pick<CloudAdapterOptions, 'emitStackTrace' | 'validateServiceUrl'>> {
    const adapterAny = adapter as any
    return adapterAny._options
  }

  function buildRes (): Partial<Response> {
    return {
      headersSent: false,
      writableEnded: false,
      status: sinon.stub().returnsThis() as any,
      send: sinon.stub().returnsThis() as any,
      end: sinon.stub().returnsThis() as any,
      setHeader: sinon.stub().returnsThis() as any
    }
  }

  function assertStatus (res: Partial<Response>, statusCode: number, shouldBeCalled: boolean) {
    const status = (res as any).status
    if (shouldBeCalled) {
      sinon.assert.calledWith(status, statusCode)
    } else {
      sinon.assert.neverCalledWith(status, statusCode)
    }
  }

  function getAdapterOptions (adapter: CloudAdapter): CloudAdapterOptions {
    return (adapter as { _options: CloudAdapterOptions })._options
  }

  async function processWithServiceUrl (adapter: CloudAdapter, serviceUrl: string, res: Partial<Response>) {
    await adapter.process(buildReq({ serviceurl: serviceUrl }), res as Response, async () => {})
  }

  function buildReq (user?: JwtPayload): Request {
    return {
      headers: {},
      body: {},
      user
    } as Request
  }

  function makeActivity (type: ActivityTypes, serviceUrl: string | undefined) {
    const a = new Activity(type)
    a.conversation = { id: 'test-conversation-id' }
    a.serviceUrl = serviceUrl
    a.channelId = 'test-channel'
    a.from = { id: 'u', name: 'u' }
    a.recipient = { id: 'b', name: 'b' }
    return a
  }

  let stubFromObject: sinon.SinonStub | undefined
  afterEach(() => {
    if (stubFromObject) {
      stubFromObject.restore()
      stubFromObject = undefined
    }
    sinon.restore()
    resetConfigurationSourcesForTest()
  })

  async function captureDebugLog (fn: () => void | Promise<void>): Promise<string> {
    // CloudAdapter's logger is created during module initialization. Hook the
    // debug formatter instead of stderr: the VS Code reporter owns and wraps
    // the output streams before this test module is evaluated.
    const require = createRequire(import.meta.url)
    const modules = new Set<any>([require('debug')])
    for (const module of Object.values(require.cache)) {
      const exports = module?.exports
      if (typeof exports?.enable === 'function' && typeof exports?.formatArgs === 'function') {
        modules.add(exports)
      }
    }

    const previousSettings = [...modules].map(debug => ({
      debug,
      namespaces: debug.disable(),
      formatArgs: debug.formatArgs
    }))
    const calls: string[] = []

    for (const { debug, formatArgs } of previousSettings) {
      debug.enable('agents:cloud-adapter:*')
      debug.formatArgs = function (args: any[]) {
        if ((this as any).namespace === 'agents:cloud-adapter:warn' || (this as any).namespace === 'agents:cloud-adapter:error') {
          calls.push(args.map(String).join(' '))
        }
        formatArgs.call(this, args)
      }
    }
    try {
      await fn()
    } finally {
      for (const { debug, namespaces, formatArgs } of previousSettings) {
        debug.formatArgs = formatArgs
        debug.disable()
        if (namespaces) {
          debug.enable(namespaces)
        }
      }
    }
    return calls.join('')
  }

  // --- validateServiceUrl --------------------------------------------------

  describe('validateServiceUrl', () => {
    it('matches origins despite hostname casing, different paths, and an explicit default port', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await processWithServiceUrl(adapter, 'HTTPS://SMBA.trafficmanager.net:443/other/', res)
      assertStatus(res, 400, false)
    })

    it('mismatched hosts return 400 when enabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'https://evil.example.com/callback/' } as any), res as Response, async () => {})
      assertStatus(res, 400, true)
    })

    it('warns and processes the activity when origin validation is disabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: false })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      const run = sinon.stub().resolves()
      const output = await captureDebugLog(async () => {
        await adapter.process(buildReq({ serviceurl: 'https://smba.trafficmanager.net:8443/' }), res as Response, run)
      })
      assertStatus(res, 400, false)
      assert.match(output, /Invalid service URL Claim=/)
      sinon.assert.calledOnce(run)
    })

    it('passes when identity has no serviceurl claim', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('passes when activity has no serviceUrl', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, undefined)
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'https://smba.trafficmanager.net/teams/' } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('mismatched hosts on Invoke activity return 400 when enabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Invoke, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'https://evil.example.com/callback/' } as any), res as Response, async () => {})
      assertStatus(res, 400, true)
    })

    it('malformed claim URI returns 400 when enabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'not-a-valid-uri' } as any), res as Response, async () => {})
      assertStatus(res, 400, true)
    })

    it('rejects a mismatched port with legacy claim-only enforcement enabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://channel.example.com/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await processWithServiceUrl(adapter, 'https://channel.example.com:8443/teams/', res)
      assertStatus(res, 400, true)
    })

    it('rejects when claim has a userinfo-spoofed host', async () => {
      // Ensures the WHATWG URL parser correctly identifies evil.com as the host,
      // not victim.com — defends against userinfo-based bypass attempts.
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://victim.com/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'https://victim.com@evil.com/' } as any), res as Response, async () => {})
      assertStatus(res, 400, true)
    })

    it('empty-string claim value is treated as a malformed claim and rejected when enabled', async () => {
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: '' } as any), res as Response, async () => {})
      assertStatus(res, 400, true)
    })

    it('non-string claim value (type confusion) is ignored', async () => {
      // JwtPayload has an open index signature; non-string claim shapes should
      // not throw and should not enforce.
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 12345 } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('passes when serviceurl claim is missing entirely (.NET PR #838 parity)', async () => {
      // .NET PR #838 test `ProcessAsync_ValidateServiceUrl_NoServiceUrlClaim_ShouldSucceed`
      // documents this: an identity without a `serviceurl` claim bypasses
      // validation. This is intentional — some auth flows (e.g., skills) do
      // not include the claim and pre-existing channels would break.
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('passes when serviceurl claim is explicitly null (same as missing)', async () => {
      // `null` is not a string, so the type guard treats it identically to a
      // missing claim — validation is bypassed.
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: null } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('passes when the authenticated identity itself is missing (anonymous request)', async () => {
      // No JWT on the request → no identity → no claim to compare → pass.
      const adapter = buildAdapter({ validateServiceUrl: true })
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq(undefined), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('malformed activity URI does not return 400 when disabled (warn only)', async () => {
      const adapter = buildAdapter({ validateServiceUrl: false })
      const activity = makeActivity(ActivityTypes.Message, 'not-a-valid-uri')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      await adapter.process(buildReq({ serviceurl: 'https://smba.trafficmanager.net/teams/' } as any), res as Response, async () => {})
      assertStatus(res, 400, false)
    })

    it('env var CloudAdapterOptions__validateServiceUrl=true enables enforcement when no options arg is passed', async () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = 'true'
      try {
        const adapter = buildAdapter()
        const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
        stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
        const res = buildRes()
        await processWithServiceUrl(adapter, 'https://evil.example.com/callback/', res)
        assertStatus(res, 400, true)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = prev
        }
      }
    })

    it('explicit options arg overrides env var', async () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = 'true'
      try {
        const adapter = buildAdapter({ validateServiceUrl: false })
        const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
        stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
        const res = buildRes()
        await processWithServiceUrl(adapter, 'https://evil.example.com/callback/', res)
        assertStatus(res, 400, false)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = prev
        }
      }
    })

    it('undefined direct options do not override environment values', () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = 'true'
      try {
        const adapter = buildAdapter({ validateServiceUrl: undefined })
        const resolvedOptions = getResolvedOptions(adapter)
        assert.equal(resolvedOptions.validateServiceUrl, true)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = prev
        }
      }
    })

    it('preloaded overrideEnvironment configuration applies before direct options', async () => {
      const previous = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = 'false'
      try {
        await preloadConfigurationSources([
          {
            source: {
              name: 'central-options',
              async load () {
                return {
                  format: 'canonical',
                  values: {
                    'cloudAdapterOptions.validateServiceUrl': 'true',
                    'cloudAdapterOptions.emitStackTrace': 'true'
                  }
                }
              }
            },
            mode: 'overrideEnvironment'
          }
        ])

        const adapter = buildAdapter({ emitStackTrace: false })
        assert.deepEqual(getAdapterOptions(adapter), {
          emitStackTrace: false,
          validateServiceUrl: true
        })
      } finally {
        if (previous === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = previous
        }
      }
    })

    it('enforce configuration overrides explicit options', async () => {
      await preloadConfigurationSources([
        {
          source: {
            name: 'policy-options',
            async load () {
              return {
                format: 'canonical',
                values: {
                  'cloudAdapterOptions.validateServiceUrl': 'true'
                }
              }
            }
          },
          mode: 'enforce'
        }
      ])

      const adapter = buildAdapter({ validateServiceUrl: false })
      assert.equal(getAdapterOptions(adapter).validateServiceUrl, true)
    })

    it('unknown CloudAdapterOptions__* env var is ignored (no throw, no enforcement)', async () => {
      // Defends against silent typos: an unrecognized property name
      // (here a genuinely unknown option) must not affect behavior.
      const prev = process.env.CloudAdapterOptions__unknownOption
      process.env.CloudAdapterOptions__unknownOption = 'true'
      try {
        const adapter = buildAdapter()
        const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
        stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
        const res = buildRes()
        await processWithServiceUrl(adapter, 'https://evil.example.com/callback/', res)
        assertStatus(res, 400, false)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__unknownOption
        } else {
          process.env.CloudAdapterOptions__unknownOption = prev
        }
      }
    })

    it('matches CloudAdapterOptions__* env var case-insensitively (aligns with envParser convention)', async () => {
      // Some hosts uppercase env-var names; the loader must accept any casing
      // of the property suffix while keeping the prefix invariant.
      const prev = process.env.CloudAdapterOptions__VALIDATESERVICEURL
      process.env.CloudAdapterOptions__VALIDATESERVICEURL = 'true'
      try {
        const adapter = buildAdapter()
        const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
        stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
        const res = buildRes()
        await processWithServiceUrl(adapter, 'https://evil.example.com/callback/', res)
        assertStatus(res, 400, true)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__VALIDATESERVICEURL
        } else {
          process.env.CloudAdapterOptions__VALIDATESERVICEURL = prev
        }
      }
    })
  })

  describe('outboundHostValidator', () => {
    it('isolates structured settings between host-scoped contexts', async () => {
      const firstContext = await createConfigurationContext([{
        source: {
          name: 'first-host',
          async load () {
            return {
              format: 'document',
              value: {
                cloudAdapterOptions: { emitStackTrace: true },
                outboundHostValidator: {
                  enabled: true,
                  includeDefaultMicrosoftHosts: false,
                  hosts: ['first.contoso.com']
                }
              }
            } as const
          }
        },
        mode: 'overrideEnvironment'
      }])
      const secondContext = await createConfigurationContext([{
        source: {
          name: 'second-host',
          async load () {
            return {
              format: 'document',
              value: {
                cloudAdapterOptions: { emitStackTrace: false },
                outboundHostValidator: {
                  enabled: true,
                  includeDefaultMicrosoftHosts: false,
                  hosts: ['second.contoso.com']
                }
              }
            } as const
          }
        },
        mode: 'overrideEnvironment'
      }])

      const first = buildAdapter({ configurationContext: firstContext })
      const second = buildAdapter({ configurationContext: secondContext })
      const firstPolicy = (first as any)._hostValidator as OutboundUrlPolicy
      const secondPolicy = (second as any)._hostValidator as OutboundUrlPolicy

      assert.equal((first as any)._options.emitStackTrace, true)
      assert.equal((second as any)._options.emitStackTrace, false)
      assert.equal(firstPolicy.isAllowed('https://first.contoso.com'), true)
      assert.equal(firstPolicy.isAllowed('https://second.contoso.com'), false)
      assert.equal(secondPolicy.isAllowed('https://second.contoso.com'), true)
      assert.equal(secondPolicy.isAllowed('https://first.contoso.com'), false)
    })

    it('loads structured options from an external configuration source', async () => {
      await preloadConfigurationSources([{
        source: {
          name: 'outbound-policy',
          async load () {
            return {
              format: 'document',
              value: {
                outboundHostValidator: {
                  enabled: true,
                  includeDefaultMicrosoftHosts: false,
                  hosts: ['api.contoso.com']
                }
              }
            } as const
          }
        },
        mode: 'overrideEnvironment'
      }])

      const adapter = buildAdapter()
      const policy = (adapter as any)._hostValidator as OutboundUrlPolicy

      assert.equal(policy.enabled, true)
      assert.equal(policy.isAllowed('https://api.contoso.com/path'), true)
      assert.equal(policy.isAllowed('https://api.botframework.com/path'), false)
    })

    it('keeps an explicitly injected outbound policy opaque and highest priority', async () => {
      await preloadConfigurationSources([{
        source: {
          name: 'enforced-outbound-policy',
          async load () {
            return {
              format: 'canonical',
              values: {
                'outboundHostValidator.enabled': 'true'
              }
            } as const
          }
        },
        mode: 'enforce'
      }])
      const explicitPolicy = new OutboundHostValidator({ enabled: false })

      const adapter = buildAdapter(undefined, explicitPolicy)
      const actualPolicy: OutboundUrlPolicy = (adapter as any)._hostValidator

      assert.strictEqual(actualPolicy, explicitPolicy)
    })

    it('rejects a disallowed ServiceUrl even when there is no serviceurl claim', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Message, 'https://evil.example.com/relay/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()

      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})

      const responseStatus = (res as any).status
      sinon.assert.calledWith(responseStatus, 400)
    })

    it('allows a built-in Microsoft ServiceUrl', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()

      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})

      const responseStatus = (res as any).status
      sinon.assert.neverCalledWith(responseStatus, 400)
    })

    it('allows a configured ServiceUrl host', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true, hosts: ['contoso.com'] }))
      const activity = makeActivity(ActivityTypes.Message, 'https://callback.contoso.com/api/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()

      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})

      const responseStatus = (res as any).status
      sinon.assert.neverCalledWith(responseStatus, 400)
    })

    it('preserves existing behavior when the validator is disabled', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: false }))
      const activity = makeActivity(ActivityTypes.Message, 'https://evil.example.com/relay/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()

      await adapter.process(buildReq({ aud: 'clientId' } as any), res as Response, async () => {})

      const responseStatus = (res as any).status
      sinon.assert.neverCalledWith(responseStatus, 400)
    })

    it('enforces serviceurl claim matching when the validator is enabled', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()

      await adapter.process(buildReq({ serviceurl: 'https://graph.microsoft.com/callback/' } as any), res as Response, async () => {})

      const responseStatus = (res as any).status
      sinon.assert.calledWith(responseStatus, 400)
    })

    it('rejects a scheme mismatch before processing a message in normal delivery', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net:8443/teams/')
      activity.deliveryMode = DeliveryModes.Normal
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      const run = sinon.stub().resolves()
      const req = buildReq({ serviceurl: 'http://smba.trafficmanager.net:8443/' })

      await adapter.process(req, res as Response, run)

      assertStatus(res, 400, true)
      sinon.assert.notCalled(run)
    })

    it('rejects a port mismatch before processing an invoke in normal delivery', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Invoke, 'https://smba.trafficmanager.net:8443/teams/')
      activity.deliveryMode = DeliveryModes.Normal
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      const run = sinon.stub().resolves()
      const req = buildReq({ serviceurl: 'https://smba.trafficmanager.net:9443/' })

      await adapter.process(req, res as Response, run)

      assertStatus(res, 400, true)
      sinon.assert.notCalled(run)
    })

    it('rejects a port mismatch before processing a message in ExpectReplies delivery', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({ enabled: true }))
      const activity = makeActivity(ActivityTypes.Message, 'https://smba.trafficmanager.net:8443/teams/')
      activity.deliveryMode = DeliveryModes.ExpectReplies
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      const run = sinon.stub().resolves()
      const req = buildReq({ serviceurl: 'https://smba.trafficmanager.net:9443/' })

      await adapter.process(req, res as Response, run)

      assertStatus(res, 400, true)
      sinon.assert.notCalled(run)
    })

    it('processes an opted-in loopback HTTP activity with a matching claim origin', async () => {
      const adapter = buildAdapter(undefined, new OutboundHostValidator({
        enabled: true,
        allowHttpForLoopback: true,
        allowPrivateNetworkAddresses: true,
        hosts: ['localhost']
      }))
      const activity = makeActivity(ActivityTypes.Message, 'http://localhost:80/teams/')
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)
      const res = buildRes()
      const run = sinon.stub().resolves()

      await adapter.process(buildReq({ serviceurl: 'http://localhost/claim/' }), res as Response, run)

      assertStatus(res, 200, true)
      sinon.assert.calledOnce(run)
    })

    it('rejects a disallowed continuation ServiceUrl before creating a connector client', async () => {
      const adapter = new CloudAdapter(
        authentication,
        undefined,
        undefined,
        undefined,
        new OutboundHostValidator({ enabled: true })
      )
      const reference: ConversationReference = {
        activityId: 'activity-id',
        user: { id: 'user-id' },
        agent: { id: 'agent-id' },
        conversation: { id: 'conversation-id' },
        channelId: 'msteams',
        serviceUrl: 'https://evil.example.com/relay/'
      }

      await assert.rejects(
        adapter.continueConversation('clientId', reference, async () => {}),
        /serviceUrl host is not in the configured allowed hosts/
      )
    })

    it('rejects a disallowed create-conversation ServiceUrl before creating a connector client', async () => {
      const adapter = new CloudAdapter(
        authentication,
        undefined,
        undefined,
        undefined,
        new OutboundHostValidator({ enabled: true })
      )
      const parameters: ConversationParameters = {
        members: [{ id: 'user-id' }],
        isGroup: false,
        activity: new Activity(ActivityTypes.Message),
        channelData: undefined
      }

      await assert.rejects(
        adapter.createConversationAsync(
          'agentAppId',
          'msteams',
          'https://evil.example.com/relay/',
          'audience',
          parameters,
          async () => {}
        ),
        /serviceUrl host is not in the configured allowed hosts/
      )
    })
  })

  // --- emitStackTrace ------------------------------------------------------

  describe('emitStackTrace', () => {
    async function invokeDefaultOnTurnError (adapter: CloudAdapter, err: Error) {
      const context = {
        sendTraceActivity: sinon.stub().resolves(undefined),
        sendActivity: sinon.stub().resolves(undefined)
      } as unknown as TurnContext
      await adapter.onTurnError(context, err)
    }

    it('omits outbound stacks when emitStackTrace is disabled', async () => {
      const adapter = buildAdapter({ emitStackTrace: false })
      const error = new Error('private failure')
      error.stack = 'STACK-ONLY-MARKER'
      const sendTraceActivity = sinon.stub().resolves(undefined)
      const sendActivity = sinon.stub().resolves(undefined)
      const context = { sendTraceActivity, sendActivity } as unknown as TurnContext

      await adapter.onTurnError(context, error)

      assert.equal(sendTraceActivity.firstCall.args[1].includes('STACK-ONLY-MARKER'), false)
      assert.deepEqual(sendActivity.args, [
        ['The agent encountered an error or bug.'],
        ['To continue to run this agent, please fix the source code.']
      ])
    })

    it('includes outbound stacks when emitStackTrace is enabled', async () => {
      const adapter = buildAdapter({ emitStackTrace: true })
      const error = new Error('private failure')
      error.stack = 'STACK-ONLY-MARKER'
      const sendTraceActivity = sinon.stub().resolves(undefined)
      const sendActivity = sinon.stub().resolves(undefined)
      const context = { sendTraceActivity, sendActivity } as unknown as TurnContext

      await adapter.onTurnError(context, error)

      assert.equal(sendTraceActivity.firstCall.args[1].includes('STACK-ONLY-MARKER'), true)
      assert.deepEqual(sendActivity.args, [
        ['The agent encountered an error or bug.'],
        ['To continue to run this agent, please fix the source code.']
      ])
    })

    it('falls back to the error message when the stack is missing', async () => {
      const adapter = buildAdapter({ emitStackTrace: true })
      const error = new Error('missing stack')
      error.stack = undefined
      const sendTraceActivity = sinon.stub().resolves(undefined)
      const context = {
        sendTraceActivity,
        sendActivity: sinon.stub().resolves(undefined)
      } as unknown as TurnContext

      await adapter.onTurnError(context, error)

      assert.equal(sendTraceActivity.firstCall.args[1], 'Error: missing stack')
    })

    it('retains stack in server logs by default', async () => {
      const adapter = buildAdapter()
      const err = new Error('boom')
      err.stack = 'STACK-MARKER\n  at fake'
      const out = await captureDebugLog(() => invokeDefaultOnTurnError(adapter, err))
      assert.ok(out.includes('boom'), `should log error message, got: ${out}`)
      assert.ok(out.includes('STACK-MARKER'), 'server logs should retain stack by default')
    })

    it('includes stack in log line when enabled', async () => {
      const adapter = buildAdapter({ emitStackTrace: true })
      const err = new Error('boom')
      err.stack = 'STACK-MARKER\n  at fake'
      const out = await captureDebugLog(() => invokeDefaultOnTurnError(adapter, err))
      assert.ok(out.includes('STACK-MARKER'), `should include stack when emitStackTrace=true, got: ${out}`)
    })

    it('honors CloudAdapterOptions__emitStackTrace env var', async () => {
      const prev = process.env.CloudAdapterOptions__emitStackTrace
      process.env.CloudAdapterOptions__emitStackTrace = 'true'
      try {
        const adapter = buildAdapter()
        const err = new Error('boom')
        err.stack = 'ENV-STACK-MARKER\n  at fake'
        const out = await captureDebugLog(() => invokeDefaultOnTurnError(adapter, err))
        assert.ok(out.includes('ENV-STACK-MARKER'), `env var should enable stack trace, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__emitStackTrace
        } else {
          process.env.CloudAdapterOptions__emitStackTrace = prev
        }
      }
    })
  })

  // --- Invalid activity logging -------------------------------------------

  describe('invalid activity logging', () => {
    it('logs the truncated activity body when returning 400 for invalid activity', async () => {
      const adapter = buildAdapter()
      // Force isValidChannelActivity to fail by stubbing fromObject to return
      // an activity with no `type` (which the validator rejects).
      const activity = new Activity('message' as ActivityTypes)
      ;(activity as any).type = undefined
      activity.conversation = { id: 'cv1' }
      activity.id = 'identifiable-activity-id'
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)

      const res = buildRes()
      const out = await captureDebugLog(() => adapter.process(buildReq(), res as Response, async () => {}))

      sinon.assert.calledWith((res as any).status, 400)
      assert.ok(out.includes('invalid activity body'), `should log the invalid-activity warning, got: ${out}`)
      assert.ok(out.includes('identifiable-activity-id'), 'should include serialized activity body in log')
    })

    it('sanitizes control characters and U+2028/U+2029 from logged activity body (log-forging defense)', async () => {
      const adapter = buildAdapter()
      const activity = new Activity('message' as ActivityTypes)
      ;(activity as any).type = undefined
      activity.conversation = { id: 'cv1' }
      activity.id = 'forge-attempt'
      // Attacker-controlled field with newlines, NULs, and U+2028.
      ;(activity as any).text = 'first\nFAKE_LINE\x00\u2028INJECTED\r\nALSO'
      stubFromObject = sinon.stub(Activity, 'fromObject').returns(activity)

      const res = buildRes()
      const out = await captureDebugLog(() => adapter.process(buildReq(), res as Response, async () => {}))

      sinon.assert.calledWith((res as any).status, 400)
      assert.ok(out.includes('invalid activity body'), 'should log the invalid-activity warning')
      assert.ok(!out.includes('\u2028'), 'U+2028 must not appear in the log output')
    })
  })

  // --- Unknown env var diagnostics ----------------------------------------

  describe('unknown env var diagnostics', () => {
    async function captureLogDuring (fn: () => void | Promise<void>): Promise<string> {
      const debugModule = await import('debug')
      const prev = (debugModule.default as any).disable()
      ;(debugModule.default as any).enable('agents:cloud-adapter:*')
      const calls: string[] = []
      const origStderr = process.stderr.write.bind(process.stderr)
      ;(process.stderr.write as any) = (chunk: any) => {
        calls.push(String(chunk))
        return true
      }
      // console.warn writes to stderr by default, but stub it too in case the
      // test runner has redirected it.
      const origConsoleWarn = console.warn
      console.warn = (...args: any[]) => {
        calls.push(args.map(String).join(' ') + '\n')
      }
      try {
        await fn()
      } finally {
        console.warn = origConsoleWarn
        ;(process.stderr.write as any) = origStderr
        ;(debugModule.default as any).disable()
        if (prev) {
          (debugModule.default as any).enable(prev)
        }
      }
      return calls.join('')
    }

    // Each test that exercises the "warn once" dedup uses a unique env var
    // name so it is immune to prior warnings accumulated in the per-process
    // dedup set. This avoids needing a module-level reset hook in production
    // source (which knip/etc. would flag as unused public API).
    let uniqueCounter = 0
    function uniqueEnvKey (base: string): string {
      uniqueCounter += 1
      return `CloudAdapterOptions__${base}_${process.pid}_${Date.now()}_${uniqueCounter}`
    }

    it('warns with a "did you mean" suggestion for a near-miss CloudAdapterOptions__ env var', async () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrls
      process.env.CloudAdapterOptions__validateServiceUrls = 'true'
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
        })
        assert.ok(out.includes('Unknown CloudAdapterOptions env var'), `should warn on unknown env var, got: ${out}`)
        assert.ok(out.includes('Did you mean'), `should include suggestion hint, got: ${out}`)
        assert.ok(out.includes('CloudAdapterOptions__validateServiceUrl'), `should suggest validateServiceUrl, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrls
        } else {
          process.env.CloudAdapterOptions__validateServiceUrls = prev
        }
      }
    })

    it('warns without a suggestion for a CloudAdapterOptions__ env var that is not close to any known option', async () => {
      const prev = process.env.CloudAdapterOptions__totallyMadeUpOption
      process.env.CloudAdapterOptions__totallyMadeUpOption = 'true'
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
        })
        assert.ok(out.includes('Unknown CloudAdapterOptions env var'), `should warn on unknown env var, got: ${out}`)
        assert.ok(!out.includes('Did you mean'), `should NOT suggest anything for distant names, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__totallyMadeUpOption
        } else {
          process.env.CloudAdapterOptions__totallyMadeUpOption = prev
        }
      }
    })

    it('suggests validateServiceUrl for the common dropped-syllable typo validServiceUrl', async () => {
      const prev = process.env.CloudAdapterOptions__validServiceUrl
      process.env.CloudAdapterOptions__validServiceUrl = 'true'
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
        })
        assert.ok(out.includes('Unknown CloudAdapterOptions env var'), `should warn on unknown env var, got: ${out}`)
        assert.ok(out.includes('Did you mean "CloudAdapterOptions__validateServiceUrl"'), `should suggest validateServiceUrl, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validServiceUrl
        } else {
          process.env.CloudAdapterOptions__validServiceUrl = prev
        }
      }
    })

    it('accepts a fully uppercased CloudAdapterOptions__ prefix (case-insensitive prefix matching)', async () => {
      const key = 'CLOUDADAPTEROPTIONS__VALIDATESERVICEURL'
      const prev = process.env[key]
      process.env[key] = 'true'
      try {
        const adapter = buildAdapter()
        // No warning should fire; option should be picked up.
        assert.equal(getAdapterOptions(adapter).validateServiceUrl, true)
      } finally {
        if (prev === undefined) {
          delete process.env[key]
        } else {
          process.env[key] = prev
        }
      }
    })

    it('warns when a known CloudAdapterOptions__ key has an unrecognized boolean value', async () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = 'yes'
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
        })
        assert.ok(out.includes('Ignored CloudAdapterOptions__validateServiceUrl=yes'),
          `should warn on unparseable boolean value, got: ${out}`)
        assert.ok(out.includes('expected one of true/false/1/0'),
          `should describe expected values, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = prev
        }
      }
    })

    it('redacts raw values from invalid external CloudAdapter configuration errors', async () => {
      const rawValue = 'super-secret-invalid-bool'
      await assert.rejects(
        preloadConfigurationSources([{
          source: {
            name: 'invalid-external-options',
            async load () {
              return {
                format: 'canonical',
                values: {
                  'cloudAdapterOptions.validateServiceUrl': rawValue
                }
              }
            }
          },
          mode: 'overrideEnvironment'
        }]),
        (error: Error & { code?: number }) => {
          assert.strictEqual(error.code, Errors.InvalidConfigurationValue.code)
          assert.match(error.message, /cloudAdapterOptions\.validateServiceUrl/)
          assert.doesNotMatch(error.message, new RegExp(rawValue))
          return true
        }
      )
    })

    it('does NOT warn for a whitespace-only value on a known CloudAdapterOptions__ key (parseBooleanEnv treats it as unset)', async () => {
      const prev = process.env.CloudAdapterOptions__validateServiceUrl
      process.env.CloudAdapterOptions__validateServiceUrl = '   '
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
        })
        assert.ok(!out.includes('Ignored CloudAdapterOptions__validateServiceUrl'),
          `whitespace-only value should not produce an "Ignored" warning, got: ${out}`)
      } finally {
        if (prev === undefined) {
          delete process.env.CloudAdapterOptions__validateServiceUrl
        } else {
          process.env.CloudAdapterOptions__validateServiceUrl = prev
        }
      }
    })

    it('dedups repeated unknown-env warnings across multiple CloudAdapter instances', async () => {
      // Use a unique env key so the per-process dedup set doesn't already
      // contain a prior warning for this key from an earlier test run.
      const key = uniqueEnvKey('dedupCheck')
      process.env[key] = 'true'
      try {
        const out = await captureLogDuring(() => {
          buildAdapter()
          buildAdapter()
          buildAdapter()
        })
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const re = new RegExp(`\\[agents:cloud-adapter\\] Unknown CloudAdapterOptions env var: ${escapedKey}`, 'g')
        const matches = out.match(re) ?? []
        assert.equal(matches.length, 1, `expected exactly 1 warning across 3 adapters, got ${matches.length}: ${out}`)
      } finally {
        delete process.env[key]
      }
    })
  })
})
