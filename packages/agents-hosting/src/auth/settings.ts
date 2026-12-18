/**
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

import { debug } from '@microsoft/agents-telemetry'
import { ExceptionHelper } from '@microsoft/agents-activity'
import { TokenValidationSettings } from './tokenValidation'
import { Errors } from '../errorHelper'
import type { MsalConnectionSettings } from './msal/msalConnectionSettings'
import type { SidecarConnectionSettings } from './sidecar/sidecarConnectionSettings'

export type { MsalConnectionSettings } from './msal/msalConnectionSettings'
export type { SidecarConnectionSettings } from './sidecar/sidecarConnectionSettings'
export { envParser, envParserUtils, loadEnvSettings } from '../utils/env'
export type { LoadEnv } from '../utils/env'

const logger = debug('agents:authConfiguration')

const DEFAULT_CONNECTION = 'serviceConnection'
const AUTHORITY_DEFAULT = 'https://login.microsoftonline.com'

/**
 * A single entry in the connections map used to route an inbound activity
 * (matched by audience and/or serviceUrl) to a named connection.
 */
export interface ConnectionMapItem {
  /** Service URL pattern matched by this route. */
  serviceUrl: string
  /** Optional token audience matched by this route. */
  audience?: string
  /** Name of the connection selected by this route. */
  connection: string
}

/** Default route that selects the standard service connection. */
export const DEFAULT_CONNECTION_MAP: ConnectionMapItem = { serviceUrl: '*', connection: DEFAULT_CONNECTION }

/** Property names accepted as connection-level settings. */
export type ConnectionKeys = keyof ConnectionSettings
/** Property names accepted in a connection-map entry. */
export type ConnectionMapKeys = keyof ConnectionMapItem

/**
 * Applies authority, issuer, alias, and connection-map defaults to a configuration.
 *
 * @param config - Authentication configuration to normalize.
 * @returns A normalized copy of the configuration.
 */
export function applyDefaultSettings (config: AuthConfiguration) {
  const settings = { ...config }
  settings.authorityEndpoint ??= settings.authority ?? AUTHORITY_DEFAULT
  settings.issuers ??= getDefaultIssuers(settings.tenantId ?? '', settings.authorityEndpoint)

  // For backward compatibility
  if (settings.federatedClientId) {
    settings.FICClientId = settings.federatedClientId
  }

  if (settings.scopes?.length) {
    settings.scope = settings.scopes?.[0]
  }

  if (settings.authorityEndpoint) {
    settings.authority = settings.authorityEndpoint
  }

  // .NET parity alias: keep altBlueprintConnectionName and alternateBlueprintConnectionName in sync.
  settings.altBlueprintConnectionName ??= settings.alternateBlueprintConnectionName
  if (settings.altBlueprintConnectionName) {
    settings.alternateBlueprintConnectionName = settings.altBlueprintConnectionName
  }

  if (!settings.clientId && process.env.NODE_ENV?.toLowerCase() === 'production') {
    throw ExceptionHelper.generateException(Error, Errors.ClientIdRequiredInProduction)
  }

  const defaultConnections = settings.connections?.size
    ? settings.connections
    : new Map([[DEFAULT_CONNECTION, { ...settings }]])
  const defaultConnectionsMap = settings.connectionsMap?.length
    ? settings.connectionsMap
    : [DEFAULT_CONNECTION_MAP]

  settings.connections = defaultConnections
  settings.connectionsMap = defaultConnectionsMap
  return settings
}

/**
 * Resolves the full authority URL including the tenant ID.
 * Supports both patterns:
 *   - Tenant embedded in authority: https://login.microsoftonline.com/my-tenant
 *   - Authority + separate tenantId: https://login.microsoftonline.com + tenantId
 * Also handles trailing slashes on authority.
 */
export function resolveAuthority (authority?: string, tenantId?: string): string {
  const base = trimTrailingSlashes(authority ?? AUTHORITY_DEFAULT)
  const url = new URL(base)
  const hasPathSegment = url.pathname !== '/'
  if (hasPathSegment) {
    return base
  }
  return `${base}/${tenantId ?? 'botframework.com'}`
}

function getEffectiveTenant (tenantId: string | undefined, authority: string): string | undefined {
  const resolvedAuthority = new URL(trimTrailingSlashes(authority))
  const embeddedTenant = resolvedAuthority.pathname.split('/').filter(Boolean).pop()
  return embeddedTenant ?? tenantId
}

