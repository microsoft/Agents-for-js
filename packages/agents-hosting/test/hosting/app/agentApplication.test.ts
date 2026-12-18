import { strict as assert } from 'assert'
import { describe, it, beforeEach, afterEach } from 'node:test'
import * as sinon from 'sinon'

import { AgentApplication } from './../../../src/app'
import { TestAdapter } from '../testStubs'
import { Activity, ActivityTypes, Channels } from '@microsoft/agents-activity'
import { MessageFactory } from '../../../src/messageFactory'
import { TurnContext } from '../../../src/turnContext'
import { RouteList } from './../../../src/app/routeList'
import { TurnState } from './../../../src/app/turnState'
import { RouteRank } from './../../../src/app/routeRank'
import { CloudAdapter } from '../../../src/cloudAdapter'
import { createStubInstance, SinonStub } from 'sinon'
import { ConsoleTranscriptLogger } from '../../../src/transcript/consoleTranscriptLogger'
import type { Connections } from '../../../src/auth/connections'
import { MemoryStorage, MemoryStorageV2, type StorageProvider } from '../../../src/storage'
import { AzureBotAuthorization } from '../../../src/app/auth/handlers'
import { AuthorizationHandlerStatus } from '../../../src/app/auth/types'
import { HandlerStorage } from '../../../src/app/auth/handlerStorage'
import { AuthorizationTraceDefinitions } from '../../../src/observability'

class RecordingTestAdapter extends TestAdapter {
  public readonly sentActivities: Activity[] = []

  async sendActivities (context: TurnContext, activities: Activity[]): Promise<any[]> {
    this.sentActivities.push(...activities.map(activity => Activity.fromObject(activity)))
    return await super.sendActivities(context, activities)
  }
}

class RoutingState extends TurnState {
  override async load (context: TurnContext, storage?: StorageProvider): Promise<boolean> {
    const loaded = await super.load(context, storage)
    context.turnState.set('destination', this.getValue('conversation.destination'))
    return loaded
  }
}

const createTestActivity = (channelId: string = 'test') => Activity.fromObject({
  type: 'message',
  from: {
    id: 'test',
    name: 'test'
  },
  conversation: {
    id: 'test'
  },
  channelId,
  recipient: {
    id: 'test'
  },
  serviceUrl: 'test',
  text: '/yo'
})

