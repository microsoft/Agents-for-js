import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import { Activity, ActivityTreatments, Channels } from '@microsoft/agents-activity'
import { CloudAdapter, ConnectorClient, TurnContext } from '../../../src'

const serviceUrl = 'https://connector.example'
const activityUrl = serviceUrl + '/v3/conversations/group/activities/sent-id'
const targetedQuery = '?isTargetedActivity=true'

function createTurn (t: TestContext, channelId = Channels.Msteams) {
  const requests: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    requests.push(new Request(url, options))
    return Response.json({ id: 'sent-id' })
  })

  const adapter = new CloudAdapter()
  const incoming = Activity.fromObject({
    type: 'message',
    id: 'incoming-id',
    from: { id: 'sender' },
    recipient: { id: 'agent' },
    conversation: { id: 'group', isGroup: true },
    channelId,
    serviceUrl
  })
  const context = new TurnContext(adapter, incoming)
  context.turnState.set(adapter.ConnectorClientKey, ConnectorClient.createClientWithToken(serviceUrl, 'token'))

  return { context, requests }
}

async function checkUpdate (t: TestContext, options: {
  channel: Channels
  targeted: boolean
  recipient?: string
  query: string
}): Promise<void> {
  const { channel, targeted, recipient, query } = options
  const { context, requests } = createTurn(t, channel)
  context.activity.makeTargetedActivity()
  const bytes = Buffer.from([1, 2, 3])
  const update = Activity.fromObject({
    id: 'sent-id',
    type: 'message',
    text: 'replacement',
    attachments: [{ contentType: 'image/png', content: bytes }],
    recipient: recipient ? { id: recipient } : undefined,
    entities: targeted ? [{ type: 'activityTreatment', treatment: ActivityTreatments.Targeted }] : []
  })
  const originalRecipient = update.recipient
  context.onUpdateActivity(async (_, activity, next) => {
    assert.equal(activity.recipient?.id, recipient ?? 'sender')
    activity.text = 'edited by hook'
    await next()
    assert.equal(activity.recipient?.id, recipient ?? 'sender')
  })

  await context.updateActivity(update)

  assert.equal(requests.length, 1)
  const [request] = requests
  assert.equal(request.method, 'PUT')
  assert.equal(request.url, activityUrl + query)
  const body = await request.json()
  assert.equal(body.text, 'edited by hook')
  assert.deepEqual(body.entities, update.entities)
  assert.equal(Object.hasOwn(body, 'recipient'), !query)
  if (!query) {
    assert.equal(body.recipient.id, recipient ?? 'sender')
  }
  assert.deepEqual(body.attachments[0].content, bytes.toJSON())
  assert.equal(update.attachments?.[0].content, bytes)
  assert.equal(update.recipient, originalRecipient)
  assert.equal(update.text, 'replacement')
}

async function checkDeleteById (
  t: TestContext,
  channel: Channels,
  flag: boolean | undefined,
  query: string
): Promise<void> {
  const { context, requests } = createTurn(t, channel)
  context.activity.makeTargetedActivity()
  context.onDeleteActivity(async (_, reference, next) => {
    assert.equal(reference.activityId, 'stored-id')
    assert.equal(reference.isTargetedActivity, flag)
    assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(reference)), 'isTargetedActivity'), false)
    reference.activityId = 'sent-id'
    await next()
  })

  if (flag === undefined) {
    await context.deleteActivity('stored-id')
  } else {
    await context.deleteActivity('stored-id', flag)
  }

  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'DELETE')
  assert.equal(requests[0].url, activityUrl + query)
  assert.equal(requests[0].body, null)
}

async function checkInvalidDeleteId (t: TestContext, id: string | null | undefined): Promise<void> {
  const { context, requests } = createTurn(t)
  const hook = t.mock.fn(async () => {})
  context.onDeleteActivity(hook)

  await assert.rejects(context.deleteActivity(id as string, true), /activityId must be a non-empty string/)
  assert.equal(hook.mock.callCount(), 0)
  assert.equal(requests.length, 0)
}

