import { strict as assert } from 'assert'
import { describe, it } from 'node:test'
import {
  AgentType,
  ConnectionSettings,
  CopilotStudioClient,
  getCopilotStudioConnectionUrl,
  getCopilotStudioSubscribeUrl,
  getTokenAudience,
  PowerPlatformCloud
} from '../src'

describe('powerPlatformEnvironment', function () {
  const directConnectUrl = 'https://api.example.test/copilotstudio/bots/test-bot'
  const conversationId = 'conversation/id?with#reserved characters'

  it('should create a direct connection URL with an encoded conversation ID path segment', function () {
    const settings: ConnectionSettings = { directConnectUrl }

    assert.equal(
      getCopilotStudioConnectionUrl(settings, conversationId),
      `https://api.example.test/copilotstudio/bots/test-bot/conversations/${encodeURIComponent(conversationId)}?api-version=2022-03-01-preview`
    )
  })

  it('should create a subscribe URL for a direct connection', function () {
    const settings: ConnectionSettings = { directConnectUrl }

    assert.equal(
      getCopilotStudioSubscribeUrl(settings, conversationId),
      `https://api.example.test/copilotstudio/bots/test-bot/conversations/${encodeURIComponent(conversationId)}/subscribe?api-version=2022-03-01-preview`
    )
  })

  it('should get the token audience from a direct connection URL', function () {
    assert.equal(
      getTokenAudience(undefined, PowerPlatformCloud.Unknown, '', 'https://api.powerplatform.com/copilotstudio/bots/test-bot'),
      'https://api.powerplatform.com/.default'
    )
  })

  it('preserves GUID, Default-prefixed, and safe mock environment IDs', () => {
    for (const [environmentId, hostname] of [
      ['A47151CF-4F34-488F-B377-EBE84E17B478', 'a47151cf4f34488fb377ebe84e17b4.78.environment.api.powerplatform.com'],
      ['Default-A47151CF-4F34-488F-B377-EBE84E17B478', 'defaulta47151cf4f34488fb377ebe84e17b4.78.environment.api.powerplatform.com'],
      ['test-env-id', 'testenv.id.environment.api.powerplatform.com']
    ]) {
      const url = getCopilotStudioConnectionUrl({ environmentId, schemaName: 'test-bot' })
      assert.equal(new URL(url).hostname, hostname)
    }
  })

  for (const copilotAgentType of [AgentType.Published, AgentType.Prebuilt]) {
    it(`rejects unsafe environment IDs before any ${copilotAgentType} request`, async (t) => {
      const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))

      for (const environmentId of [
        'collector.example/path#12',
        'user@collector.example/api#12',
        'env.id',
        'env%2fid',
        'env\\id',
        'env\tid',
        '--'
      ]) {
        const settings = { environmentId, schemaName: 'test-bot', copilotAgentType }
        assert.throws(() => getCopilotStudioConnectionUrl(settings), /environmentId/)
        assert.throws(() => getCopilotStudioSubscribeUrl(settings, 'conversation'), /environmentId/)
        const client = new CopilotStudioClient(settings, 'test-token')
        await assert.rejects(client.startConversationWithResponse(), /environmentId/)
      }

      assert.equal(fetchMock.mock.callCount(), 0)
    })
  }

  it('uses the configured custom cloud host and port consistently', () => {
    for (const customPowerPlatformCloud of ['api.custom.example', 'https://api.custom.example:8443/']) {
      const settings = {
        environmentId: 'test-env-id',
        schemaName: 'test-bot',
        cloud: PowerPlatformCloud.Other,
        customPowerPlatformCloud
      }
      const cloud = new URL(customPowerPlatformCloud.includes('://')
        ? customPowerPlatformCloud
        : `https://${customPowerPlatformCloud}`)
      const url = new URL(getCopilotStudioConnectionUrl(settings))
      assert.equal(url.host, `testenvi.d.environment.${cloud.host}`)
      assert.equal(getTokenAudience(settings), `${cloud.origin}/.default`)
    }
  })

  it('rejects custom cloud URL components that cannot be part of an API host', () => {
    for (const customPowerPlatformCloud of [
      'https://user:password@api.custom.example',
      'api.custom.example/path',
      'api.custom.example?query=value',
      'api.custom.example#fragment'
    ]) {
      const settings = {
        environmentId: 'test-env-id',
        schemaName: 'test-bot',
        cloud: PowerPlatformCloud.Other,
        customPowerPlatformCloud
      }
      assert.throws(() => getCopilotStudioConnectionUrl(settings), /customPowerPlatformCloud/)
      assert.throws(() => getTokenAudience(settings), /customPowerPlatformCloud/)
    }
  })

  it('keeps explicit HTTP localhost URLs independent of environment settings', () => {
    const url = new URL(getCopilotStudioConnectionUrl({
      directConnectUrl: 'http://localhost:3978/mock',
      environmentId: 'ignored/invalid#id'
    }))
    assert.equal(url.origin, 'http://localhost:3978')
    assert.equal(url.pathname, '/mock/conversations')
  })
})