describe('Application', () => {
  let app = new AgentApplication()
  let testActivity: Activity = createTestActivity()
  const testAdapter = new TestAdapter()

  beforeEach(() => {
    app = new AgentApplication()
    testActivity = createTestActivity()
  })
  it('should create an Application with default options', () => {
    const app = new AgentApplication()
    assert.notEqual(app.options, undefined)
    assert.equal(app.options.adapter, undefined)
    assert.equal(app.options.storage, undefined)
    assert.equal(app.options.authorization, undefined)
    assert.equal(app.options.startTypingTimer, false)
    assert.equal(app.options.transcriptLogger, undefined)
  })

  describe('route selection during user sign-in', () => {
    let storage: MemoryStorage
    beforeEach(() => {
      storage = new MemoryStorage()
      app = new AgentApplication({
        storage,
        normalizeMentions: true,
        authorization: {
          graph: { azureBotOAuthConnectionName: 'GraphConnection' },
          files: { azureBotOAuthConnectionName: 'FilesConnection' }
        }
      })
    })
    afterEach(() => sinon.restore())

    function commandContext (text: string, getTokenOrSignInResource: SinonStub, channel = 'test') {
      const activity = createTestActivity(channel)
      activity.text = text
      const context = new TurnContext(testAdapter, activity)
      context.turnState.set(testAdapter.UserTokenClientKey, { getTokenOrSignInResource })
      return context
    }

    it('uses only authorization storage operations when sign-in spans are non-recording', async () => {
      const sessionKey = 'auth/test/test'
      const sessionReads = sinon.spy(storage, 'read').withArgs([sessionKey])
      const sessionWrites = sinon.spy(storage, 'write').withArgs(sinon.match.has(sessionKey))
      const traceActions = sinon.spy(AuthorizationTraceDefinitions.azureBotSignin, 'actions')
      const lookup = sinon.stub()
      lookup.onFirstCall().resolves({ signInResource: { signInLink: 'https://example.test/signin' } })
      lookup.onSecondCall().resolves({ tokenResponse: { token: 'graph-token' } })
      const handler = sinon.stub().resolves()
      app.onMessage('/graph', handler, ['graph'])

      assert.equal(await app.runInternal(commandContext('/graph', lookup)), false)
      assert.equal(traceActions.firstCall.args[0].span.isRecording(), false)
      sinon.assert.calledOnce(sessionReads)
      sinon.assert.calledOnce(sessionWrites)
      assert.equal(sessionWrites.firstCall.args[0][sessionKey].__link, undefined)
      sinon.assert.notCalled(handler)

      assert.equal(await app.runInternal(commandContext('123456', lookup)), true)
      assert.equal(traceActions.secondCall.args[0].span.isRecording(), false)
      sinon.assert.calledTwice(sessionReads)
      sinon.assert.calledOnce(sessionWrites)
      sinon.assert.calledOnce(handler)
    })

    it('advances the stored span context across pending sign-in turns without extra storage operations', async () => {
      const sessionKey = 'auth/test/test'
      const readStorage = storage.read.bind(storage)
      const sessionReads = sinon.spy(storage, 'read').withArgs([sessionKey])
      const sessionWrites = sinon.spy(storage, 'write').withArgs(sinon.match.has(sessionKey))
      const spanContexts = [
        { traceId: '1'.repeat(32), spanId: '2'.repeat(16), traceFlags: 1 },
        { traceId: '3'.repeat(32), spanId: '4'.repeat(16), traceFlags: 1 }
      ]
      const signInTrace = AuthorizationTraceDefinitions.azureBotSignin
      const createActions = signInTrace.actions!
      const addLink = sinon.stub().returnsThis()
      const traceActions = sinon.stub(signInTrace, 'actions')
      traceActions.callsFake(({ span }) => {
        sinon.stub(span, 'isRecording').returns(true)
        sinon.stub(span, 'spanContext').returns(spanContexts[traceActions.callCount - 1])
        sinon.stub(span, 'addLink').callsFake(addLink)
        return createActions({ span })
      })
      const lookup = sinon.stub().resolves({ signInResource: { signInLink: 'https://example.test/signin' } })
      const handler = sinon.stub().resolves()
      app.onMessage('/graph', handler, ['graph'])

      assert.equal(await app.runInternal(commandContext('/graph', lookup)), false)
      sinon.assert.calledOnce(sessionReads)
      sinon.assert.calledOnce(sessionWrites)
      sinon.assert.notCalled(addLink)
      const firstSession = (await readStorage([sessionKey]))[sessionKey]
      assert.deepEqual(firstSession.__link, spanContexts[0])

      assert.equal(await app.runInternal(commandContext('invalid code', lookup)), false)
      sinon.assert.calledTwice(sessionReads)
      sinon.assert.calledTwice(sessionWrites)
      sinon.assert.calledOnceWithExactly(addLink, { context: spanContexts[0] })
      sinon.assert.notCalled(handler)
      const nextSession = (await readStorage([sessionKey]))[sessionKey]
      assert.equal(nextSession.attemptsLeft, firstSession.attemptsLeft - 1)
      assert.deepEqual(nextSession.__link, spanContexts[1])
    })

    it('keeps route selection and user tokens local to overlapping turns in one conversation', async () => {
      const started = Promise.withResolvers<void>()
      const release = Promise.withResolvers<void>()
      const slowLookup = sinon.stub().callsFake(async () => {
        started.resolve()
        await release.promise
        return { tokenResponse: { token: 'slow-token' } }
      })
      const fastLookup = sinon.stub().resolves({ tokenResponse: { token: 'fast-token' } })
      const dispatched: string[] = []
      app.onMessage('/slow', async ctx => {
        assert.equal(ctx.activity.text, '/slow')
        assert.equal((await app.authorization.getToken(ctx, 'graph')).token, 'slow-token')
        dispatched.push('slow')
      }, ['graph'])
      app.onMessage('/fast', async ctx => {
        assert.equal(ctx.activity.text, '/fast')
        assert.equal((await app.authorization.getToken(ctx, 'files')).token, 'fast-token')
        dispatched.push('fast')
      }, ['files'])

      const slowTurn = app.runInternal(commandContext('/slow', slowLookup))
      try {
        await Promise.race([started.promise, slowTurn.then(() => assert.fail('Slow turn skipped token lookup'))])
        assert.equal(await app.runInternal(commandContext('/fast', fastLookup)), true)
        assert.deepEqual(dispatched, ['fast'])
      } finally {
        release.resolve()
        await slowTurn
      }
      assert.deepEqual(dispatched, ['fast', 'slow'])
      sinon.assert.calledOnceWithMatch(slowLookup, 'test', 'GraphConnection')
      sinon.assert.calledOnceWithMatch(fastLookup, 'test', 'FilesConnection')
    })

    it('requires fresh approvals on retry after the second token lookup fails', async () => {
      const handler = sinon.stub().resolves()
      const fallback = sinon.stub().resolves()
      app.onMessage('/both', handler, ['graph', 'files'])
      app.onActivity(ActivityTypes.Message, fallback)
      const lookup = sinon.stub()
      lookup.withArgs('test', 'GraphConnection').resolves({ tokenResponse: { token: 'graph-token' } })
      const files = lookup.withArgs('test', 'FilesConnection')
      files.onFirstCall().rejects(new Error('Token service unavailable'))
      files.onSecondCall().resolves({ tokenResponse: { token: 'files-token' } })

      await assert.rejects(app.runInternal(commandContext('/both', lookup)), /Failed to sign in/)
      sinon.assert.notCalled(handler)
      sinon.assert.notCalled(fallback)
      assert.equal(await app.runInternal(commandContext('/both', lookup)), true)
      assert.deepEqual(lookup.getCalls().map(call => call.args[1]), [
        'GraphConnection', 'FilesConnection', 'GraphConnection', 'FilesConnection'
      ])
      sinon.assert.calledOnce(handler)
      sinon.assert.notCalled(fallback)
    })

    it('revalidates the incoming Teams command when a pending sign-in is interrupted', async () => {
      const lookup = sinon.stub().resolves({ tokenResponse: { token: 'files-token' } })
      const context = commandContext('/files', lookup, Channels.Msteams)
      const original = createTestActivity(Channels.Msteams)
      original.text = '/graph'
      const session = { id: 'graph', activity: original, category: 'signin', attemptsLeft: 2 }
      const sessions = new HandlerStorage(storage, context)
      await sessions.write(session)
      const previousHandler = sinon.stub().resolves()
      const currentHandler = sinon.stub().resolves()
      app.onMessage('/graph', previousHandler, ['graph'])
      app.onMessage('/files', currentHandler, ['files'])

      assert.equal(await app.runInternal(context), true)
      sinon.assert.calledOnceWithMatch(lookup, 'test', 'FilesConnection')
      sinon.assert.notCalled(previousHandler)
      sinon.assert.calledOnce(currentHandler)
      assert.equal(currentHandler.firstCall.args[0].activity.text, '/files')
      assert.equal(await sessions.read(), undefined)
    })

    it('dispatches the approved selection with normalized text and middleware state', async () => {
      const context = new TurnContext(testAdapter, testActivity)
      context.activity.text = 'Hello <at>Sam</at>'
      context.turnState.set('locale', 'en')
      const selector = sinon.spy(async (ctx: TurnContext) => {
        assert.equal(ctx.activity.text, 'Hello Sam')
        assert.equal(ctx.turnState.get('locale'), 'en')
        return true
      })
      const handler = sinon.stub().resolves()
      app.onMessage(selector, handler, ['graph'])
      const signin = sinon.stub(AzureBotAuthorization.prototype, 'signin').resolves(AuthorizationHandlerStatus.APPROVED)

      assert.equal(await app.runInternal(context), true)
      sinon.assert.callOrder(selector, signin, handler)
      sinon.assert.calledOnce(selector)
      assert.equal(handler.firstCall.args[0], selector.firstCall.args[0])
      assert.equal(signin.firstCall.args[0].activity.text, 'Hello <at>Sam</at>')
    })

    it('authorizes a route selected by loaded state and reuses that state for dispatch', async () => {
      await storage.write({ 'test/test/conversations/test': { destination: 'reports' } })
      const factory = sinon.spy(() => new RoutingState())
      const localApp = new AgentApplication({
        storage,
        turnStateFactory: factory,
        authorization: { graph: { azureBotOAuthConnectionName: 'GraphConnection' } }
      })
      const selector = sinon.spy(async (ctx: TurnContext) => ctx.turnState.get('destination') === 'reports')
      const handler = sinon.stub().resolves()
      const fallback = sinon.stub().resolves()
      localApp.onMessage(selector, handler, ['graph'])
      localApp.onActivity(ActivityTypes.Message, fallback)
      const signin = sinon.stub(AzureBotAuthorization.prototype, 'signin')
      signin.onFirstCall().resolves(AuthorizationHandlerStatus.PENDING)
      signin.onSecondCall().resolves(AuthorizationHandlerStatus.APPROVED)

      assert.equal(await localApp.runInternal(new TurnContext(testAdapter, testActivity)), false)
      sinon.assert.notCalled(handler)
      sinon.assert.notCalled(fallback)
      assert.equal(await localApp.runInternal(new TurnContext(testAdapter, testActivity)), true)
      sinon.assert.calledTwice(selector)
      sinon.assert.calledTwice(factory)
      sinon.assert.calledTwice(signin)
      sinon.assert.calledOnceWithExactly(handler, selector.secondCall.args[0], factory.secondCall.returnValue)
      sinon.assert.notCalled(fallback)
    })

    it('resumes the stored command only after sign-in approves the callback', async () => {
      const callback = createTestActivity()
      callback.text = 'verification response'
      const context = new TurnContext(testAdapter, callback)
      await new HandlerStorage(storage, context).write({ id: 'graph', activity: testActivity })
      const handler = sinon.stub().resolves()
      app.onMessage('/yo', handler, ['graph'])
      const signin = sinon.stub(AzureBotAuthorization.prototype, 'signin')
      signin.onFirstCall().resolves(AuthorizationHandlerStatus.PENDING)
      signin.onSecondCall().resolves(AuthorizationHandlerStatus.APPROVED)

      assert.equal(await app.runInternal(context), false)
      sinon.assert.notCalled(handler)
      assert.equal(await app.runInternal(new TurnContext(testAdapter, callback)), true)
      sinon.assert.calledOnce(handler)
      assert.equal(signin.secondCall.args[0].activity.text, 'verification response')
      assert.equal(handler.firstCall.args[0].activity.text, '/yo')
    })

    it('retains an unmatched selection and reads only the sign-in session', async () => {
      const read = sinon.spy(storage, 'read')
      const selector = sinon.spy(async () => false)
      const handler = sinon.stub().resolves()
      app.onMessage(selector, handler)
      assert.equal(await app.runInternal(new TurnContext(testAdapter, testActivity)), false)
      sinon.assert.calledOnce(selector)
      sinon.assert.notCalled(handler)
      sinon.assert.calledOnceWithExactly(read, ['auth/test/test'])
    })

    it('withholds a route when its authorization handler is unconfigured', async () => {
      const localApp = new AgentApplication()
      const handler = sinon.stub().resolves()
      localApp.onMessage('/yo', handler, ['graph'])
      assert.equal(await localApp.runInternal(new TurnContext(testAdapter, testActivity)), false)
      sinon.assert.notCalled(handler)
    })
  })

  it('skips default state reads when no route matches and user authorization is disabled', async () => {
    const storage = new MemoryStorage()
    const read = sinon.spy(storage, 'read')
    const localApp = new AgentApplication({ storage })
    const handler = sinon.stub().resolves()
    localApp.onMessage('/other', handler)

    assert.equal(await localApp.runInternal(new TurnContext(testAdapter, testActivity)), false)
    sinon.assert.notCalled(read)
    sinon.assert.notCalled(handler)
  })

  it('loads custom state before selecting a route when user authorization is disabled', async () => {
    const storage = new MemoryStorage()
    await storage.write({ 'test/test/conversations/test': { destination: 'reports' } })
    const localApp = new AgentApplication({ storage, turnStateFactory: () => new RoutingState() })
    const handler = sinon.stub().resolves()
    localApp.onMessage(async context => context.turnState.get('destination') === 'reports', handler)

    assert.equal(await localApp.runInternal(new TurnContext(testAdapter, testActivity)), true)
    sinon.assert.calledOnce(handler)
  })

  it('should preserve configured agent name on options', () => {
    const localApp = new AgentApplication({
      agentName: 'Valid Agent_1'
    })

    assert.equal(localApp.options.agentName, 'Valid Agent_1')
  })

  it('should leave agent name undefined when not provided', () => {
    const localApp = new AgentApplication()

    assert.equal(localApp.options.agentName, undefined)
  })

  it('should forward agent name config to the adapter', () => {
    const adapter = createStubInstance(CloudAdapter)

    const app = new AgentApplication({
      adapter: adapter as unknown as CloudAdapter,
      agentAppId: 'app-level-agent-id',
      agentName: 'Valid Agent_1'
    })

    assert.ok(app)
    sinon.assert.calledOnceWithExactly(adapter.setAgentName, 'Valid Agent_1')
  })

  it('should route to an activity handler', async () => {
    let called = false

    app.onActivity(ActivityTypes.Message, async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity('test')
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should record turn telemetry without reparsing the activity', async (t) => {
    const context = new TurnContext(testAdapter, testActivity)
    app.onActivity(ActivityTypes.Message, async () => {})
    const fromObject = t.mock.method(Activity, 'fromObject')

    assert.equal(await app.runInternal(context), true)
    assert.equal(fromObject.mock.callCount(), 0)
  })

  it('persists consecutive message turns without after-turn handlers with MemoryStorage', async () => {
    const storage = new MemoryStorage()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 1])
  })

  it('persists consecutive message turns when an after-turn handler returns true with MemoryStorage', async () => {
    const storage = new MemoryStorage()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    localApp.onTurn('afterTurn', async () => true)
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 1])
  })

  it('does not persist message turns when an after-turn handler returns false with MemoryStorage', async () => {
    const storage = new MemoryStorage()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    localApp.onTurn('afterTurn', async () => false)
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 0])
  })

  it('persists consecutive message turns without after-turn handlers with MemoryStorageV2', async () => {
    const storage = new MemoryStorageV2()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 1])
  })

  it('persists consecutive message turns when an after-turn handler returns true with MemoryStorageV2', async () => {
    const storage = new MemoryStorageV2()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    localApp.onTurn('afterTurn', async () => true)
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 1])
  })

  it('does not persist message turns when an after-turn handler returns false with MemoryStorageV2', async () => {
    const storage = new MemoryStorageV2()
    const localApp = new AgentApplication({ storage })
    const counters: number[] = []
    localApp.onActivity(ActivityTypes.Message, async (_context, state) => {
      const counter = state.getValue<number>('conversation.counter') ?? 0
      counters.push(counter)
      state.setValue('conversation.counter', counter + 1)
    })
    localApp.onTurn('afterTurn', async () => false)
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    await localApp.runInternal(new TurnContext(testAdapter, createTestActivity()))
    assert.deepEqual(counters, [0, 0])
  })

  it('rejects a delayed turn when a faster turn saves the same V2 conversation state', async () => {
    const storage = new MemoryStorageV2()
    const storageKey = 'test/test/conversations/test'
    await storage.write({ [storageKey]: { counter: 0 } })

    let releaseSlowTurn: () => void
    const slowTurnCanFinish = new Promise<void>(resolve => {
      releaseSlowTurn = resolve
    })
    let signalSlowTurnStarted: () => void
    const slowTurnStarted = new Promise<void>(resolve => {
      signalSlowTurnStarted = resolve
    })
    const localApp = new AgentApplication<TurnState>({ storage })
    localApp.onActivity(ActivityTypes.Message, async (context, state) => {
      state.setValue('conversation.lastWriter', context.activity.text)
      if (context.activity.text === 'slow') {
        signalSlowTurnStarted()
        await slowTurnCanFinish
      }
    })
    localApp.onTurn('afterTurn', async () => true)

    const slowActivity = createTestActivity()
    slowActivity.text = 'slow'
    const slowTurn = localApp.runInternal(new TurnContext(testAdapter, slowActivity))
    await slowTurnStarted

    const fastActivity = createTestActivity()
    fastActivity.text = 'fast'
    await localApp.runInternal(new TurnContext(testAdapter, fastActivity))
    releaseSlowTurn!()

    await assert.rejects(
      slowTurn,
      /AgentState 'conversation' could not save key 'test\/test\/conversations\/test' because another turn updated the state first \(status: conditionNotMet\)\. This turn's state changes were not saved\./
    )
  })

  it('should register configured connections in turn state', async () => {
    const connections = {} as Connections
    const localApp = new AgentApplication({ connections })
    const context = new TurnContext(testAdapter, testActivity)

    localApp.onActivity(ActivityTypes.Message, async (turnContext) => {
      assert.strictEqual(turnContext.turnState.get(AgentApplication.ConnectionsKey), connections)
    })

    assert.equal(await localApp.runInternal(context), true)
  })

  it('should route to an agentic activity handler', async () => {
    let called = false

    app.onActivity(ActivityTypes.Message, async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    }, [], undefined, true) // isAgenticRoute is true
    const agenticActivity = Activity.fromObject({
      type: 'message',
      from: { id: 'test', name: 'test' },
      conversation: { id: 'test' },
      recipient: { id: 'recipientId', role: 'agenticUser' },
      text: 'test',
      channelId: 'test'
    })
    const context = new TurnContext(testAdapter, agenticActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(agenticActivity)
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should route to a message handler with string', async () => {
    let called = false

    app.onMessage('/yo', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(MessageFactory.text('/yo'))
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should route to an agentic message handler with string', async () => {
    let called = false

    app.onMessage('/yo', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    }, [], undefined, true) // isAgenticRoute is true
    const agenticActivity = Activity.fromObject({
      type: 'message',
      from: { id: 'test', name: 'test' },
      conversation: { id: 'test' },
      recipient: { id: 'recipientId', role: 'agenticUser' },
      text: '/yo',
      channelId: 'test'
    })
    const context = new TurnContext(testAdapter, agenticActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(agenticActivity)
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should not route to a message handler with partial string', async () => {
    let called = false

    app.onMessage('fooBar', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    testActivity.text = 'foo'
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(testActivity)
    assert.equal(called, false)
    assert.equal(handled, false)
  })

  it('should route to a message handler with string case insensitive', async () => {
    let called = false

    app.onMessage('foo', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    testActivity.text = 'FOO'
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(testActivity)
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should stop processing when a beforeTurn handler returns false', async () => {
    let routeCalled = false

    app.onTurn('beforeTurn', async (_context, _state) => false)
    app.onMessage('/yo', async (_context, _state) => {
      routeCalled = true
    })

    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)

    assert.equal(routeCalled, false)
    assert.equal(handled, false)
  })

  it('should route to a act handler with regex', async () => {
    let called = false

    app.onActivity(/^message/, async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(MessageFactory.text('/yo'))
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('should route to a msg handler with regex', async () => {
    let called = false

    app.onMessage(/^\/yo/, async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      called = true
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity(MessageFactory.text('/yo'))
    assert.equal(called, true)
    assert.equal(handled, true)
  })

  it('matches the same activity on repeated turns with a /g regex', async () => {
    let calls = 0
    app.onActivity(/^message$/g, async () => {
      calls++
    })

    for (let turn = 0; turn < 3; turn++) {
      assert.equal(await app.runInternal(new TurnContext(testAdapter, createTestActivity())), true)
    }

    assert.equal(calls, 3)
  })

  it('matches the same message on repeated turns with a /g regex', async () => {
    const pattern = /^\/yo$/g
    let calls = 0
    app.onMessage(pattern, async () => {
      calls++
    })

    for (let turn = 0; turn < 3; turn++) {
      assert.equal(await app.runInternal(new TurnContext(testAdapter, createTestActivity())), true)
    }

    assert.equal(calls, 3)
    assert.equal(pattern.lastIndex, 0)
  })

  it('matches the same activity on repeated turns with a /y regex', async () => {
    let calls = 0
    app.onActivity(/^message$/y, async () => {
      calls++
    })

    for (let turn = 0; turn < 3; turn++) {
      assert.equal(await app.runInternal(new TurnContext(testAdapter, createTestActivity())), true)
    }

    assert.equal(calls, 3)
  })

  it('matches the same message on repeated turns with a /y regex', async () => {
    const pattern = /^\/yo$/y
    let calls = 0
    app.onMessage(pattern, async () => {
      calls++
    })

    for (let turn = 0; turn < 3; turn++) {
      assert.equal(await app.runInternal(new TurnContext(testAdapter, createTestActivity())), true)
    }

    assert.equal(calls, 3)
    assert.equal(pattern.lastIndex, 0)
  })

  it('should ignore sencond message', async () => {
    let timesCalled = 0

    app.onMessage('/yo', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      timesCalled++
    })
    app.onMessage('/yo', async (context2, state2) => {
      assert.notEqual(context2, undefined)
      assert.notEqual(state2, undefined)
      timesCalled++
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity('/yo')
    assert.equal(timesCalled, 1)
    assert.equal(handled, true)
  })

  it('should ignore sencond message with act', async () => {
    let timesCalled = 0

    app.onMessage('/yo', async (context, state) => {
      assert.notEqual(context, undefined)
      assert.notEqual(state, undefined)
      timesCalled++
    })
    app.onActivity(ActivityTypes.Message, async (context2, state2) => {
      assert.notEqual(context2, undefined)
      assert.notEqual(state2, undefined)
      timesCalled++
    })
    const context = new TurnContext(testAdapter, testActivity)
    const handled = await app.runInternal(context)
    await context.sendActivity('/yo')
    assert.equal(timesCalled, 1)
    assert.equal(handled, true)
  })

  it('should add TranscriptLoggerMiddleware', async () => {
    const logger = new ConsoleTranscriptLogger()
    const adapter: CloudAdapter = createStubInstance(CloudAdapter)

    const app = new AgentApplication({ adapter, transcriptLogger: logger })

    assert.notEqual(app.adapter, undefined)
    const useStub = adapter.use as SinonStub
    assert.equal(useStub.calledOnce, true)
    const calledWith = useStub.getCall(0).args[0]
    assert.equal(calledWith.constructor.name, 'TranscriptLoggerMiddleware')
  })

  it('should throw for transcriptLogger when no adapter is provided', async () => {
    const logger = new ConsoleTranscriptLogger()

    assert.throws(() => new AgentApplication({ transcriptLogger: logger }))
  })

  describe('typing timer', () => {
    let clock: sinon.SinonFakeTimers

    beforeEach(() => {
      clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
    })

    afterEach(() => {
      clock.restore()
      sinon.restore()
    })

    it('should start a separate typing timer for each turn context', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const firstContext = new TurnContext(adapter, createTestActivity())
      const secondContext = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(firstContext)
      app.startTypingTimer(secondContext)

      await clock.tickAsync(1000)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 2)
    })

    it('should send the first typing indicator immediately', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)

      await clock.tickAsync(0)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 1)
    })

    it('should honor a configured initial delay before the first typing indicator', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({
        startTypingTimer: true,
        typing: {
          initialDelayMs: 250,
          intervalMs: 1000
        }
      })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)

      await clock.tickAsync(249)
      assert.equal(adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing).length, 0)

      await clock.tickAsync(1)
      assert.equal(adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing).length, 1)
    })

    it('should not mark the turn as responded when automatic typing is sent', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)

      await clock.tickAsync(0)

      assert.equal(context.responded, false)
    })

    it('should not start the timer for non-message activities', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const invokeActivity = Activity.fromObject({
        type: ActivityTypes.Invoke,
        name: 'testInvoke',
        from: { id: 'test', name: 'test' },
        conversation: { id: 'test' },
        recipient: { id: 'test' },
        channelId: 'test',
        serviceUrl: 'test'
      })
      const context = new TurnContext(adapter, invokeActivity)

      app.startTypingTimer(context)

      await clock.tickAsync(0)
      await clock.tickAsync(5000)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 0)
    })

    it('should stop the timer when context is provided', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)
      app.stopTypingTimer(context)

      await clock.tickAsync(1000)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 0)
    })

    it('should keep the timer running when stopTypingTimer is called without context', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)
      app.stopTypingTimer()

      await clock.tickAsync(1000)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 1)
    })

    it('should stop future typing sends after a real message is sent', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)

      await clock.tickAsync(0)
      await context.sendActivity('done')
      await clock.tickAsync(5000)

      const typingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing)

      assert.equal(typingActivities.length, 1)
    })

    it('should stop future automatic typing sends after a streamed typing activity is sent', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({ startTypingTimer: true })
      const context = new TurnContext(adapter, createTestActivity())

      app.startTypingTimer(context)

      await clock.tickAsync(0)
      await context.sendActivity(Activity.fromObject({
        type: ActivityTypes.Typing,
        entities: [{
          type: 'streaminfo',
          streamType: 'streaming'
        }]
      }))
      await clock.tickAsync(5000)

      const automaticTypingActivities = adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing && !activity.entities?.some(entity => entity.type === 'streaminfo'))

      assert.equal(automaticTypingActivities.length, 1)
    })

    it('should honor channel-specific typing overrides', async () => {
      const adapter = new RecordingTestAdapter()
      const app = new AgentApplication({
        startTypingTimer: true,
        typing: {
          initialDelayMs: 500,
          intervalMs: 4000,
          channelStrategies: {
            [Channels.M365Copilot]: {
              initialDelayMs: 50,
              intervalMs: 1000
            }
          }
        }
      })
      const context = new TurnContext(adapter, createTestActivity(Channels.M365Copilot))

      app.startTypingTimer(context)

      await clock.tickAsync(49)
      assert.equal(adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing).length, 0)

      await clock.tickAsync(1)
      assert.equal(adapter.sentActivities.filter(activity => activity.type === ActivityTypes.Typing).length, 1)
    })
  })

  describe('signin/tokenExchange detaching', () => {
    class TrackingAdapter extends TestAdapter {
      continueConversationCalled = false
      continueConversationCallback: ((ctx: TurnContext) => Promise<void>) | undefined
      continueConversationError: unknown
      rejectContinuationAfterTurn = false
      runContinuationAsync = false
      continuationPromise: Promise<void> | undefined

      setAgentName (_agentName?: string): void {
      }

      override continueConversation (_identity: any, _reference: any, logic: (ctx: TurnContext) => Promise<void>): Promise<void> {
        this.continueConversationCalled = true
        this.continueConversationCallback = logic
        if (this.continueConversationError !== undefined) {
          if (this.rejectContinuationAfterTurn) {
            return new Promise((_resolve, reject) => setImmediate(() => reject(this.continueConversationError)))
          }

          return Promise.reject(this.continueConversationError)
        }

        if (this.runContinuationAsync) {
          this.continuationPromise = Promise.resolve().then(() => logic(this.createContinuationContext()))
          return this.continuationPromise
        }

        return Promise.resolve()
      }

      async runWithRevocableContext (context: TurnContext, logic: (ctx: TurnContext) => Promise<void>): Promise<void> {
        await this.runMiddleware(context, logic)
      }

      createContinuationContext (): TurnContext {
        return new TurnContext(this, Activity.fromObject({
          type: ActivityTypes.Message,
          text: 'placeholder',
          from: { id: 'user', name: 'user' },
          conversation: { id: 'conv' },
          channelId: 'test',
          recipient: { id: 'bot' },
          serviceUrl: 'https://test.example'
        }))
      }
    }

    class NonErrorThrownValue {
      message: string

      constructor (message: string) {
        this.message = message
      }
    }

    const createTokenExchangeActivity = () => Activity.fromObject({
      type: ActivityTypes.Invoke,
      name: 'signin/tokenExchange',
      from: { id: 'user', name: 'user' },
      conversation: { id: 'conv' },
      channelId: 'test',
      recipient: { id: 'bot' },
      serviceUrl: 'https://test.example',
      value: { token: 'mytoken', id: 'exchangeId' }
    })

    const flushDetachedCall = async () => {
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
    }

    const assertNoUnhandledRejection = async (action: () => Promise<void>) => {
      const unhandledRejections: unknown[] = []
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason)
      }

      process.on('unhandledRejection', onUnhandledRejection)
      try {
        await action()
        await flushDetachedCall()
      } finally {
        process.off('unhandledRejection', onUnhandledRejection)
      }

      assert.deepEqual(unhandledRejections, [])
    }

    it('should detach signin/tokenExchange and return true immediately', async () => {
      const trackingAdapter = new TrackingAdapter()
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let handlerCalled = false

      localApp.onActivity(ActivityTypes.Message, async (_ctx, _state) => {
        handlerCalled = true
      })

      const activity = createTokenExchangeActivity()
      const context = new TurnContext(trackingAdapter, activity)
      const handled = await localApp.runInternal(context)

      assert.equal(handled, true, 'runInternal should return true for tokenExchange')
      assert.equal(trackingAdapter.continueConversationCalled, true, 'continueConversationAsync should be called')
      assert.equal(handlerCalled, false, 'turn handler should not be called synchronously')
    })

    it('should execute the turn handler in the detached continuation', async () => {
      const trackingAdapter = new TrackingAdapter()
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let handlerCalled = false
      let handlerActivityType: string | undefined

      // The continuation re-uses the original signin/tokenExchange activity (via Object.assign),
      // so the handler should be called with the invoke activity type.
      localApp.onActivity(ActivityTypes.Invoke, async (ctx, _state) => {
        handlerCalled = true
        handlerActivityType = ctx.activity.type
      })

      const activity = createTokenExchangeActivity()
      const context = new TurnContext(trackingAdapter, activity)
      await localApp.runInternal(context)

      assert.equal(trackingAdapter.continueConversationCalled, true)
      // Execute the continuation synchronously to verify the handler is eventually called
      if (trackingAdapter.continueConversationCallback) {
        // The continuation context activity will be overwritten by the original tokenExchange activity
        const continuationCtx = trackingAdapter.createContinuationContext()
        await trackingAdapter.continueConversationCallback(continuationCtx)
      }
      assert.equal(handlerCalled, true, 'invoke handler should be called in the continuation')
      assert.equal(handlerActivityType, ActivityTypes.Invoke, 'handler should receive the original invoke activity type')
    })

    it('carries the approved message route into a detached continuation', async (t) => {
      const adapter = Object.assign(new TrackingAdapter(), { connectionManager: new CloudAdapter().connectionManager })
      const storage = new MemoryStorage()
      const key = 'test/test/conversations/test'
      await storage.write({ [key]: { destination: 'reports' } })
      const localApp = new AgentApplication({
        adapter: adapter as any,
        longRunningMessages: true,
        storage,
        turnStateFactory: () => new RoutingState(),
        authorization: { graph: { azureBotOAuthConnectionName: 'GraphConnection' } }
      })
      const signin = sinon.stub(AzureBotAuthorization.prototype, 'signin').resolves(AuthorizationHandlerStatus.APPROVED)
      t.after(() => signin.restore())
      const selector = sinon.spy(async (ctx: TurnContext) => ctx.turnState.get('destination') === 'reports')
      const handler = sinon.stub().resolves()
      localApp.onMessage(selector, handler, ['graph'])

      await localApp.run(new TurnContext(adapter, createTestActivity()))
      sinon.assert.calledOnce(signin)
      sinon.assert.notCalled(handler)
      assert.ok(adapter.continueConversationCallback)
      await storage.write({ [key]: { destination: 'updated' } })
      const continuation = adapter.createContinuationContext()
      await adapter.continueConversationCallback(continuation)
      sinon.assert.callOrder(selector, signin, handler)
      sinon.assert.calledOnce(selector)
      assert.equal(handler.firstCall.args[0].activity.text, '/yo')
      assert.equal(handler.firstCall.args[0], continuation)
      assert.equal(continuation.turnState.get('destination'), 'updated')
      assert.equal(handler.firstCall.args[1].getValue('conversation.destination'), 'updated')
    })

    it('should not detach regular message activities', async () => {
      const trackingAdapter = new TrackingAdapter()
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let handlerCalled = false

      localApp.onActivity(ActivityTypes.Message, async (_ctx, _state) => {
        handlerCalled = true
      })

      const context = new TurnContext(trackingAdapter, testActivity)
      const handled = await localApp.runInternal(context)

      assert.equal(handled, true)
      assert.equal(trackingAdapter.continueConversationCalled, false, 'continueConversation should not be called for message activities')
      assert.equal(handlerCalled, true, 'handler should be called synchronously for messages')
    })

    it('should call continueConversationAsync for longRunningMessages option', async () => {
      const trackingAdapter = new TrackingAdapter()
      const localApp = new AgentApplication({ adapter: trackingAdapter as any, longRunningMessages: true })

      const context = new TurnContext(trackingAdapter, testActivity)
      const handled = await localApp.runInternal(context)

      assert.equal(handled, true)
      assert.equal(trackingAdapter.continueConversationCalled, true, 'continueConversation should be called for longRunningMessages')
    })

    it('should not emit unhandledRejection when detached handler throws', async () => {
      const trackingAdapter = new TrackingAdapter()
      trackingAdapter.runContinuationAsync = true
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      const expectedError = new Error('handler failed')

      localApp.onActivity(ActivityTypes.Invoke, async () => {
        throw expectedError
      })

      await assertNoUnhandledRejection(async () => {
        const context = new TurnContext(trackingAdapter, createTokenExchangeActivity())
        const handled = await localApp.runInternal(context)

        assert.equal(handled, true)
      })
    })

    it('should not emit unhandledRejection when continueConversation rejects', async () => {
      const trackingAdapter = new TrackingAdapter()
      trackingAdapter.continueConversationError = new Error('continue failed')
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })

      await assertNoUnhandledRejection(async () => {
        const context = new TurnContext(trackingAdapter, createTokenExchangeActivity())
        const handled = await localApp.runInternal(context)

        assert.equal(handled, true)
      })
    })

    it('should forward continueConversation rejections to onError', async () => {
      const trackingAdapter = new TrackingAdapter()
      const expectedError = new Error('continue failed')
      trackingAdapter.continueConversationError = expectedError
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let actualError: Error | undefined
      let actualActivityType: string | undefined
      let actualActivityId: string | undefined

      localApp.onError(async (context, error) => {
        actualError = error
        actualActivityType = context.activity.type
        actualActivityId = context.activity.id
      })

      const activity = createTokenExchangeActivity()
      activity.id = 'activity-1'
      const context = new TurnContext(trackingAdapter, activity)
      const handled = await localApp.runInternal(context)
      await flushDetachedCall()

      assert.equal(handled, true)
      assert.equal(actualError, expectedError)
      assert.equal(actualActivityType, ActivityTypes.Invoke)
      assert.equal(actualActivityId, 'activity-1')
    })

    it('should not touch a revoked context when a detached continuation rejects after the turn', async () => {
      const trackingAdapter = new TrackingAdapter()
      const expectedError = new Error('continue failed after turn')
      trackingAdapter.continueConversationError = expectedError
      trackingAdapter.rejectContinuationAfterTurn = true
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let actualError: Error | undefined
      let actualActivityId: string | undefined

      localApp.onError(async (context, error) => {
        actualError = error
        actualActivityId = context.activity.id
      })

      const activity = createTokenExchangeActivity()
      activity.id = 'activity-after-turn'
      const context = new TurnContext(trackingAdapter, activity)

      await assertNoUnhandledRejection(async () => {
        await trackingAdapter.runWithRevocableContext(context, async (revocableContext) => {
          const handled = await localApp.runInternal(revocableContext)

          assert.equal(handled, true)
        })
      })

      assert.equal(actualError, expectedError)
      assert.equal(actualActivityId, 'activity-after-turn')
    })

    it('should normalize non-Error detached handler rejections before forwarding to onError', async () => {
      const trackingAdapter = new TrackingAdapter()
      trackingAdapter.runContinuationAsync = true
      const localApp = new AgentApplication({ adapter: trackingAdapter as any })
      let actualError: Error | undefined

      localApp.onError(async (_context, error) => {
        actualError = error
      })

      localApp.onActivity(ActivityTypes.Invoke, async () => {
        throw new NonErrorThrownValue('handler failed')
      })

      await assertNoUnhandledRejection(async () => {
        const context = new TurnContext(trackingAdapter, createTokenExchangeActivity())
        const handled = await localApp.runInternal(context)

        assert.equal(handled, true)
      })

      assert.ok(actualError instanceof Error)
      assert.match(actualError.message, /handler failed/)
    })
  })
})

