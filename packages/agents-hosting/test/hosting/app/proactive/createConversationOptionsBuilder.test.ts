// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { strict as assert } from 'assert'
import { describe, it } from 'node:test'
import {
  CreateConversationOptionsBuilder
} from '../../../../src/app/proactive/createConversationOptionsBuilder'
import { AzureBotScope } from '../../../../src/app/proactive/createConversationOptions'

describe('CreateConversationOptionsBuilder', () => {
  describe('default service URL synthesis', () => {
    for (const channelId of ['attacker.invalid/', 'attacker.invalid?', 'attacker.invalid#']) {
      it(`rejects injected channel ${JSON.stringify(channelId)} before creating options`, () => {
        assert.throws(
          () => CreateConversationOptionsBuilder.create('client-id', channelId),
          /single ASCII DNS label/
        )
      })
    }

    it('preserves an explicit service URL for a custom channel', () => {
      const options = CreateConversationOptionsBuilder
        .create('client-id', 'custom_channel', 'https://custom.example.invalid/')
        .withUser('user-1')
        .build()

      assert.equal(options.serviceUrl, 'https://custom.example.invalid/')
    })
  })

  describe('build()', () => {
    it('throws if withUser() was never called (no members)', () => {
      assert.throws(
        () => CreateConversationOptionsBuilder.create('client-id', 'msteams').build(),
        /members/
      )
    })

    it('throws if withTeamsChannelId() was called but withActivity() was not', () => {
      assert.throws(
        () => CreateConversationOptionsBuilder.create('client-id', 'msteams')
          .withUser('user-1')
          .withTenantId('tenant-1')
          .withTeamsChannelId('19:channel@thread.tacv2')
          .build(),
        /activity/
      )
    })

    it('does not throw when withTeamsChannelId() and withActivity() are both set', () => {
      assert.doesNotThrow(
        () => CreateConversationOptionsBuilder.create('client-id', 'msteams')
          .withUser('user-1')
          .withTenantId('tenant-1')
          .withTeamsChannelId('19:channel@thread.tacv2')
          .withActivity({ text: 'hello' })
          .build()
      )
    })

    it('parameters.activity from create() overload satisfies Teams channel requirement', () => {
      assert.doesNotThrow(
        () => CreateConversationOptionsBuilder.create('client-id', 'msteams', undefined, {
          activity: { type: 'message', text: 'hello' } as any,
        })
          .withUser('user-1')
          .withTenantId('tenant-1')
          .withTeamsChannelId('19:channel@thread.tacv2')
          .build()
      )
    })

    it('omits parameters.activity when withActivity() is not called', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.parameters.activity, undefined)
    })

    it('defaults scope to AzureBotScope when not explicitly set', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.scope, AzureBotScope)
    })

    it('defaults storeConversation to false when not set', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.storeConversation, false)
    })

    it('sets identity.aud to agentClientId', () => {
      const opts = CreateConversationOptionsBuilder.create('my-client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.identity.aud, 'my-client-id')
    })

    it('sets channelId', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.channelId, 'msteams')
    })

    it('sets parameters.agent.id to agentClientId', () => {
      const opts = CreateConversationOptionsBuilder.create('my-client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.parameters.agent?.id, 'my-client-id')
    })
  })

  describe('create() — claims overload', () => {
    it('accepts a ConversationClaims object and sets identity', () => {
      const opts = CreateConversationOptionsBuilder
        .create({ aud: 'my-client-id', tid: 'tenant-1' }, 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.identity.aud, 'my-client-id')
      const identity = opts.identity as { tid?: string }
      assert.equal(identity.tid, 'tenant-1')
    })

    it('sets parameters.agent.id from claims.aud', () => {
      const opts = CreateConversationOptionsBuilder
        .create({ aud: 'my-client-id' }, 'msteams')
        .withUser('user-1')
        .build()
      assert.equal(opts.parameters.agent?.id, 'my-client-id')
    })
  })

  describe('withUser()', () => {
    it('sets parameters.members', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .build()
      assert.ok(opts.parameters.members?.some((m) => m.id === 'user-1'))
    })
  })

  describe('withTenantId()', () => {
    it('sets parameters.tenantId', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withTenantId('tenant-99')
        .build()
      assert.equal(opts.parameters.tenantId, 'tenant-99')
    })

    it('sets channelData.tenant.id on msteams channel', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withTenantId('tenant-99')
        .build()
      const channelData = opts.parameters.channelData as { tenant?: { id?: string } }
      assert.equal(channelData?.tenant?.id, 'tenant-99')
    })

    it('does not set channelData.tenant on non-Teams channels', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'directline')
        .withUser('user-1')
        .withTenantId('tenant-99')
        .build()
      const channelData = opts.parameters.channelData as { tenant?: unknown }
      assert.equal(channelData?.tenant, undefined)
    })
  })

  describe('withTeamsChannelId()', () => {
    it('sets isGroup=true and channelData.channel.id on msteams', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withTeamsChannelId('teams-ch-1')
        .withActivity({ text: 'hello' })
        .build()
      assert.equal(opts.parameters.isGroup, true)
      const channelData = opts.parameters.channelData as { channel?: { id?: string } }
      assert.equal(channelData?.channel?.id, 'teams-ch-1')
    })

    it('does nothing on non-Teams channels', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'directline')
        .withUser('user-1')
        .withTeamsChannelId('teams-ch-1')
        .build()
      assert.equal(opts.parameters.isGroup, undefined)
      const channelData = opts.parameters.channelData as { channel?: unknown }
      assert.equal(channelData?.channel, undefined)
    })
  })

  describe('withActivity()', () => {
    it('sets parameters.activity', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withActivity({ text: 'hello' })
        .build()
      assert.equal(opts.parameters.activity?.text, 'hello')
    })

    it("defaults activity.type to 'message' when not set", () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withActivity({ text: 'hello' })
        .build()
      assert.equal(opts.parameters.activity?.type, 'message')
    })
  })

  describe('withScope()', () => {
    it('overrides the default AzureBotScope', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withScope('https://custom.scope/')
        .build()
      assert.equal(opts.scope, 'https://custom.scope/')
    })
  })

  describe('withChannelData()', () => {
    it('merges rather than replaces when called twice', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .withChannelData({ foo: 'bar' })
        .withChannelData({ baz: 'qux' })
        .build()
      const cd = opts.parameters.channelData as any
      assert.equal(cd.foo, 'bar')
      assert.equal(cd.baz, 'qux')
    })
  })

  describe('storeConversation()', () => {
    it('sets storeConversation: true on the result', () => {
      const opts = CreateConversationOptionsBuilder.create('client-id', 'msteams')
        .withUser('user-1')
        .storeConversation(true)
        .build()
      assert.equal(opts.storeConversation, true)
    })
  })
})
