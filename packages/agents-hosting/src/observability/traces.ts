// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { SpanNames, trace } from '@microsoft/agents-telemetry'
import { HostingMetrics } from './metrics'
import { Activity, ConversationReference } from '@microsoft/agents-activity'
import type { StorageProvider } from '../storage'
import { asStorageV2 } from '../storage/storageCompatibility'

export const AgentApplicationTraceDefinitions = {
  run: trace.define({
    name: SpanNames.AGENTS_APP_RUN,
    record: {
      authorized: false,
      activityType: 'unknown',
      channelId: 'unknown',
      activityName: 'unknown',
      routeMatched: false,
    },
    end ({ span, record, duration, error }) {
      const attributes = {
        'activity.type': record.activityType ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown'
      }

      span.setAttributes({
        'route.authorized': record.authorized,
        'route.matched': record.routeMatched,
        ...attributes,
        'activity.name': record.activityName ?? 'unknown'
      })

      HostingMetrics.turnsTotalCounter.add(1, attributes)
      HostingMetrics.turnDuration.record(duration, attributes)

      if (error) {
        HostingMetrics.turnsErrorsCounter.add(1, {
          'error.type': error instanceof Error ? error.constructor.name : typeof error
        })
      }
    }
  }),
  downloadFiles: trace.define({
    name: SpanNames.AGENTS_APP_DOWNLOAD_FILES,
    record: {
      attachmentsCount: 0,
    },
    end ({ span, record }) {
      span.setAttribute('agents.attachments.count', record.attachmentsCount ?? 0)
    }
  }),
  typingIndicator: trace.define({
    name: SpanNames.AGENTS_APP_TYPING_INDICATOR,
    record: {
      activityType: 'unknown',
      channelId: 'unknown',
      conversationId: 'unknown',
      notificationSequence: 0,
    },
    end ({ span, record }) {
      span.setAttributes({
        'activity.type': record.activityType,
        'activity.channel_id': record.channelId,
        'activity.conversation_id': record.conversationId,
        'typing.notification.sequence': record.notificationSequence,
      })
    }
  }),
  beforeTurn: trace.define({
    name: SpanNames.AGENTS_APP_BEFORE_TURN,
    record: {},
    end () {}
  }),
  routeHandler: trace.define({
    name: SpanNames.AGENTS_APP_ROUTE_HANDLER,
    record: {
      isInvoke: false,
      isAgentic: false,
    },
    end ({ span, record }) {
      span.setAttributes({
        'route.is_invoke': record.isInvoke,
        'route.is_agentic': record.isAgentic,
      })
    }
  }),
  afterTurn: trace.define({
    name: SpanNames.AGENTS_APP_AFTER_TURN,
    record: {},
    end () {}
  }),
}

export const TurnContextTraceDefinitions = {
  sendActivities: trace.define({
    name: SpanNames.TURN_SEND_ACTIVITIES,
    record: {
      activityCount: 0
    },
    actions: ({ span }) => ({
      recordActivity (activity: Activity) {
        span.addEvent('activity.sent', {
          'activity.id': activity.id ?? 'unknown',
          'activity.type': activity.type ?? 'unknown',
          'activity.delivery_mode': activity.deliveryMode ?? 'unknown'
        })
      }
    }),
    end ({ span, record }) {
      span.setAttribute('activity.count', record.activityCount)
    }
  }),
}

