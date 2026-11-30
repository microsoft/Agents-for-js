import { strict as assert } from 'assert'
import { describe, it } from 'node:test'
import * as sinon from 'sinon'

import { Activity, ActivityTypes } from '@microsoft/agents-activity'
import {
  AgentApplication,
  INVOKE_RESPONSE_KEY,
  MemoryStorage,
  MemoryStorageV2,
  StatusCodes,
  Storage,
  StorageOperationStatus,
  StorageWriteMode,
  StorageWriteOptions,
  StoreItem,
  TurnContext
} from '../../../src'
import { TestAdapter } from '../testStubs'

class RecordingTestAdapter extends TestAdapter {
  public readonly sentActivities: Activity[] = []

  async sendActivities (context: TurnContext, activities: Activity[]): Promise<any[]> {
    this.sentActivities.push(...activities.map(activity => Activity.fromObject(activity)))
    return await super.sendActivities(context, activities)
  }
}

class ThrowingStorage implements Storage {
  async read (_keys: string[]): Promise<StoreItem> {
    throw new Error('storage failed')
  }

  async write (_changes: StoreItem): Promise<void> {
    throw new Error('storage failed')
  }

  async delete (_keys: string[]): Promise<void> {
    throw new Error('storage failed')
  }
}

class RecordingStorage implements Storage {
  public readonly readKeys: string[] = []
  public readonly writeKeys: string[] = []
  private readonly items: StoreItem = {}

  async read (keys: string[]): Promise<StoreItem> {
    this.readKeys.push(...keys)
    const result: StoreItem = {}
    for (const key of keys) {
      if (this.items[key]) {
        result[key] = this.items[key]
      }
    }
    return result
  }

  async write (changes: StoreItem): Promise<void> {
    this.writeKeys.push(...Object.keys(changes))
    Object.assign(this.items, changes)
  }

  async delete (keys: string[]): Promise<void> {
    for (const key of keys) {
      delete this.items[key]
    }
  }

  getItem<T = StoreItem> (key: string): T | undefined {
    return this.items[key] as T | undefined
  }
}

class FailsOnceForKeyStorage implements Storage {
  private readonly items: StoreItem = {}
  private hasFailed = false

  constructor (private readonly failingKey: string) {}

  async read (keys: string[]): Promise<StoreItem> {
    const result: StoreItem = {}
    for (const key of keys) {
      if (this.items[key]) {
        result[key] = this.items[key]
      }
    }
    return result
  }

  async write (changes: StoreItem): Promise<void> {
    const key = Object.keys(changes)[0]
    if (key === this.failingKey && !this.hasFailed) {
      this.hasFailed = true
      throw new Error('transient conflict')
    }

    Object.assign(this.items, changes)
  }

  async delete (keys: string[]): Promise<void> {
    for (const key of keys) {
      delete this.items[key]
    }
  }

  getItem<T = StoreItem> (key: string): T | undefined {
    return this.items[key] as T | undefined
  }
}

const createTestActivity = () => Activity.fromObject({
  type: ActivityTypes.Message,
  from: {
    id: 'user-1',
    name: 'Test User'
  },
  conversation: {
    id: 'conversation-1'
  },
  channelId: 'test',
  recipient: {
    id: 'agent'
  },
  serviceUrl: 'https://service.example',
  text: 'hello'
})

