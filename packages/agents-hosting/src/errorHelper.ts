// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { AgentErrorDefinition } from '@microsoft/agents-activity'

/** Error definitions used by the hosting package. */
export const Errors: { [key: string]: AgentErrorDefinition } = {
  // ============================================================================
  // TurnContext and Activity Errors (-120000 to -120090)
  // ============================================================================

  /**
     * Error thrown when TurnContext parameter is missing.
     */
  MissingTurnContext: {
    code: -120000,
    description: 'Missing TurnContext parameter'
  },

  /**
     * Error thrown when TurnContext does not include an activity.
     */
  TurnContextMissingActivity: {
    code: -120010,
    description: 'TurnContext does not include an activity'
  },

  /**
     * Error thrown when activity is missing its type property.
     */
  ActivityMissingType: {
    code: -120020,
    description: 'Activity is missing its type'
  },

  /**
     * Error thrown when activity parameter is invalid.
     */
  InvalidActivityObject: {
    code: -120030,
    description: 'Invalid activity object'
  },

  /**
     * Error thrown when activity is required but not provided.
     */
  ActivityRequired: {
    code: -120040,
    description: 'Activity is required.'
  },

  /**
     * Error thrown when activity parameter is required but missing.
     */
  ActivityParameterRequired: {
    code: -120050,
    description: 'activity parameter required'
  },

  /**
     * Error thrown when activity array is empty.
     */
  EmptyActivitiesArray: {
    code: -120060,
    description: 'Expecting one or more activities, but the array was empty.'
  },

  /**
     * Error thrown when activities parameter is required but missing.
     */
  ActivitiesParameterRequired: {
    code: -120070,
    description: 'activities parameter required'
  },

  /**
     * Error thrown when attempting to set TurnContext.responded to false.
     */
  CannotSetRespondedToFalse: {
    code: -120080,
    description: "TurnContext: cannot set 'responded' to a value of 'false'.",
  },

  /**
     * Error thrown when context parameter is required but missing.
     */
  ContextParameterRequired: {
    code: -120090,
    description: 'context parameter required'
  },

  // ============================================================================
  // Channel and Conversation Errors (-120100 to -120240)
  // ============================================================================

  /**
     * Error thrown when channelId is required but missing.
     */
  ChannelIdRequired: {
    code: -120100,
    description: 'channelId is required.'
  },

  /**
     * Error thrown when conversationId is required but missing.
     */
  ConversationIdRequired: {
    code: -120110,
    description: 'conversationId is required.'
  },

  /**
     * Error thrown when conversation reference object is invalid.
     */
  InvalidConversationReference: {
    code: -120120,
    description: 'Invalid conversation reference object'
  },

  /**
     * Error thrown when continueConversation receives invalid conversation reference.
     */
  ContinueConversationInvalidReference: {
    code: -120130,
    description: 'continueConversation: Invalid conversation reference object'
  },

  /**
     * Error thrown when context is required but missing.
     */
  ContextRequired: {
    code: -120140,
    description: 'context is required'
  },

  /**
     * Error thrown when both userId and conversationId are required.
     */
  UserIdAndConversationIdRequired: {
    code: -120150,
    description: 'userId and conversationId are required'
  },

  /**
     * Error thrown when both conversationId and activityId are required.
     */
  ConversationIdAndActivityIdRequired: {
    code: -120160,
    description: 'conversationId and activityId are required'
  },

  /** Error thrown when a delete operation specifies a missing or blank activity ID. */
  ActivityIdRequired: {
    code: -120165,
    description: 'activityId must be a non-empty string'
  },

  /**
     * Error thrown when serviceUrl must be a non-empty string.
     */
  ServiceUrlRequired: {
    code: -120170,
    description: 'serviceUrl must be a non-empty string'
  },

  /**
    * Error thrown when the outbound service URL is denied by the configured host policy.
    */
  OutboundServiceUrlNotAllowed: {
    code: -120175,
    description: 'serviceUrl host is not in the configured allowed hosts.'
  },

  /**
     * Error thrown when conversationParameters must be defined.
     */
  ConversationParametersRequired: {
    code: -120180,
    description: 'conversationParameters must be defined'
  },

  /**
     * Error thrown when activity.channelId is missing.
     */
  MissingActivityChannelId: {
    code: -120190,
    description: 'missing activity.channelId'
  },

  /**
     * Error thrown when activity.from.id is missing.
     */
  MissingActivityFromId: {
    code: -120200,
    description: 'missing activity.from.id'
  },

  /**
     * Error thrown when activity.conversation.id is missing.
     */
  MissingActivityConversationId: {
    code: -120210,
    description: 'missing activity.conversation.id'
  },

  /**
     * Error thrown when context.activity.channelId is missing.
     */
  MissingContextActivityChannelId: {
    code: -120220,
    description: 'missing context.activity.channelId'
  },

  MissingContextActivityRecipientId: {
    code: -120221,
    description: 'missing context.activity.recipient.id'
  },

  MissingContextActivityConversationId: {
    code: -120222,
    description: 'missing context.activity.conversation.id'
  },

  MissingContextActivityFromId: {
    code: -120223,
    description: 'missing context.activity.from.id'
  },

  /**
     * Error thrown when both channelId and from.id are required for operation.
     */
  ChannelIdAndFromIdRequired: {
    code: -120230,
    description: "Both 'activity.channelId' and 'activity.from.id' are required for this operation.",
  },

  /**
     * Error thrown when both channelId and from.id are required for signout.
     */
  ChannelIdAndFromIdRequiredForSignout: {
    code: -120240,
    description: "Both 'activity.channelId' and 'activity.from.id' are required to perform signout.",
  },

  // ============================================================================
  // Attachment Errors (-120250 to -120291)
  // ============================================================================

  /**
     * Error thrown when attachmentData is required but missing.
     */
  AttachmentDataRequired: {
    code: -120250,
    description: 'attachmentData is required'
  },

  /**
     * Error thrown when attachmentId is required but missing.
     */
  AttachmentIdRequired: {
    code: -120260,
    description: 'attachmentId is required'
  },

  /**
     * Error thrown when attachment is null or undefined.
     */
  AttachmentNullOrUndefined: {
    code: -120265,
    description: 'attachment cannot be null or undefined.'
  },

  /**
     * Error thrown when viewId is required but missing.
     */
  ViewIdRequired: {
    code: -120270,
    description: 'viewId is required'
  },

  /**
     * Error thrown when headers must be provided.
     */
  HeadersRequired: {
    code: -120280,
    description: 'Headers must be provided.'
  },

  /**
     * Error thrown when request.body parameter is required.
     */
  RequestBodyParameterRequired: {
    code: -120290,
    description: 'request.body parameter required'
  },

  /**
   * Error thrown when HttpClient is given a relative URL without a configured base URL.
   */
  HttpClientRelativeUrlRequiresBaseUrl: {
    code: -120291,
    description: 'HttpClient requires baseURL when using a relative URL: {url}'
  },

  AttachmentDownloadRedirectLimit: {
    code: -120292,
    description: 'Attachment download exceeded the maximum of 50 redirects.'
  },

  AttachmentDownloadInvalidRedirect: {
    code: -120293,
    description: 'Attachment download returned an invalid redirect URL.'
  },

  // ============================================================================
  // Connection and Authentication Errors (-120300 to -120599)
  // ============================================================================

  /**
     * Error thrown when a connection is not found in environment.
     */
  ConnectionNotFoundInEnvironment: {
    code: -120300,
    description: 'Connection "{connectionName}" not found in environment connections.'
  },

  /**
     * Error thrown when no default connection is found in environment.
     */
  NoDefaultConnectionFound: {
    code: -120310,
    description: 'No default connection found in environment connections.'
  },

  /**
     * Error thrown when ClientId is required in production.
     */
  ClientIdRequiredInProduction: {
    code: -120320,
    description: 'ClientId required in production'
  },

  /**
     * Error thrown when ClientId is not found for connection.
     */
  ClientIdNotFoundForConnection: {
    code: -120330,
    description: 'ClientId not found for connection: {connectionName}'
  },

  /**
     * Error thrown when connector client cannot be created for agentic user.
     */
  CannotCreateConnectorClientForAgenticUser: {
    code: -120340,
    description: 'Could not create connector client for agentic user'
  },

  /**
     * Error thrown when connection is not found by name.
     */
  ConnectionNotFound: {
    code: -120350,
    description: 'Connection not found: {connectionName}'
  },

  /**
     * Error thrown when no connections are found in configuration.
     */
  NoConnectionsFoundInConfiguration: {
    code: -120360,
    description: 'No connections found for this Agent in the Connections Configuration.'
  },

  /**
     * Error thrown when connections option is not available in app options.
     */
  ConnectionsOptionNotAvailable: {
    code: -120370,
    description: "The 'connections' option is not available in the app options. Ensure that the app is properly configured.",
  },

  /**
     * Error thrown when connection settings must be provided.
     */
  ConnectionSettingsRequired: {
    code: -120380,
    description: 'Connection settings must be provided for this operation.'
  },

  ConnectionSettingsRequiredForGetAccessTokenScope: {
    code: -120381,
    description: 'Connection settings must be provided to constructor when calling getAccessToken(scope)'
  },

  ConnectionSettingsRequiredForAcquireTokenOnBehalfOf: {
    code: -120382,
    description: 'Connection settings must be provided to constructor when calling acquireTokenOnBehalfOf(scopes, oboAssertion)'
  },

  FailedToAcquireTokenOnBehalfOf: {
    code: -120383,
    description: 'Failed to acquire token on behalf of user'
  },

  ConnectionSettingsRequiredForGetAgenticInstanceToken: {
    code: -120384,
    description: 'Connection settings must be provided when calling getAgenticInstanceToken'
  },

  FailedToAcquireInstanceTokenForAgentInstance: {
    code: -120385,
    description: 'Failed to acquire instance token for agent instance: {agentAppInstanceId}'
  },

  FailedToAcquireInstanceTokenForUserToken: {
    code: -120386,
    description: 'Failed to acquire instance token for user token: {agentAppInstanceId}'
  },

  ConnectionSettingsRequiredForGetAgenticApplicationToken: {
    code: -120387,
    description: 'Connection settings must be provided when calling getAgenticApplicationToken'
  },

  IdpmResourceAbsoluteUriRequired: {
    code: -120388,
    description: 'idpmResource must be a valid absolute URI'
  },

  FailedToAcquireTokenViaIdentityProxyManagerForAgentInstance: {
    code: -120389,
    description: 'Failed to acquire token via IdentityProxyManager for agent instance: {agentAppInstanceId}'
  },

  /**
     * Error thrown when identity is required to get token provider.
     */
  IdentityRequiredForTokenProvider: {
    code: -120390,
    description: 'Identity is required to get the token provider.'
  },

  /**
   * Error thrown when an MSAL HTTP request cannot be completed.
   */
  MsalHttpRequestFailed: {
    code: -120391,
    description: 'MSAL HTTP request failed: {message}'
  },

  /**
   * Error thrown when a delegated token credential's provider returns a response without a usable token.
   */
  NullTokenResponse: {
    code: -120393,
    description: 'The token response provider returned a null response or a response without a token.'
  },

  /**
   * Error thrown when an MSAL HTTP response body cannot be parsed as JSON.
   */
  MsalResponseUnparsable: {
    code: -120392,
    description: 'MSAL returned an unparsable response body'
  },

  /**
   * Error thrown when a security-sensitive boolean configuration value is invalid.
   */
  InvalidBooleanConfigurationValue: {
    code: -120394,
    description: 'Configuration source "{sourceName}" returned an invalid boolean for "{path}". Expected one of true/false/1/0.'
  },

  FailedToAcquireTokenUsingCertificate: {
    code: -120395,
    description: 'Failed to acquire token using certificate'
  },

  FailedToAcquireTokenUsingClientSecret: {
    code: -120396,
    description: 'Failed to acquire token using client secret'
  },

  FailedToAcquireTokenUsingFICClientAssertion: {
    code: -120397,
    description: 'Failed to acquire token using FIC client assertion'
  },

  FailedToAcquireTokenUsingWIDClientAssertion: {
    code: -120398,
    description: 'Failed to acquire token using WID client assertion'
  },

  FailedToAcquireExternalTokenForFICClientAssertion: {
    code: -120399,
    description: 'Failed to acquire external token for FIC client assertion'
  },

  /**
     * Error thrown when audience and service URL are required for token provider.
     */
  AudienceAndServiceUrlRequiredForTokenProvider: {
    code: -120400,
    description: 'Audience and Service URL are required to get the token provider.'
  },

  /**
     * Error thrown when no connection found for audience and service URL.
     */
  NoConnectionForAudienceAndServiceUrl: {
    code: -120410,
    description: 'No connection found for audience: {audience} and serviceUrl: {serviceUrl}'
  },

  /**
     * Error thrown when invalid token is provided.
     */
  InvalidToken: {
    code: -120420,
    description: 'invalid token'
  },

  /**
     * Error thrown when invalid parameters for exchangeToken method.
     */
  InvalidExchangeTokenParameters: {
    code: -120430,
    description: 'Invalid parameters for exchangeToken method.'
  },

  /**
     * Error thrown when invalid authConfig is provided.
     */
  InvalidAuthConfig: {
    code: -120440,
    description: 'Invalid authConfig.'
  },

  /**
     * Error thrown when failed to acquire token.
     */
  FailedToAcquireToken: {
    code: -120450,
    description: 'Failed to acquire token'
  },

  /**
     * Error thrown when failed to acquire instance token.
     */
  FailedToAcquireInstanceToken: {
    code: -120460,
    description: 'Failed to acquire instance token'
  },

  /**
     * Error thrown when userTokenClient is not available in adapter.
     */
  UserTokenClientNotAvailable: {
    code: -120470,
    description: "The 'userTokenClient' is not available in the adapter. Ensure that the adapter supports user token operations.",
  },

  /**
     * Error thrown when current token is not exchangeable for OBO flow.
     */
  TokenNotExchangeableForOBO: {
    code: -120480,
    description: "The current token is not exchangeable for an on-behalf-of flow. Ensure the token audience starts with 'api://'.",
  },

  /**
     * Error thrown when name property or connection name env variable is required.
     */
  ConnectionNameOrEnvVariableRequired: {
    code: -120490,
    description: "The 'name' property or '{handlerId}_connectionName' env variable is required to initialize the handler.",
  },

  /**
     * Error thrown when failed to sign out.
     */
  FailedToSignOut: {
    code: -120500,
    description: 'Failed to sign out'
  },

  /**
     * Error thrown when failed to sign in.
     */
  FailedToSignIn: {
    code: -120510,
    description: 'Failed to sign in'
  },

  /**
     * Error thrown when at least one scope must be specified for agentic auth handler.
     */
  AtLeastOneScopeRequired: {
    code: -120520,
    description: 'At least one scope must be specified for the Agentic authorization handler.'
  },

  /**
     * Error thrown when no authorization handlers were resolved.
     */
  AuthorizationOptionNotAvailable: {
    code: -120530,
    description: 'The Application.authorization property is unavailable because no authorization handlers were resolved.'
  },

  /**
     * Error thrown when auth handler with specified ID cannot be found.
     */
  AuthHandlerNotFound: {
    code: -120540,
    description: "Cannot find auth handler with ID '{handlerId}'. Ensure it is configured in the agent application options.",
  },

  /**
     * Error thrown when auth handlers with specified IDs cannot be found.
     */
  AuthHandlersNotFound: {
    code: -120550,
    description: 'Cannot find auth handlers with ID(s): {handlerIds}'
  },

  /**
     * Error thrown when AgentApplication.authorization does not have any auth handlers.
     */
  NoAuthHandlersConfigured: {
    code: -120560,
    description: 'The AgentApplication.authorization does not have any auth handlers'
  },

  /**
     * Error thrown when unsupported authorization handler type is encountered.
     */
  UnsupportedAuthHandlerType: {
    code: -120570,
    description: 'Unsupported authorization handler type: {handlerType}'
  },

  /**
     * Error thrown when unexpected registration status is encountered.
     */
  UnexpectedRegistrationStatus: {
    code: -120580,
    description: 'Unexpected registration status: {status}'
  },

  /**
     * Error thrown when storage is required for authorization.
     */
  StorageRequiredForAuthorization: {
    code: -120590,
    description: 'Storage is required for Authorization. Ensure that a storage provider is configured in the app options.'
  },

  /**
     * Error thrown when the azureBotOAuthConnectionName option is missing for AzureBot authorization.
     */
  AzureBotOAuthConnectionNameRequired: {
    code: -120591,
    description: "The 'azureBotOAuthConnectionName' option is not available in the app options. Ensure that the app is properly configured."
  },

  /**
     * Error thrown when the AzureBot connection token is not exchangeable for an OBO flow.
     */
  AzureBotConnectionTokenNotExchangeable: {
    code: -120592,
    description: "The current token for the '{connectionName}' AzureBot connection is not exchangeable for an on-behalf-of flow. Ensure the base token audience is for the bot/resource app, such as an App ID URI like 'api://...' or otherwise includes the app's client id."
  },

  /**
   * Error thrown when an unsupported authentication type is specified in authConfig.
   */
  UnsupportedAuthType: {
    code: -120593,
    description: 'Unsupported authentication type: {authType}'
  },

  /**
     * Error thrown when WorkloadIdentity authentication requires `federatedTokenFile` or the deprecated `WIDAssertionFile` to be configured.
     */
  WorkloadIdentityTokenFileRequired: {
    code: -120594,
    description: 'WorkloadIdentity authentication requires `federatedTokenFile` or the deprecated `WIDAssertionFile` to be configured'
  },

  /**
   * Error thrown when ClientSecret authentication is specified but `clientSecret` is not configured.
   */
  ClientSecretRequired: {
    code: -120595,
    description: 'ClientSecret authentication requires `clientSecret` to be configured'
  },

  /**
   * Error thrown when Certificate authentication is specified but `certPemFile` or `certKeyFile` is not configured.
   */
  CertificateFilesRequired: {
    code: -120596,
    description: 'Certificate authentication requires both `certPemFile` and `certKeyFile` to be configured'
  },

  /**
   * Error thrown when FederatedCredentials authentication is specified but `federatedClientId` or the deprecated `FICClientId` is not configured.
   */
  FICClientIdRequired: {
    code: -120597,
    description: 'FederatedCredentials authentication requires `federatedClientId` or the deprecated `FICClientId` to be configured'
  },

  /**
   * Error thrown when UserManagedIdentity authentication is specified but `clientId` is not configured.
   */
  ClientIdRequiredForUserManagedIdentity: {
    code: -120598,
    description: 'UserManagedIdentity authentication requires `clientId` to be configured'
  },

  /**
   * Error thrown when there's a timeout during a token request.
   */
  TokenRequestTimeout: {
    code: -120599,
    description: 'Token request timed out after {timeoutMs} ms'
  },

  // ============================================================================
  // Agent and Client Errors (-120600 to -120650)
  // ============================================================================

  /**
     * Error thrown when missing agent client config for specified agent.
     */
  MissingAgentClientConfig: {
    code: -120600,
    description: 'Missing agent client config for agent {agentName}'
  },

  /**
     * Error thrown when agent name is required.
     */
  AgentNameRequired: {
    code: -120610,
    description: 'Agent name is required'
  },

  /**
   * Error thrown when agent ID is required.
   */
  AgentIdRequired: {
    code: -120620,
    description: 'Agent ID is required to apply outbound agent headers'
  },

  /**
   * Error thrown when agent name contains invalid characters.
   */
  AgentNameInvalid: {
    code: -120630,
    description: 'Agent name contains invalid characters: {agentName}'
  },

  ContinueConversationBotAppIdOrIdentityRequired: {
    code: -120631,
    description: 'continueConversation: botAppIdOrIdentity is required'
  },

  /**
   * Error thrown when failed to post activity to agent.
   */
  FailedToPostActivityToAgent: {
    code: -120640,
    description: 'Failed to post activity to agent: {statusText}'
  },

  /**
   * Error thrown when logic parameter must be defined.
   */
  LogicParameterRequired: {
    code: -120650,
    description: 'logic must be defined'
  },

  // ============================================================================
  // Storage and State Errors (-120700 to -120732)
  // ============================================================================

  /**
     * Error thrown when storage write operation fails due to eTag conflict.
     */
  StorageETagConflict: {
    code: -120700,
    description: 'Storage: error writing "{key}" due to eTag conflict.'
  },

  /**
     * Error thrown when keys are required for storage read operations.
     */
  StorageReadKeysRequired: {
    code: -120701,
    description: 'Keys are required when reading.'
  },

  /**
     * Error thrown when changes are required for storage write operations.
     */
  StorageWriteChangesRequired: {
    code: -120702,
    description: 'Changes are required when writing.'
  },

  /** Error thrown when a V2 storage key is empty or whitespace. */
  StorageV2KeyRequired: {
    code: -120703,
    description: 'Storage V2 keys must be non-empty strings.'
  },

  /** Error thrown when the legacy storage adapter cannot honor a V2 option. */
  StorageV2UnsupportedOption: {
    code: -120704,
    description: 'The legacy storage adapter does not support the V2 storage option "{option}".'
  },

  /** Error thrown when an empty V2 storage version token is provided. */
  StorageV2ExpectedVersionEmpty: {
    code: -120706,
    description: 'Storage V2 expectedVersion cannot be empty.'
  },

  /** Error thrown when a V2 storage operation returns a failed or missing result. */
  StorageV2OperationFailed: {
    code: -120707,
    description: 'Storage V2 {operation} failed for key "{key}" with status "{status}".'
  },

  /** Error thrown when a V2 value is not a non-array object. */
  StorageV2ValueRequired: {
    code: -120708,
    description: 'Storage V2 values must be non-null, non-array objects.'
  },

  /** Error thrown when keys are required for storage delete operations. */
  StorageDeleteKeysRequired: {
    code: -120709,
    description: 'Keys are required when deleting.'
  },

  /** Error thrown when storage option is not available in app options. */
  StorageOptionNotAvailable: {
    code: -120710,
    description: "The 'storage' option is not available in the app options. Ensure that the app is properly configured.",
  },

  /** Error thrown when a V2 write mode is not supported. */
  StorageV2WriteModeUnsupported: {
    code: -120711,
    description: 'Storage V2 write mode "{mode}" is not supported.'
  },

  /** Error thrown when another turn saved state after this turn loaded it. */
  AgentStateWriteConflict: {
    code: -120712,
    description: "AgentState '{name}' could not save key '{key}' because another turn updated the state first (status: {status}). This turn's state changes were not saved."
  },

  /**
     * Error thrown when state is not loaded.
     */
  StateNotLoaded: {
    code: -120720,
    description: 'State not loaded. Call load() before accessing state properties.'
  },

  /**
     * Error thrown when invalid state scope is provided.
     */
  InvalidStateScope: {
    code: -120730,
    description: 'Invalid state scope: {scope}'
  },

  InvalidStatePath: {
    code: -120731,
    description: 'Invalid state path: {path}'
  },

  TurnStateMissingStateScope: {
    code: -120732,
    description: 'TurnState missing state scope named "{scope}".'
  },

  // ============================================================================
  // Proactive Messaging Errors (-120740 to -120754)
  // ============================================================================

  /**
   * Error thrown when Application.proactive is accessed but no storage was configured.
   */
  ProactivePropertyUnavailable: {
    code: -120740,
    description: 'The Application.proactive property is unavailable because no storage was configured. Set options.storage or options.proactive.storage.'
  },

  /**
   * Error thrown when a proactive storage operation is attempted without a storage backend.
   */
  ProactiveStorageRequired: {
    code: -120741,
    description: 'This proactive operation requires a storage backend. Set options.storage or options.proactive.storage.'
  },

  /**
   * Error thrown when a conversation is not found in proactive storage.
   */
  ProactiveConversationNotFound: {
    code: -120742,
    description: "Conversation '{conversationId}' was not found in proactive storage."
  },

  /**
   * Error thrown when sendActivity does not receive a ResourceResponse from the adapter.
   */
  ProactiveSendActivityNoResponse: {
    code: -120743,
    description: 'sendActivity: adapter did not return a ResourceResponse.'
  },

  /**
   * Error thrown when not all token handlers have a signed-in user for proactive continuation.
   */
  ProactiveNotAllTokensAcquired: {
    code: -120744,
    description: 'Not all token handlers have a signed-in user.'
  },

  /**
   * Error thrown when createConversation is called without any members.
   */
  ProactiveMembersRequired: {
    code: -120745,
    description: 'createConversation: at least one member must be specified in parameters.members.'
  },

  /**
   * Error thrown when the adapter passed to createConversation does not support createConversationAsync.
   */
  ProactiveCloudAdapterRequired: {
    code: -120746,
    description: 'createConversation requires a CloudAdapter. The provided adapter does not implement createConversationAsync().'
  },

  /**
   * Error thrown when createConversationAsync completes without invoking its callback.
   */
  ProactiveCallbackNotInvoked: {
    code: -120747,
    description: 'createConversation: createConversationAsync completed without invoking its callback.'
  },

  /**
   * Error thrown when a Conversation reference is missing conversation.id.
   */
  ConversationInvalidId: {
    code: -120748,
    description: 'Conversation is invalid: reference.conversation.id is required.'
  },

  /**
   * Error thrown when a Conversation reference is missing serviceUrl.
   */
  ConversationInvalidServiceUrl: {
    code: -120749,
    description: 'Conversation is invalid: reference.serviceUrl is required.'
  },

  /**
   * Error thrown when a Conversation reference is missing claims.aud.
   */
  ConversationInvalidAud: {
    code: -120750,
    description: 'Conversation is invalid: claims.aud (agent client ID) is required.'
  },

  /**
   * Error thrown when CreateConversationOptionsBuilder.build() is called without any members.
   */
  CreateConversationBuilderMembersRequired: {
    code: -120751,
    description: 'CreateConversationOptionsBuilder: at least one members entry must be added via withUser().'
  },

  /**
   * Error thrown when a proactive operation that requires TurnState load/save is called without app storage.
   */
  ProactiveAppStorageRequired: {
    code: -120752,
    description: 'This proactive operation requires app storage to load and save TurnState. Set options.storage on AgentApplication.'
  },

  /**
   * Error thrown when CreateConversationOptionsBuilder.build() is called for a Teams channel
   * conversation (withTeamsChannelId) without an activity set via withActivity().
   */
  CreateConversationBuilderChannelActivityRequired: {
    code: -120753,
    description: 'CreateConversationOptionsBuilder: Teams channel conversations require an initial activity. Call withActivity() before build().'
  },

  /**
   * Error thrown when a channel cannot safely be used to derive a default service URL.
   */
  ProactiveChannelIdInvalid: {
    code: -120754,
    description: 'The channel must be a single ASCII DNS label to derive a service URL.'
  },

  // ============================================================================
  // Entra Agent ID Sidecar Authentication Errors (-120800 to -120811)
  // ============================================================================

  /**
   * Error thrown when the Entra sidecar auth provider is used without connection settings.
   */
  SidecarConnectionSettingsRequired: {
    code: -120800,
    description: 'Connection settings must be provided when using the Entra sidecar auth provider'
  },

  /**
   * Error thrown when the resolved sidecar base URL is not a valid absolute URL.
   */
  SidecarBaseUrlInvalid: {
    code: -120801,
    description: 'The resolved sidecar base URL `{url}` is not a valid absolute URL'
  },

  /**
   * Error thrown when the resolved sidecar base URL does not use the http or https scheme.
   */
  SidecarBaseUrlInsecureScheme: {
    code: -120802,
    description: 'The resolved sidecar base URL `{url}` must use the http or https scheme'
  },

  /**
   * Error thrown when the resolved sidecar base URL contains userinfo (credentials).
   */
  SidecarBaseUrlUserInfo: {
    code: -120803,
    description: 'The resolved sidecar base URL `{url}` must not contain userinfo (credentials)'
  },

  /**
   * Error thrown when the resolved sidecar base URL points to a non-loopback, non-private address.
   */
  SidecarBaseUrlNotLocal: {
    code: -120804,
    description: 'The resolved sidecar base URL `{url}` points to a non-loopback, non-private address. The Entra Agent ID sidecar (agent container) must be reachable only from within the agent\'s network boundary. Set `bypassLocalNetworkRestriction` to true in the connection configuration to override this safety check (UNSAFE: only for carefully validated private-network configurations)'
  },

  /**
   * Error thrown when both AgentUsername and AgentUserId are supplied on a sidecar request (mutually exclusive).
   */
  SidecarUserIdentityMutuallyExclusive: {
    code: -120805,
    description: 'AgentUsername and AgentUserId are mutually exclusive; set only one on the sidecar request options'
  },

  /**
   * Error thrown when a sidecar request fails after exhausting all retry attempts.
   */
  SidecarRequestFailed: {
    code: -120806,
    description: 'Sidecar request failed after {attempts} attempt(s): {message}'
  },

  /**
   * Error thrown when the sidecar responds with a non-success status code.
   */
  SidecarErrorResponse: {
    code: -120807,
    description: 'Sidecar returned error status {status}: {message}'
  },

  /**
   * Error thrown when the sidecar response is missing the authorizationHeader field.
   */
  SidecarResponseMissingAuthorizationHeader: {
    code: -120808,
    description: 'Sidecar response missing `authorizationHeader` field'
  },

  /**
   * Error thrown when the sidecar response body cannot be parsed.
   */
  SidecarResponseUnparsable: {
    code: -120809,
    description: 'Sidecar returned an unparsable response body'
  },

  /**
   * Error thrown when acquireTokenOnBehalfOf is called on the sidecar provider, which does not support OBO in Phase 1.
   */
  OnBehalfOfNotSupportedBySidecar: {
    code: -120810,
    description: 'acquireTokenOnBehalfOf is not supported by the Entra sidecar auth provider in Phase 1'
  },

  /**
   * Error thrown when the sidecar returns a token with an authorization scheme other than Bearer.
   * The hosting stack always transmits tokens as `Bearer {token}`, so a non-Bearer scheme cannot be
   * honored and is rejected rather than silently sent as an invalid Authorization header.
   */
  SidecarUnsupportedAuthScheme: {
    code: -120811,
    description: 'The Entra Agent ID sidecar returned an unsupported authorization scheme `{scheme}`. Only the Bearer scheme is supported'
  },

  // ============================================================================
  // Configuration Source Errors (-120812 to -120827)
  // ============================================================================

  ConfigurationAlreadyConsumed: {
    code: -120812,
    description: 'Configuration sources must be preloaded before the first configuration consumer is created.'
  },

  ConfigurationSourceNameRequired: {
    code: -120813,
    description: 'Configuration source name must be a non-empty string.'
  },

  DuplicateConfigurationSource: {
    code: -120814,
    description: 'Configuration source name `{sourceName}` is registered more than once.'
  },

  ConfigurationSourceLoadFailed: {
    code: -120815,
    description: 'Configuration source `{sourceName}` failed to load.'
  },

  InvalidConfigurationPath: {
    code: -120816,
    description: 'Configuration source `{sourceName}` returned unsupported canonical path `{path}`.'
  },

  InvalidConfigurationValue: {
    code: -120817,
    description: 'Configuration source `{sourceName}` returned an invalid value for canonical path `{path}`.'
  },

  ConfigurationPreloadInProgress: {
    code: -120818,
    description: 'Another configuration preload is already in progress.'
  },

  InvalidConnectionMapEntry: {
    code: -120819,
    description: 'Connection map entry at index {index} must define both serviceUrl and connection.'
  },

  ConfigurationAlreadyPreloaded: {
    code: -120820,
    description: 'Configuration sources have already been preloaded for this process.'
  },

  UnsupportedRuntimeConfigurationField: {
    code: -120821,
    description: 'Configuration source `{sourceName}` returned field `{path}`, which is not supported by the JavaScript SDK.'
  },

  InvalidConfigurationSourceResult: {
    code: -120822,
    description: 'Configuration source `{sourceName}` returned an invalid source result.'
  },

  InvalidConfigurationContext: {
    code: -120823,
    description: 'The configuration context is invalid. Create contexts with createConfigurationContext().'
  },

  InvalidConfigurationSourceMode: {
    code: -120824,
    description: 'Configuration source `{sourceName}` uses unsupported mode `{mode}`. Use `fallback`, `overrideEnvironment`, or `enforce`.'
  },

  JsonConfigurationFileReadFailed: {
    code: -120825,
    description: 'JSON configuration file `{filePath}` could not be read.'
  },

  InvalidJsonConfigurationFile: {
    code: -120826,
    description: 'JSON configuration file `{filePath}` does not contain valid JSON.'
  },

  JsonConfigurationDocumentRequired: {
    code: -120827,
    description: 'JSON configuration file `{filePath}` must contain an object at the document root.'
  },

  // ============================================================================
  // Application Configuration Errors (-120850 to -120902)
  // ============================================================================

  /**
     * Error thrown when longRunningMessages property is unavailable.
     */
  LongRunningMessagesPropertyUnavailable: {
    code: -120850,
    description: 'The Application.longRunningMessages property is unavailable because no adapter was configured in the app.'
  },

  /**
     * Error thrown when transcriptLogger property is unavailable.
     */
  TranscriptLoggerPropertyUnavailable: {
    code: -120860,
    description: 'The Application.transcriptLogger property is unavailable because no adapter was configured in the app.'
  },

  /**
     * Error thrown when TranscriptLoggerMiddleware requires a TranscriptLogger instance.
     */
  TranscriptLoggerInstanceRequired: {
    code: -120870,
    description: 'TranscriptLoggerMiddleware requires a TranscriptLogger instance.'
  },

  /**
     * Error thrown when extension is already registered.
     */
  ExtensionAlreadyRegistered: {
    code: -120880,
    description: 'Extension already registered'
  },

  /**
     * Error thrown when invalid plugin type is added to MiddlewareSet.
     */
  InvalidMiddlewarePluginType: {
    code: -120890,
    description: 'MiddlewareSet.use(): invalid plugin type being added.'
  },

  /**
     * Error thrown when the stream has already ended.
     */
  StreamAlreadyEnded: {
    code: -120900,
    description: 'The stream has already ended.'
  },

  ConversationUpdateHandlerMustBeFunction: {
    code: -120901,
    description: "ConversationUpdate 'handler' for {event} is {handlerType}. Type of 'handler' must be a function."
  },

  ContinueConversationAdapterRequired: {
    code: -120902,
    description: "You must configure the Application with an 'adapter' before calling Application.continueConversationAsync()"
  },

  // ============================================================================
  // Hosting / Web layer errors (-120910 to -120940)
  // ============================================================================

  /**
   * Error thrown by CloudAdapter.process when the incoming request lacks a parsed body.
   * Indicates the hosting layer (e.g. express.json() or Fastify's JSON parser) was not configured.
   */
  MissingRequestBody: {
    code: -120910,
    description: '`request.body` parameter required; ensure your hosting layer parses JSON request bodies before invoking the adapter (e.g., express.json() with Express or Fastify\'s built-in JSON parser).'
  },

  /**
   * Error thrown by verifyToken when the provided JWT cannot be decoded.
   */
  InvalidJwtToken: {
    code: -120920,
    description: 'invalid token'
  },

  /**
   * Error thrown by verifyToken when the token audience does not match any configured connection clientId.
   */
  JwtAudienceMismatch: {
    code: -120930,
    description: 'Audience mismatch'
  },

  /**
   * Error thrown by verifyToken when the token issuer is not in the connection's allowed issuer list.
   */
  JwtIssuerMismatch: {
    code: -120830,
    description: 'Issuer mismatch'
  },

  /**
   * Error thrown by verifyToken when an Entra token's tenant id (`tid`) claim does not match the
   * tenant GUID embedded in its issuer (`iss`) claim.
   */
  JwtTenantMismatch: {
    code: -120840,
    description: 'Tenant mismatch'
  },

  JwtCallerNotAllowed: {
    code: -120841,
    description: 'Caller application is not authorized'
  },

  DynamicTenantCallersRequired: {
    code: -120842,
    description: 'Dynamic tenant connections require specific application IDs in TokenValidation.AllowedCallers.'
  },

  // ============================================================================
  // Adaptive Cards Errors (-120950 to -120980)
  // ============================================================================

  /**
     * Error thrown when unexpected AdaptiveCards.actionExecute() is triggered.
     */
  UnexpectedActionExecute: {
    code: -120950,
    description: 'Unexpected AdaptiveCards.actionExecute() triggered for activity type: {activityType}'
  },

  /**
     * Error thrown when unexpected AdaptiveCards.actionSubmit() is triggered.
     */
  UnexpectedActionSubmit: {
    code: -120960,
    description: 'Unexpected AdaptiveCards.actionSubmit() triggered for activity type: {activityType}'
  },

  /**
     * Error thrown when unexpected AdaptiveCards.search() is triggered.
     */
  UnexpectedSearchAction: {
    code: -120970,
    description: 'Unexpected AdaptiveCards.search() triggered for activity type: {activityType}'
  },

  /**
     * Error thrown when invalid action value is provided.
     */
  InvalidActionValue: {
    code: -120980,
    description: 'Invalid action value: {error}'
  },

  // ============================================================================
  // General Errors (-120990)
  // ============================================================================

  /**
     * Error thrown when unknown error type is encountered.
     */
  UnknownErrorType: {
    code: -120990,
    description: 'Unknown error type: {errorMessage}'
  },
}