export const AgentClientTraceDefinitions = {
  postActivity: trace.define({
    name: SpanNames.AGENT_CLIENT_POST_ACTIVITY,
    record: {
      endpoint: '',
      clientId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      const attributes = {
        'target.endpoint': record.endpoint ?? 'unknown',
        'target.client_id': record.clientId ?? 'unknown',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      span.setAttributes(attributes)

      HostingMetrics.agentClientRequestsCounter.add(1, attributes)
      HostingMetrics.agentClientRequestDuration.record(duration, attributes)
    }
  }),
}

export const AdapterTraceDefinitions = {
  createConnectorClient: trace.define({
    name: SpanNames.ADAPTER_CREATE_CONNECTOR_CLIENT,
    record: {
      serviceUrl: '',
      scopes: [] as string[],
      activityIsAgentic: false,
    },
    end ({ span, record }) {
      span.setAttributes({
        service_url: record.serviceUrl ?? 'unknown',
        'auth.scopes': record.scopes ?? 'unknown',
      })

      if (record.activityIsAgentic !== undefined) {
        span.setAttribute('activity.is_agentic', record.activityIsAgentic)
      }
    }
  }),
  createUserTokenClient: trace.define({
    name: SpanNames.ADAPTER_CREATE_USER_TOKEN_CLIENT,
    record: {
      tokenServiceEndpoint: '',
      authScope: '',
    },
    end ({ span, record }) {
      span.setAttributes({
        'token.service.endpoint': record.tokenServiceEndpoint ?? 'unknown',
        'auth.scope': record.authScope ?? 'unknown',
      })
    }
  }),
  sendActivities: trace.define({
    name: SpanNames.ADAPTER_SEND_ACTIVITIES,
    record: {
      activityCount: 0,
    },
    actions: ({ span }) => ({
      recordActivity (activity: Activity) {
        span.addEvent('activity.sent', {
          'activity.id': activity.id ?? 'unknown',
          'activity.type': activity.type ?? 'unknown',
          'activity.channel_id': activity.channelId ?? 'unknown',
          'activity.conversation_id': activity.conversation?.id ?? 'unknown',
        })
        HostingMetrics.activitiesSentCounter.add(1, {
          'activity.type': activity.type ?? 'unknown',
          'activity.channel_id': activity.channelId ?? 'unknown',
          'activity.conversation_id': activity.conversation?.id ?? 'unknown',
        })
      }
    }),
    end ({ span, record }) {
      span.setAttributes({
        'activity.count': record.activityCount,
      })
    }
  }),
  process: trace.define({
    name: SpanNames.ADAPTER_PROCESS,
    record: {
      activity: Activity.fromObject({ type: 'unknown' }),
    },
    end ({ span, record, duration }) {
      const { activity } = record
      const attributes = {
        'activity.type': activity.type ?? 'unknown',
        'activity.channel_id': activity.channelId ?? 'unknown',
        'activity.delivery_mode': activity.deliveryMode ?? 'unknown',
        'activity.conversation_id': activity.conversation?.id ?? 'unknown',
      }

      span.setAttributes({
        ...attributes,
        'activity.is_agentic': activity.isAgenticRequest(),
      })

      HostingMetrics.adapterProcessDuration.record(duration, {
        'activity.type': attributes['activity.type'],
      })

      HostingMetrics.activitiesReceivedCounter.add(1, {
        'activity.type': attributes['activity.type'],
        'activity.channel_id': attributes['activity.channel_id']
      })
    }
  }),
  updateActivity: trace.define({
    name: SpanNames.ADAPTER_UPDATE_ACTIVITY,
    record: {
      activity: Activity.fromObject({ type: 'unknown' }),
    },
    end ({ span, record }) {
      span.setAttributes({
        'activity.id': record.activity.id ?? 'unknown',
        'activity.conversation_id': record.activity.conversation?.id ?? 'unknown',
      })

      HostingMetrics.activitiesUpdatedCounter.add(1, {
        'activity.channel_id': record.activity.channelId ?? 'unknown'
      })
    }
  }),
  deleteActivity: trace.define({
    name: SpanNames.ADAPTER_DELETE_ACTIVITY,
    record: {
      reference: {} as Partial<ConversationReference>,
    },
    end ({ span, record }) {
      const { reference } = record
      span.setAttributes({
        'activity.id': reference.activityId ?? 'unknown',
        'activity.conversation_id': reference.conversation?.id ?? 'unknown',
      })

      HostingMetrics.activitiesDeletedCounter.add(1, {
        'activity.channel_id': reference.channelId ?? 'unknown'
      })
    }
  }),
  continueConversation: trace.define({
    name: SpanNames.ADAPTER_CONTINUE_CONVERSATION,
    record: {
      botAppId: '',
      conversationId: '',
      isAgentic: false,
    },
    end ({ span, record }) {
      span.setAttributes({
        'bot.app_id': record.botAppId ?? 'unknown',
        'activity.conversation_id': record.conversationId ?? 'unknown',
        'activity.is_agentic': record.isAgentic,
      })
    }
  }),
}

export const ProactiveTraceDefinitions = {
  storeConversation: trace.define({
    name: SpanNames.PROACTIVE_STORE_CONVERSATION,
    record: {
      conversationId: '',
    },
    actions: ({ span }) => ({
      async link (storage: StorageProvider, key: string) {
        const item = ((await asStorageV2(storage).read([key]))?.[key]?.value ?? {}) as { __link?: unknown }
        return link(span, item)
      }
    }),
    end ({ span, record }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
      })
    }
  }),
  getConversation: trace.define({
    name: SpanNames.PROACTIVE_GET_CONVERSATION,
    record: {
      conversationId: '',
      found: false,
    },
    end ({ span, record }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
        'proactive.conversation_found': record.found,
      })
    }
  }),
  getConversationOrThrow: trace.define({
    name: SpanNames.PROACTIVE_GET_CONVERSATION_OR_THROW,
    record: {
      conversationId: '',
    },
    end ({ span, record }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
      })
    }
  }),
  deleteConversation: trace.define({
    name: SpanNames.PROACTIVE_DELETE_CONVERSATION,
    record: {
      conversationId: '',
    },
    end ({ span, record }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
      })
    }
  }),
  sendActivity: trace.define({
    name: SpanNames.PROACTIVE_SEND_ACTIVITY,
    record: {
      conversationId: '',
      channelId: '',
      activityType: '',
    },
    actions: ({ span }) => ({
      async link (storage: StorageProvider, key: string) {
        const item = ((await asStorageV2(storage).read([key]))?.[key]?.value ?? {}) as { __link?: unknown }
        link(span, item)
      }
    }),
    end ({ span, record, duration, error }) {
      const attributes = {
        'activity.channel_id': record.channelId ?? 'unknown',
        'activity.type': record.activityType ?? 'unknown'
      }

      span.setAttributes({
        ...attributes,
        'activity.conversation_id': record.conversationId ?? 'unknown',
      })

      const metricsAttributes = {
        ...attributes,
        operation: 'send.activity',
        'operation.success': error === undefined,
      }

      HostingMetrics.proactiveOperationCounter.add(1, metricsAttributes)
      HostingMetrics.proactiveOperationDuration.record(duration, metricsAttributes)
    }
  }),
  continueConversation: trace.define({
    name: SpanNames.PROACTIVE_CONTINUE_CONVERSATION,
    record: {
      conversationId: '',
      channelId: '',
      hasAutoSignIn: false,
    },
    actions: ({ span }) => ({
      async link (storage: StorageProvider, key: string) {
        const item = ((await asStorageV2(storage).read([key]))?.[key]?.value ?? {}) as { __link?: unknown }
        link(span, item)
      }
    }),
    end ({ span, record, duration, error }) {
      const attributes = {
        'activity.channel_id': record.channelId ?? 'unknown',
        'proactive.has_auto_sign_in': record.hasAutoSignIn,
      }

      span.setAttributes({
        ...attributes,
        'activity.conversation_id': record.conversationId ?? 'unknown',
      })

      const metricsAttributes = {
        ...attributes,
        operation: 'continue.conversation',
        'operation.success': error === undefined,
      }

      HostingMetrics.proactiveOperationCounter.add(1, metricsAttributes)
      HostingMetrics.proactiveOperationDuration.record(duration, metricsAttributes)
    }
  }),
  createConversation: trace.define({
    name: SpanNames.PROACTIVE_CREATE_CONVERSATION,
    record: {
      channelId: '',
      membersCount: 0,
      storeConversation: false,
      hasHandler: false,
    },
    end ({ span, record, duration, error }) {
      const attributes = {
        'activity.channel_id': record.channelId ?? 'unknown',
        'proactive.store_conversation': record.storeConversation,
        'proactive.has_handler': record.hasHandler,
      }

      span.setAttributes({
        ...attributes,
        'proactive.members_count': record.membersCount,
      })

      const metricsAttributes = {
        ...attributes,
        operation: 'create.conversation',
        'operation.success': error === undefined,
      }

      HostingMetrics.proactiveOperationCounter.add(1, metricsAttributes)
      HostingMetrics.proactiveOperationDuration.record(duration, metricsAttributes)
    }
  }),
}