describe('targeted activity operations', () => {
  describe('update operations', () => {
    it('updates a targeted Teams activity with an explicit recipient', async (t) => {
      await checkUpdate(t, {
        channel: Channels.Msteams, targeted: true, recipient: 'target-user', query: targetedQuery
      })
    })

    it('updates a targeted Teams activity without an explicit recipient', async (t) => {
      await checkUpdate(t, { channel: Channels.Msteams, targeted: true, query: targetedQuery })
    })

    it('sends an ordinary Teams update during a targeted turn', async (t) => {
      await checkUpdate(t, { channel: Channels.Msteams, targeted: false, query: '' })
    })

    it('preserves the recipient and omits the Teams query for a targeted Web Chat update', async (t) => {
      await checkUpdate(t, { channel: Channels.Webchat, targeted: true, recipient: 'target-user', query: '' })
    })

    it('allows hooks to short-circuit update targeted operation', async (t) => {
      const { context, requests } = createTurn(t)
      context.onUpdateActivity(async () => {})
      const update = Activity.fromObject({ type: 'message', id: 'sent-id' }).withTargetedRecipient('user')

      await context.updateActivity(update)

      assert.equal(requests.length, 0)
    })
  })

  describe('delete operations', () => {
    const targetedReference = {
      serviceUrl,
      conversation: { id: 'group' },
      activityId: 'sent-id',
      isTargetedActivity: true
    }

    it('uses the Teams turn for a targeted delete when the reference omits the channel', async (t) => {
      const { context, requests } = createTurn(t, Channels.Msteams)
      await context.adapter.deleteActivity(context, targetedReference)

      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, activityUrl + targetedQuery)
    })

    it('uses the Web Chat turn for a targeted delete when the reference omits the channel', async (t) => {
      const { context, requests } = createTurn(t, Channels.Webchat)
      await context.adapter.deleteActivity(context, targetedReference)

      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, activityUrl)
    })

    it('honors an explicit Web Chat channel on a delete reference during a Teams turn', async (t) => {
      const { context, requests } = createTurn(t, Channels.Msteams)
      await context.adapter.deleteActivity(context, { ...targetedReference, channelId: Channels.Webchat })

      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, activityUrl)
    })

    it('deletes a Teams activity by ID with targeting enabled', async (t) => {
      await checkDeleteById(t, Channels.Msteams, true, targetedQuery)
    })

    it('deletes a Teams activity by ID with targeting disabled', async (t) => {
      await checkDeleteById(t, Channels.Msteams, false, '')
    })

    it('sends an ordinary Teams delete when the targeting flag is omitted', async (t) => {
      await checkDeleteById(t, Channels.Msteams, undefined, '')
    })

    it('omits the Teams query when deleting a Web Chat activity with targeting enabled', async (t) => {
      await checkDeleteById(t, Channels.Webchat, true, '')
    })

    it('uses the targeting and channel on the supplied delete reference', async (t) => {
      const { context, requests } = createTurn(t, Channels.Webchat)
      const reference = context.activity.getConversationReference()
      reference.channelId = Channels.Msteams
      reference.activityId = 'sent-id'
      reference.isTargetedActivity = true

      await context.deleteActivity(reference)

      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, activityUrl + targetedQuery)
    })

    it('allows hooks to short-circuit delete targeted operation', async (t) => {
      const { context, requests } = createTurn(t)
      context.onDeleteActivity(async () => {})
      await context.deleteActivity('sent-id', true)

      assert.equal(requests.length, 0)
    })

    it('keeps targeting when an adapter forwards a shallow copy of the delete reference', async (t) => {
      const { context, requests } = createTurn(t)
      context.onDeleteActivity(async (ctx, reference) => {
        assert.equal(Object.assign({}, reference).isTargetedActivity, true)
        await ctx.adapter.deleteActivity(ctx, { ...reference })
      })

      await context.deleteActivity('sent-id', true)

      assert.equal(requests.length, 1)
      assert.equal(requests[0].url, activityUrl + targetedQuery)
    })

    it('rejects an undefined activity ID before delete hooks run', async (t) => {
      await checkInvalidDeleteId(t, undefined)
    })

    it('rejects a null activity ID before delete hooks run', async (t) => {
      await checkInvalidDeleteId(t, null)
    })

    it('rejects an empty activity ID before delete hooks run', async (t) => {
      await checkInvalidDeleteId(t, '')
    })

    it('rejects a whitespace-only activity ID before delete hooks run', async (t) => {
      await checkInvalidDeleteId(t, '   ')
    })
  })
})