function trimTrailingSlashes (value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end--
  }

  return end === value.length ? value : value.slice(0, end)
}

/**
 * Builds the default trusted issuer list for a tenant and authority.
 *
 * @param tenantId - Microsoft Entra tenant ID.
 * @param authority - Authority URL used to determine the cloud and effective tenant.
 * @returns Trusted Bot Framework and Microsoft Entra issuer URLs.
 */
export function getDefaultIssuers (tenantId: string, authority: string) : string[] {
  // Convert empty string to undefined so resolveAuthority applies its 'botframework.com' default
  const t = getEffectiveTenant(tenantId || undefined, authority)
  if (!t) {
    logger.warn('tenantId is not configured, defaulting to botframework.com')
  }
  return [
    /login\.microsoftonline\.us/i.test(authority) ? 'https://api.botframework.us' : 'https://api.botframework.com',
    `${resolveAuthority('https://sts.windows.net', t)}/`,
    `${resolveAuthority(authority, t)}/v2.0`
  ]
}

/**
 * Connection-level settings common to every authentication provider.
 *
 * @remarks
 * Mirrors the .NET `Microsoft.Agents.Authentication.ConnectionSettingsBase` abstract class: these are
 * the credential-agnostic properties shared by all connection types. Provider-specific settings
 * extend this base (see {@link MsalConnectionSettings} for MSAL and {@link SidecarConnectionSettings}
 * for the Entra sidecar). The active provider for a connection is selected
 * by {@link ConnectionSettingsBase.authType | authType}; see `AuthProviderFactory`.
 */
export interface ConnectionSettingsBase {
  /**
   * The tenant ID for the authentication configuration.
   */
  tenantId?: string

  /**
   * The client ID for the authentication configuration. Required in production.
   */
  clientId?: string

  /**
   * The authentication type for the connection.
   */
  authType?: AuthType | string

  /**
   * A list of valid issuers for the authentication configuration.
   */
  issuers?: string[]

  /**
   * Whether to validate the token issuer against {@link issuers}.
   *
   * @remarks
   * Enabled when the host requires specific caller application IDs. Otherwise this defaults
   * to disabled for backward compatibility. Tenant-to-issuer binding is always applied
   * independently when both claims contain comparable tenant GUIDs. Environment configuration
   * accepts `true`, `false`, `1`, and `0` case-insensitively with surrounding whitespace ignored.
   * Any other non-empty value fails configuration loading.
   */
  validateIssuer?: boolean

  /**
   * The connection name for the authentication configuration.
   */
  connectionName?: string

  /**
   * @deprecated Use authorityEndpoint instead.
   *
   * Entra Authentication Endpoint to use.
   *
   * @remarks
   * If not populated the Entra Public Cloud endpoint is assumed.
   * This example of Public Cloud Endpoint is https://login.microsoftonline.com
   * see also https://learn.microsoft.com/entra/identity-platform/authentication-national-cloud
   */
  authority?: string

  /**
   * Entra Authentication Endpoint to use.
   *
   * @remarks
   * If not populated the Entra Public Cloud endpoint is assumed.
   * This example of Public Cloud Endpoint is https://login.microsoftonline.com
   * see also https://learn.microsoft.com/entra/identity-platform/authentication-national-cloud
   */
  authorityEndpoint?: string

  /**
   * @deprecated Use scopes instead.
   */
  scope?: string

  /**
   * The scopes for the authentication configuration.
   */
  scopes?: string[]

  /**
   * An optional alternative blueprint Connection name used when constructing a connector client.
   *
   * @remarks
   * Equivalent to the .NET `AlternateBlueprintConnectionName` connection setting. {@link alternateBlueprintConnectionName}
   * is an alias of this property that matches the .NET name exactly; when both are provided this property takes precedence.
   */
  altBlueprintConnectionName?: string

  /**
   * Alias of {@link altBlueprintConnectionName} named to match the .NET `AlternateBlueprintConnectionName`
   * connection setting exactly.
   *
   * @remarks
   * Provided for stricter .NET parity. The two properties are kept in sync during configuration normalization;
   * {@link altBlueprintConnectionName} takes precedence when both are set.
   */
  alternateBlueprintConnectionName?: string
}