export const ConnectorClientTraceDefinitions = {
  getConversations: trace.define({
    name: SpanNames.CONNECTOR_GET_CONVERSATIONS,
    record: {
      httpStatusCode: 'unknown',
    },
    end ({ record, duration }) {
      const attributes = {
        operation: 'get.conversations',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  getConversationMember: trace.define({
    name: SpanNames.CONNECTOR_GET_CONVERSATION_MEMBER,
    record: {
      httpStatusCode: 'unknown',
    },
    end ({ record, duration }) {
      const attributes = {
        operation: 'get.conversation.member',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  createConversation: trace.define({
    name: SpanNames.CONNECTOR_CREATE_CONVERSATION,
    record: {
      httpStatusCode: 'unknown',
    },
    end ({ record, duration }) {
      const attributes = {
        operation: 'create.conversation',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  replyToActivity: trace.define({
    name: SpanNames.CONNECTOR_REPLY_TO_ACTIVITY,
    record: {
      conversationId: '',
      activityId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
        'activity.id': record.activityId ?? 'unknown',
      })

      const attributes = {
        operation: 'reply.to.activity',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  sendToConversation: trace.define({
    name: SpanNames.CONNECTOR_SEND_TO_CONVERSATION,
    record: {
      conversationId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttribute('activity.conversation_id', record.conversationId ?? 'unknown')

      const attributes = {
        operation: 'send.to.conversation',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  updateActivity: trace.define({
    name: SpanNames.CONNECTOR_UPDATE_ACTIVITY,
    record: {
      conversationId: '',
      activityId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
        'activity.id': record.activityId ?? 'unknown',
      })

      const attributes = {
        operation: 'update.activity',
        'http.method': 'PUT',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  deleteActivity: trace.define({
    name: SpanNames.CONNECTOR_DELETE_ACTIVITY,
    record: {
      conversationId: '',
      activityId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'activity.conversation_id': record.conversationId ?? 'unknown',
        'activity.id': record.activityId ?? 'unknown',
      })

      const attributes = {
        operation: 'delete.activity',
        'http.method': 'DELETE',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  uploadAttachment: trace.define({
    name: SpanNames.CONNECTOR_UPLOAD_ATTACHMENT,
    record: {
      conversationId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttribute('activity.conversation_id', record.conversationId ?? 'unknown')

      const attributes = {
        operation: 'upload.attachment',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  getAttachmentInfo: trace.define({
    name: SpanNames.CONNECTOR_GET_ATTACHMENT_INFO,
    record: {
      attachmentId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttribute('attachment.id', record.attachmentId ?? 'unknown')

      const attributes = {
        operation: 'get.attachment.info',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
  getAttachment: trace.define({
    name: SpanNames.CONNECTOR_GET_ATTACHMENT,
    record: {
      attachmentId: '',
      viewId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'attachment.id': record.attachmentId ?? 'unknown',
        'view.id': record.viewId ?? 'unknown',
      })

      const attributes = {
        operation: 'get.attachment',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.connectorRequestsCounter.add(1, attributes)
      HostingMetrics.connectorRequestDuration.record(duration, attributes)
    }
  }),
}

export const StorageTraceDefinitions = {
  read: trace.define({
    name: SpanNames.STORAGE_READ,
    record: {
      keyCount: 0,
    },
    end ({ span, record, duration }) {
      const attributes = {
        'storage.operation': 'read',
        'storage.key.count': record.keyCount ?? 0
      }

      span.setAttributes(attributes)
      HostingMetrics.storageOperationDuration.record(duration, attributes)
    }
  }),
  write: trace.define({
    name: SpanNames.STORAGE_WRITE,
    record: {
      keyCount: 0,
    },
    end ({ span, record, duration }) {
      const attributes = {
        'storage.operation': 'write',
        'storage.key.count': record.keyCount ?? 0
      }

      span.setAttributes(attributes)
      HostingMetrics.storageOperationDuration.record(duration, attributes)
    }
  }),
  delete: trace.define({
    name: SpanNames.STORAGE_DELETE,
    record: {
      keyCount: 0,
    },
    end ({ span, record, duration }) {
      const attributes = {
        'storage.operation': 'delete',
        'storage.key.count': record.keyCount ?? 0
      }

      span.setAttributes(attributes)
      HostingMetrics.storageOperationDuration.record(duration, attributes)
    }
  }),
}

export const AuthenticationTraceDefinitions = {
  getAccessToken: trace.define({
    name: SpanNames.AUTHENTICATION_GET_ACCESS_TOKEN,
    record: {
      scope: '',
      method: 'unknown',
    },
    end ({ span, record, duration, error }) {
      const attributes = {
        'auth.scope': record.scope ?? 'unknown',
        'auth.method': record.method ?? 'unknown',
      }

      span.setAttributes(attributes)

      HostingMetrics.authTokenRequestsCounter.add(1, {
        'auth.method': attributes['auth.method'],
        'auth.success': error === undefined
      })

      HostingMetrics.authTokenDuration.record(duration, {
        'auth.method': attributes['auth.method']
      })
    }
  }),
  acquireTokenOnBehalfOf: trace.define({
    name: SpanNames.AUTHENTICATION_ACQUIRE_TOKEN_ON_BEHALF_OF,
    record: {
      scopes: [] as string[],
    },
    end ({ span, record, duration, error }) {
      const method = 'obo'
      span.setAttribute('auth.scopes', record.scopes)

      HostingMetrics.authTokenRequestsCounter.add(1, {
        'auth.method': method,
        'auth.success': error === undefined
      })

      HostingMetrics.authTokenDuration.record(duration, {
        'auth.method': method
      })
    }
  }),
  getAgenticInstanceToken: trace.define({
    name: SpanNames.AUTHENTICATION_GET_AGENTIC_INSTANCE_TOKEN,
    record: {
      agenticInstanceId: '',
    },
    end ({ span, record, duration, error }) {
      const method = 'agentic_instance'
      span.setAttribute('agentic.instance_id', record.agenticInstanceId ?? 'unknown')
      HostingMetrics.authTokenRequestsCounter.add(1, {
        'auth.method': method,
        'auth.success': error === undefined
      })

      HostingMetrics.authTokenDuration.record(duration, {
        'auth.method': method
      })
    }
  }),
  getAgenticUserToken: trace.define({
    name: SpanNames.AUTHENTICATION_GET_AGENTIC_USER_TOKEN,
    record: {
      agenticInstanceId: '',
      agenticUserId: '',
      scopes: [] as string[],
    },
    end ({ span, record, duration, error }) {
      const method = 'agentic_user'
      span.setAttributes({
        'agentic.instance_id': record.agenticInstanceId ?? 'unknown',
        'agentic.user_id': record.agenticUserId ?? 'unknown',
        'auth.scopes': record.scopes
      })
      HostingMetrics.authTokenRequestsCounter.add(1, {
        'auth.method': method,
        'auth.success': error === undefined
      })

      HostingMetrics.authTokenDuration.record(duration, {
        'auth.method': method
      })
    }
  }),
}

export const AuthorizationTraceDefinitions = {
  azureBotToken: trace.define({
    name: SpanNames.AUTHORIZATION_AZURE_BOT_TOKEN,
    record: {
      handlerId: '',
      connectionName: '',
    },
    end ({ span, record }) {
      span.setAttributes({
        'auth.handler.id': record.handlerId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
      })
    }
  }),
  azureBotOBOToken: trace.define({
    name: SpanNames.AUTHORIZATION_AZURE_BOT_OBO_TOKEN,
    record: {
      handlerId: '',
      connectionName: '',
      authScopes: [] as string[],
    },
    end ({ span, record }) {
      span.setAttributes({
        'auth.handler.id': record.handlerId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'auth.scopes': record.authScopes
      })
    }
  }),
  azureBotSignout: trace.define({
    name: SpanNames.AUTHORIZATION_AZURE_BOT_SIGNOUT,
    record: {
      handlerId: '',
      connectionName: '',
      channelId: '',
    },
    end ({ span, record }) {
      span.setAttributes({
        'auth.handler.id': record.handlerId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })
    }
  }),
  azureBotSignin: trace.define({
    name: SpanNames.AUTHORIZATION_AZURE_BOT_SIGNIN,
    record: {
      handlerId: '',
      status: 'unknown',
      statusReason: '',
      connectionName: '',
    },
    actions: ({ span }) => ({
      link (previous: unknown) {
        try {
          if (!span.isRecording()) {
            return
          }

          const current = getSpanLink(span.spanContext())
          if (!current) {
            return
          }

          const previousContext = getSpanLink(previous)
          if (previousContext) {
            span.addLink({ context: previousContext })
          }

          return current
        } catch {
          // Trace linking is best effort and must not interrupt sign-in.
        }
      }
    }),
    end ({ span, record }) {
      span.setAttributes({
        'auth.handler.id': record.handlerId ?? 'unknown',
        'auth.handler.status': record.status ?? 'unknown',
        'auth.handler.status.reason': record.statusReason ?? '',
        'auth.connection.name': record.connectionName ?? 'unknown',
      })
    }
  }),
  agenticToken: trace.define({
    name: SpanNames.AUTHORIZATION_AGENTIC_TOKEN,
    record: {
      handlerId: '',
      connectionName: '',
      authScopes: [] as string[],
    },
    end ({ span, record }) {
      span.setAttributes({
        'auth.handler.id': record.handlerId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'auth.scopes': record.authScopes
      })
    }
  }),
}

export const UserTokenClientTraceDefinitions = {
  getUserToken: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_GET_USER_TOKEN,
    record: {
      userId: '',
      connectionName: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'get.user.token',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  signOut: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_SIGN_OUT,
    record: {
      userId: '',
      connectionName: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'sign.out',
        'http.method': 'DELETE',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  getSignInResource: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_GET_SIGN_IN_RESOURCE,
    record: {
      connectionName: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttribute('auth.connection.name', record.connectionName ?? 'unknown')

      const attributes = {
        operation: 'get.sign.in.resource',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  exchangeToken: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_EXCHANGE_TOKEN,
    record: {
      userId: '',
      connectionName: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'exchange.token',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  getTokenOrSignInResource: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_GET_TOKEN_OR_SIGN_IN_RESOURCE,
    record: {
      userId: '',
      connectionName: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'get.token.or.sign.in.resource',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  getTokenStatus: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_GET_TOKEN_STATUS,
    record: {
      userId: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'get.token.status',
        'http.method': 'GET',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
  getAadTokens: trace.define({
    name: SpanNames.USER_TOKEN_CLIENT_GET_AAD_TOKENS,
    record: {
      userId: '',
      connectionName: '',
      channelId: '',
      httpStatusCode: 'unknown',
    },
    end ({ span, record, duration }) {
      span.setAttributes({
        'user.id': record.userId ?? 'unknown',
        'auth.connection.name': record.connectionName ?? 'unknown',
        'activity.channel_id': record.channelId ?? 'unknown',
      })

      const attributes = {
        operation: 'get.aad.tokens',
        'http.method': 'POST',
        'http.status_code': record.httpStatusCode ?? 'unknown'
      }

      HostingMetrics.userTokenClientRequestsCounter.add(1, attributes)
      HostingMetrics.userTokenClientRequestDuration.record(duration, attributes)
    }
  }),
}

type SpanLink = { traceId: string, spanId: string, traceFlags: number }

function getSpanLink (value: unknown): SpanLink | undefined {
  const { traceId, spanId, traceFlags } = (value ?? {}) as Partial<SpanLink>
  if (
    typeof traceId === 'string' && /^[0-9a-f]{32}$/i.test(traceId) && traceId !== '0'.repeat(32) &&
    typeof spanId === 'string' && /^[0-9a-f]{16}$/i.test(spanId) && spanId !== '0'.repeat(16) &&
    typeof traceFlags === 'number'
  ) {
    // Persist only the serializable fields used to link the next turn.
    return { traceId, spanId, traceFlags }
  }
}

/**
 * Adds a link to the span in the item and returns the updated item with the new link context.
 * @remarks
 * - **Parent to child**: use the returned item to 'link' future child spans.
 * - **Parent to children**: use the original item  to 'link' future child spans. Ignore the returned item.
 */
function link <T extends { __link?: unknown }> (span: any, item?: T) {
  if (item?.__link) {
    span.addLink({ context: item.__link })
  }

  return {
    ...(item ?? {}),
    __link: span.spanContext()
  } as T
}