describe('AgentApplication rate limiting', () => {
  it('should not rate limit when rateLimit is omitted', async () => {
    let called = 0
    const app = new AgentApplication()
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(called, 2)
  })

  it('should not rate limit when rateLimit is empty', async () => {
    let called = 0
    const app = new AgentApplication({ rateLimit: [] })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(called, 2)
  })

  it('should throttle a turn when a user rule is exceeded', async () => {
    let called = 0
    const adapter = new RecordingTestAdapter()
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        activityTypes: [ActivityTypes.Message],
        limit: 1,
        windowMs: 60_000,
        message: 'Slow down.'
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), false)
    assert.equal(called, 1)
    assert.equal(adapter.sentActivities.length, 1)
    assert.equal(adapter.sentActivities[0].text, 'Slow down.')
  })

  it('should not allow concurrent first turns to bypass a new counter limit', async () => {
    let called = 0
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const results = await Promise.all([
      app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())),
      app.runInternal(new TurnContext(new TestAdapter(), createTestActivity()))
    ])

    assert.equal(results.filter(Boolean).length, 1)
    assert.equal(called, 1)
  })

  it('should not allow concurrent first turns to bypass a limit with legacy application storage', async () => {
    let called = 0
    const app = new AgentApplication({
      storage: new MemoryStorage(),
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const results = await Promise.all([
      app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())),
      app.runInternal(new TurnContext(new TestAdapter(), createTestActivity()))
    ])

    assert.equal(results.filter(Boolean).length, 1)
    assert.equal(called, 1)
  })

  it('should admit one concurrent first turn across two applications sharing a counter', async () => {
    const storage = new class extends MemoryStorageV2 {
      override async write<T extends object> (
        changes: Record<string, T>,
        options?: StorageWriteOptions
      ) {
        assert.equal(
          options?.mode,
          StorageWriteMode.CreateOnly,
          'A new counter requires a create-only write'
        )

        return await super.write(changes, options)
      }
    }()

    let called = 0
    const createApp = () => {
      const app = new AgentApplication({
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 1,
          windowMs: 60_000,
          storage,
          storageErrorBehavior: 'throw'
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {
        called++
      })

      return app
    }
    const firstApp = createApp()
    const secondApp = createApp()

    const results = await Promise.all([
      firstApp.runInternal(new TurnContext(new TestAdapter(), createTestActivity())),
      secondApp.runInternal(new TurnContext(new TestAdapter(), createTestActivity()))
    ])
    assert.equal(results.filter(Boolean).length, 1)
    assert.equal(called, 1)

    const key = 'rateLimit:0:user-1'
    const counters = await storage.read<{ count: number }>([key])
    assert.equal(counters[key].value?.count, 1)
  })

  it('should reset fixed windows over time', async () => {
    const clock = sinon.useFakeTimers()
    try {
      let called = 0
      const app = new AgentApplication({
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 1,
          windowMs: 1000
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {
        called++
      })

      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), false)
      await clock.tickAsync(1000)
      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
      assert.equal(called, 2)
    } finally {
      clock.restore()
    }
  })

  it('should reclaim an abandoned counter at its original window expiration', async (t) => {
    const clock = sinon.useFakeTimers()
    t.after(() => clock.restore())

    const backing: Record<string, string> = {}
    const storage = new MemoryStorageV2(backing)
    const writes = sinon.spy(storage, 'write')
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 2,
        windowMs: 1000,
        storage
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    const activity = createTestActivity()
    const otherActivity = createTestActivity()
    otherActivity.from!.id = 'user-2'
    const adapter = new TestAdapter()

    assert.equal(await app.runInternal(new TurnContext(adapter, activity)), true)
    assert.equal(writes.firstCall.args[1]?.ttl, 1)
    await clock.tickAsync(500)
    assert.equal(await app.runInternal(new TurnContext(adapter, activity)), true)
    assert.equal(writes.secondCall.args[1]?.ttl, 0.5)
    assert.equal(await app.runInternal(new TurnContext(adapter, otherActivity)), true)
    assert.deepEqual(Object.keys(backing), ['rateLimit:0:user-1', 'rateLimit:0:user-2'])

    await clock.tickAsync(500)
    assert.deepEqual(Object.keys(backing), ['rateLimit:0:user-2'])
  })

  it('should report retryAfterMs as time remaining in fixed window', async () => {
    const clock = sinon.useFakeTimers()
    try {
      let retryAfterMs = 0
      const app = new AgentApplication({
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 3,
          windowMs: 10_000,
          message: (_context, result) => {
            retryAfterMs = result.retryAfterMs
            return 'Slow down.'
          }
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {})

      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
      await clock.tickAsync(1000)
      assert.equal(await app.runInternal(new TurnContext(new RecordingTestAdapter(), createTestActivity())), false)
      assert.equal(retryAfterMs, 9000)
    } finally {
      clock.restore()
    }
  })

  it('should evaluate multiple rules in order and keep rule windows independent', async () => {
    let called = 0
    const adapter = new RecordingTestAdapter()
    const app = new AgentApplication({
      rateLimit: [
        {
          scope: context => context.activity.from?.id,
          activityTypes: [ActivityTypes.Message],
          limit: 100,
          windowMs: 60_000,
          message: 'User limited.'
        },
        {
          scope: context => context.activity.conversation?.id,
          limit: 1,
          windowMs: 60_000,
          message: 'Conversation limited.'
        }
      ]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), false)
    assert.equal(called, 1)
    assert.equal(adapter.sentActivities[0].text, 'Conversation limited.')
  })

  it('should not persist pending window updates when a later rule throttles', async () => {
    const storage = new RecordingStorage()
    const app = new AgentApplication({
      storage,
      rateLimit: [
        {
          scope: context => context.activity.from?.id,
          limit: 10,
          windowMs: 60_000
        },
        {
          scope: context => context.activity.conversation?.id,
          limit: 1,
          windowMs: 60_000
        }
      ]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), false)
    assert.equal(storage.getItem<{ count: number }>('rateLimit:0:user-1')?.count, 1)
  })

  it('should release earlier quota when a later counter conflicts and throttles the turn', async (t) => {
    const clock = sinon.useFakeTimers()
    t.after(() => clock.restore())

    const conversationKey = 'rateLimit:1:conversation-1'
    const storage = new class extends MemoryStorageV2 {
      override async write<T extends object> (
        changes: Record<string, T>,
        options?: StorageWriteOptions
      ) {
        if (Object.hasOwn(changes, conversationKey) && options?.mode === StorageWriteMode.CreateOnly) {
          // Simulate a backend that created the conversation counter after the read.
          clock.tick(1000)
          await super.write({ [conversationKey]: changes[conversationKey] }, options)
        }

        return await super.write(changes, options)
      }
    }()
    const app = new AgentApplication({
      storage,
      rateLimit: [
        {
          scope: context => context.activity.from?.id,
          limit: 1,
          windowMs: 60_000
        },
        {
          scope: context => context.activity.conversation?.id,
          limit: 1,
          windowMs: 60_000,
          storageErrorBehavior: 'allow',
          maxStorageRetries: 0
        }
      ]
    })
    let called = 0
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const reads = sinon.spy(storage, 'read')
    const writes = sinon.spy(storage, 'write')
    const adapter = new TestAdapter()
    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), false)
    assert.equal(called, 0)
    assert.equal(reads.getCalls().filter(call => call.args[0].includes(conversationKey)).length, 2)

    const userKey = 'rateLimit:0:user-1'
    const counters = await storage.read<{ count: number }>([userKey, conversationKey])
    assert.equal(counters[userKey].value?.count, 0)
    assert.equal(counters[conversationKey].value?.count, 1)

    const rollback = writes.lastCall.args
    assert.deepEqual(Object.keys(rollback[0]), [userKey])
    assert.equal(rollback[1]?.ttl, 59)

    const nextActivity = createTestActivity()
    nextActivity.conversation = { id: 'conversation-2' }
    assert.equal(await app.runInternal(new TurnContext(adapter, nextActivity)), true)
    assert.equal(called, 1)
  })

  it('should reread version conflicts and admit a turn only if its counter write succeeds', async () => {
    const key = 'rateLimit:0:user-1'
    const cases = [
      { maxStorageRetries: 0, conflicts: 1, allowed: false },
      { maxStorageRetries: 1, conflicts: 1, allowed: true },
      { maxStorageRetries: 1, conflicts: 2, allowed: false }
    ]

    for (const { maxStorageRetries, conflicts, allowed } of cases) {
      let writes = 0
      const storage = new class extends MemoryStorageV2 {
        override async write<T extends object> (
          changes: Record<string, T>,
          options?: StorageWriteOptions
        ) {
          if (options?.expectedVersion !== undefined) {
            writes++
            if (writes <= conflicts) {
              return { [key]: { key, status: StorageOperationStatus.ConditionNotMet } }
            }
          }

          return await super.write(changes, options)
        }
      }()
      await storage.write({ [key]: { count: 1, resetAt: Date.now() + 60_000 } })
      const reads = sinon.spy(storage, 'read')
      let retryAfterMs: number | undefined
      const app = new AgentApplication({
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 2,
          windowMs: 60_000,
          maxStorageRetries,
          storageErrorBehavior: 'allow',
          message: (_context, result) => {
            retryAfterMs = result.retryAfterMs
            return 'Counter busy.'
          },
          storage
        }]
      })
      let called = 0
      app.onActivity(ActivityTypes.Message, async () => {
        called++
      })

      assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), allowed)
      assert.equal(reads.callCount, conflicts + 1)
      assert.equal(writes, maxStorageRetries + 1)
      assert.equal(retryAfterMs, allowed ? undefined : 0)
      assert.equal(called, allowed ? 1 : 0)
      const counters = await storage.read<{ count: number }>([key])
      assert.equal(counters[key].value?.count, allowed ? 2 : 1)
    }
  })

  it('should not retry counter writes that already committed for the same turn', async () => {
    const storage = new FailsOnceForKeyStorage('rateLimit:1:conversation-1')
    const app = new AgentApplication({
      storage,
      rateLimit: [
        {
          scope: context => context.activity.from?.id,
          limit: 10,
          windowMs: 60_000
        },
        {
          scope: context => context.activity.conversation?.id,
          limit: 10,
          windowMs: 60_000
        }
      ]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(storage.getItem<{ count: number }>('rateLimit:0:user-1')?.count, 1)
    assert.equal(storage.getItem<{ count: number }>('rateLimit:1:conversation-1')?.count, 1)
  })

  it('should support a custom scope key and appliesTo predicate', async () => {
    let called = 0
    const adapter = new RecordingTestAdapter()
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => `tenant:${context.activity.channelData.tenantId}`,
        appliesTo: context => context.activity.channelData.rateLimit === true,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const skipped = createTestActivity()
    skipped.channelData = { tenantId: 'a', rateLimit: false }
    const counted = createTestActivity()
    counted.channelData = { tenantId: 'a', rateLimit: true }

    assert.equal(await app.runInternal(new TurnContext(adapter, skipped)), true)
    assert.equal(await app.runInternal(new TurnContext(adapter, counted)), true)
    assert.equal(await app.runInternal(new TurnContext(adapter, counted)), false)
    assert.equal(called, 2)
  })

  it('should support userAndConversation scope', async () => {
    let called = 0
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => {
          const userId = context.activity.from?.id
          const conversationId = context.activity.conversation?.id
          return userId && conversationId ? `${userId}:${conversationId}` : undefined
        },
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const sameUserSameConversation = createTestActivity()
    const sameUserDifferentConversation = createTestActivity()
    sameUserDifferentConversation.conversation!.id = 'conversation-2'

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), sameUserSameConversation)), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), sameUserSameConversation)), false)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), sameUserDifferentConversation)), true)
    assert.equal(called, 2)
  })

  it('should use application storage when rule storage is omitted', async () => {
    const storage = new RecordingStorage()
    const app = new AgentApplication({
      storage,
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), false)
    assert.equal(storage.readKeys.filter(key => key.startsWith('rateLimit:')).length, 2)
    assert.equal(storage.writeKeys.filter(key => key.startsWith('rateLimit:')).length, 1)
  })

  it('should use V2 application storage when rule storage is omitted', async () => {
    const app = new AgentApplication({
      storage: new MemoryStorageV2(),
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), false)
  })

  it('should enforce rate limits on new and expired versionless V2 counters', async (t) => {
    const clock = sinon.useFakeTimers()
    t.after(() => clock.restore())

    const storageErrorBehaviors: Array<'throw' | undefined> = [undefined, 'throw']
    for (const storageErrorBehavior of storageErrorBehaviors) {
      const storage = new class extends MemoryStorageV2 {
        override async read<T extends object> (keys: string[]) {
          const results = await super.read<T>(keys)

          return Object.fromEntries(
            Object.entries(results).map(([key, { version: _version, ...result }]) => [key, result])
          )
        }
      }()
      const existingKey = 'rateLimit:0:user-2'
      await storage.write({ [existingKey]: { count: 2, resetAt: Date.now() - 1 } })
      const app = new AgentApplication({
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 2,
          windowMs: 1000,
          storageErrorBehavior,
          storage
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {})

      for (const userId of ['user-1', 'user-2']) {
        const runTurn = () => {
          const activity = createTestActivity()
          activity.from!.id = userId

          return app.runInternal(new TurnContext(new TestAdapter(), activity))
        }

        assert.equal(await runTurn(), true)
        const concurrentTurns = await Promise.all([runTurn(), runTurn()])
        assert.equal(concurrentTurns.filter(Boolean).length, 1)
        assert.equal(await runTurn(), false)
      }

      const stored = await storage.read<{ count: number, resetAt: number }>([existingKey])
      assert.deepEqual(stored[existingKey].value, { count: 2, resetAt: Date.now() + 1000 })
      await clock.tickAsync(1000)
      assert.equal((await storage.read([existingKey]))[existingKey].status, StorageOperationStatus.NotFound)
    }
  })

  it('should expire rate-limit counters in configured legacy memory storage', async (t) => {
    const clock = sinon.useFakeTimers()
    t.after(() => clock.restore())

    for (const useRuleStorage of [false, true]) {
      const backing: Record<string, string> = {}
      const storage = new MemoryStorage(backing)
      const key = 'rateLimit:0:user-1'
      await storage.write({
        persistent: { value: 'keep' },
        [key]: { count: 1, resetAt: Date.now() + 1000 }
      })
      const app = new AgentApplication({
        storage: useRuleStorage ? undefined : storage,
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 2,
          windowMs: 1000,
          storage: useRuleStorage ? storage : undefined
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {})
      const runTurn = () => app.runInternal(new TurnContext(new TestAdapter(), createTestActivity()))

      assert.equal(await runTurn(), true)
      assert.equal(await runTurn(), false)
      assert.equal(JSON.parse(backing[key]).count, 2)
      await clock.tickAsync(1000)
      assert.deepEqual(Object.keys(backing), ['persistent'])
    }
  })

  it('should honor legacy memory storage wrappers even after resolving the V2 view', async () => {
    const methods: Array<'read' | 'write'> = ['read', 'write']
    for (const method of methods) {
      const storage = new MemoryStorage()
      const app = new AgentApplication({
        storage,
        rateLimit: [{
          scope: context => context.activity.from?.id,
          limit: 2,
          windowMs: 60_000
        }]
      })
      app.onActivity(ActivityTypes.Message, async () => {})
      const runTurn = () => app.runInternal(new TurnContext(new TestAdapter(), createTestActivity()))

      if (method === 'write') {
        assert.equal(await runTurn(), true)
      }

      const wrapped = sinon.spy(storage, method)
      assert.equal(await runTurn(), true)
      const keys = wrapped.getCalls().flatMap(({ args: [input] }) => (
        Array.isArray(input) ? input : Object.keys(input)
      ))

      assert.ok(keys.includes('rateLimit:0:user-1'), `Expected the wrapped ${method} to see the counter`)
    }
  })

  it('should prefer rule storage over application storage', async () => {
    const appStorage = new RecordingStorage()
    const ruleStorage = new RecordingStorage()
    const app = new AgentApplication({
      storage: appStorage,
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000,
        storage: ruleStorage
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {})

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), false)
    assert.equal(appStorage.readKeys.filter(key => key.startsWith('rateLimit:')).length, 0)
    assert.equal(appStorage.writeKeys.filter(key => key.startsWith('rateLimit:')).length, 0)
    assert.equal(ruleStorage.readKeys.filter(key => key.startsWith('rateLimit:')).length, 2)
    assert.equal(ruleStorage.writeKeys.filter(key => key.startsWith('rateLimit:')).length, 1)
  })

  it('should throttle when the configured scope key cannot be derived', async () => {
    let called = 0
    const adapter = new RecordingTestAdapter()
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    const activity = createTestActivity()
    activity.from = undefined

    assert.equal(await app.runInternal(new TurnContext(adapter, activity)), false)
    assert.equal(called, 0)
    assert.equal(adapter.sentActivities[0].text, 'Too many requests. Please try again later.')
  })

  it('should set a 429 invoke response when an invoke activity is throttled', async () => {
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.conversation?.id,
        limit: 1,
        windowMs: 60_000,
        message: 'Invoke limited.'
      }]
    })
    const activity = createTestActivity()
    activity.type = ActivityTypes.Invoke
    const allowedContext = new TurnContext(new TestAdapter(), activity)
    const throttledContext = new TurnContext(new TestAdapter(), activity)

    assert.equal(await app.runInternal(allowedContext), false)
    assert.equal(await app.runInternal(throttledContext), false)
    const invokeResponse = throttledContext.turnState.get<any>(INVOKE_RESPONSE_KEY)
    assert.equal(invokeResponse.value.status, StatusCodes.TOO_MANY_REQUESTS)
    assert.equal(invokeResponse.value.body.message, 'Invoke limited.')
  })

  it('should allow turns when storage fails and storageErrorBehavior is allow', async () => {
    let called = 0
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000,
        storageErrorBehavior: 'allow',
        storage: new ThrowingStorage()
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())), true)
    assert.equal(called, 1)
  })

  it('should throttle turns when storage fails and storageErrorBehavior is throttle', async () => {
    let called = 0
    const adapter = new RecordingTestAdapter()
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000,
        storage: new ThrowingStorage()
      }]
    })
    app.onActivity(ActivityTypes.Message, async () => {
      called++
    })

    assert.equal(await app.runInternal(new TurnContext(adapter, createTestActivity())), false)
    assert.equal(called, 0)
    assert.equal(adapter.sentActivities[0].text, 'Too many requests. Please try again later.')
  })

  it('should throw when storage fails and storageErrorBehavior is throw', async () => {
    const app = new AgentApplication({
      rateLimit: [{
        scope: context => context.activity.from?.id,
        limit: 1,
        windowMs: 60_000,
        storageErrorBehavior: 'throw',
        storage: new ThrowingStorage()
      }]
    })

    await assert.rejects(
      async () => await app.runInternal(new TurnContext(new TestAdapter(), createTestActivity())),
      /storage failed/
    )
  })
})