/**
 * The complete settings for a single connection, across every provider.
 *
 * @remarks
 * This is the per-connection unit that an `AuthProvider` consumes: it combines the common base
 * ({@link ConnectionSettingsBase}) with the MSAL settings ({@link MsalConnectionSettings}) and the
 * Entra sidecar settings ({@link SidecarConnectionSettings}). The active provider for a connection is
 * selected by `authType`, so only the subset of these properties relevant to that provider is used.
 *
 * Conceptually this is the consumer-facing counterpart to the {@link AuthConfiguration} *container*:
 * each value in {@link AuthConfiguration.connections} is the settings for one connection. It parallels
 * the .NET `IConnectionSettings` (a single connection's settings) as distinct from the connection
 * registry. {@link AuthConfiguration} extends this type for backward compatibility (it doubles as the
 * settings for the legacy single connection).
 */
export interface ConnectionSettings extends MsalConnectionSettings, SidecarConnectionSettings {}

/**
 * Represents the authentication configuration.
 *
 * @remarks
 * The agent-level authentication container. It owns the connection registry
 * (`connections`/`connectionsMap`) and, for backward compatibility, also extends
 * {@link ConnectionSettings} so the legacy single-connection shape (a flat config with `clientId`,
 * `clientSecret`, etc.) keeps working — in that mode the top-level object *is* the one connection's
 * settings. The active provider for each connection is dispatched by `authType` via
 * `AuthProviderFactory`, so a single connection only uses the subset of these properties relevant to
 * its provider.
 */
export interface AuthConfiguration extends ConnectionSettings {
  /** Host-wide policy for incoming tokens, shared by all named connections. */
  tokenValidation?: TokenValidationSettings

  /**
   * The connection registry: a map of connection name to that connection's settings.
   *
   * @remarks
   * Each value is the {@link ConnectionSettings} for one connection (typed as {@link AuthConfiguration}
   * for backward compatibility; only the connection-settings subset is consumed). An `AuthProvider` is
   * created per entry by `AuthProviderFactory`, dispatched by `authType`.
   */
  connections?: Map<string, AuthConfiguration>

  /**
   * A list of connection map items to map service URLs to connection names.
   */
  connectionsMap?: ConnectionMapItem[]
}

/**
 * Supported authentication types for agent connections.
 */
export enum AuthType {
  /** Client authentication using an X.509 certificate. */
  Certificate = 'Certificate',
  /** Client authentication using a certificate subject name. */
  CertificateSubjectName = 'CertificateSubjectName',
  /** Client authentication using a client secret. */
  ClientSecret = 'ClientSecret',
  /** Authentication using a user-assigned managed identity. */
  UserManagedIdentity = 'UserManagedIdentity',
  /** Authentication using a system-assigned managed identity. */
  SystemManagedIdentity = 'SystemManagedIdentity',
  /** Authentication using federated identity credentials. */
  FederatedCredentials = 'FederatedCredentials',
  /** Authentication using a workload identity token. */
  WorkloadIdentity = 'WorkloadIdentity',
  /** Authentication through Identity Proxy Manager. */
  IdentityProxyManager = 'IdentityProxyManager',
  /** Authentication through the Microsoft Entra authentication sidecar. */
  EntraAuthSideCar = 'EntraAuthSideCar'
}

/**
 * Resolves the authentication type for a given authentication configuration.
 * @remarks
 * The function checks various properties of the `authConfig` object to determine the appropriate authentication type.
 * It returns a string representing the resolved authentication type or 'unknown' if it cannot be determined.
 * @param authConfig The authentication configuration object.
 * @returns The resolved authentication type as a string or 'unknown' if it cannot be determined.
 */
export function resolveAuthType (authConfig?: AuthConfiguration): AuthType | string {
  if (!authConfig) {
    return 'none'
  }
  if (authConfig.authType) {
    return authConfig.authType
  }
  if (authConfig.WIDAssertionFile !== undefined) {
    return AuthType.WorkloadIdentity
  }
  if (authConfig.federatedClientId !== undefined || authConfig.FICClientId !== undefined) {
    return AuthType.FederatedCredentials
  }
  if (authConfig.clientSecret !== undefined) {
    return AuthType.ClientSecret
  }
  if (authConfig.certPemFile !== undefined && authConfig.certKeyFile !== undefined) {
    return AuthType.Certificate
  }
  if (authConfig.clientSecret === undefined && authConfig.certPemFile === undefined && authConfig.certKeyFile === undefined) {
    return AuthType.UserManagedIdentity
  }
  if (authConfig.idpmResource !== undefined) {
    return AuthType.IdentityProxyManager
  }
  return 'unknown'
}