describe('RouteList', () => {
  it('should order by rank', async () => {
    const values: string[] = []
    const routeList: RouteList<TurnState> = new RouteList()

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('1')
        return new Promise<void>(resolve => resolve())
      },
      false,
      2
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('2')
        return new Promise<void>(resolve => resolve())
      },
      false,
      0
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('3')
        return new Promise<void>(resolve => resolve())
      },
      false,
      1
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('4')
        return new Promise<void>(resolve => resolve())
      },
      false,
      1
    )

    for (const route of routeList) {
      await route.handler({} as any, {} as any)
    }

    assert.equal(4, values.length)
    assert.equal('2', values[0])
    assert.equal('3', values[1])
    assert.equal('4', values[2])
    assert.equal('1', values[3])
  })

  it('should order by invoke then by order of addition', async () => {
    const values: string[] = []
    const routeList: RouteList<TurnState> = new RouteList()

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('2')
        return new Promise<void>(resolve => resolve())
      },
      false
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('1')
        return new Promise<void>(resolve => resolve())
      },
      false
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('invoke')
        return new Promise<void>(resolve => resolve())
      },
      true
    )

    for (const route of routeList) {
      await route.handler({} as any, {} as any)
    }

    assert.equal(3, values.length)
    assert.equal('invoke', values[0])
    assert.equal('2', values[1])
    assert.equal('1', values[2])
  })

  it('should order by invoke then by rank', async () => {
    const values: string[] = []
    const routeList: RouteList<TurnState> = new RouteList()

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('2')
        return new Promise<void>(resolve => resolve())
      },
      false,
      RouteRank.Unspecified
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('1')
        return new Promise<void>(resolve => resolve())
      },
      false,
      0
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('invoke1')
        return new Promise<void>(resolve => resolve())
      },
      true,
      RouteRank.Last
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('invoke2')
        return new Promise<void>(resolve => resolve())
      },
      true,
      0
    )

    for (const route of routeList) {
      await route.handler({} as any, {} as any)
    }

    assert.equal(4, values.length)
    assert.equal('invoke2', values[0])
    assert.equal('invoke1', values[1])
    assert.equal('1', values[2])
    assert.equal('2', values[3])
  })

  it('should order by agentic, then invoke, then by rank', async () => {
    const values: string[] = []
    const routeList: RouteList<TurnState> = new RouteList()

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('2')
        return new Promise<void>(resolve => resolve())
      },
      false
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('1')
        return new Promise<void>(resolve => resolve())
      },
      false
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('3')
        return new Promise<void>(resolve => resolve())
      },
      false,
      RouteRank.First
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('invoke')
        return new Promise<void>(resolve => resolve())
      },
      true
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('agenticInvoke2')
        return new Promise<void>(resolve => resolve())
      },
      true,
      undefined,
      undefined,
      true
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('agenticInvoke1')
        return new Promise<void>(resolve => resolve())
      },
      true,
      RouteRank.First,
      undefined,
      true
    )

    routeList.addRoute(
      () => {
        return new Promise<true>(resolve => resolve(true))
      },
      () => {
        values.push('agentic')
        return new Promise<void>(resolve => resolve())
      },
      false,
      undefined,
      undefined,
      true
    )

    for (const route of routeList) {
      await route.handler({} as any, {} as any)
    }

    assert.equal(7, values.length)
    assert.equal('agenticInvoke1', values[0])
    assert.equal('agenticInvoke2', values[1])
    assert.equal('invoke', values[2])
    assert.equal('agentic', values[3])
    assert.equal('3', values[4])
    assert.equal('2', values[5])
    assert.equal('1', values[6])
  })
})
