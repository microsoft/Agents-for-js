/**
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

import {
  ConfigurationContext,
  getConfigurationSnapshot
} from './configuration/configuration'
import { loadModernEnvironmentConfiguration } from './configuration/environmentConfiguration'
import { mergeDefined } from './utils'
import { isLoopbackAddress } from './utils/ipAddress'
import { getHttpUrl, hasAllowedOutboundAddresses, isLocalOrBlockedHost } from './utils/outboundUrl'

/** Hosts used by Microsoft channel callbacks and hosted attachments. */
const DEFAULT_MICROSOFT_HOSTS = Object.freeze([
  'botframework.com',
  'smba.trafficmanager.net',
  'teams.microsoft.com',
  'teams.microsoft.us',
  'graph.microsoft.com'
])

/** Configuration for the shared outbound-host allowlist. */
export interface OutboundHostValidatorOptions {
  /** Optional host-scoped external configuration. */
  configurationContext?: ConfigurationContext

  /** Enables allowlist enforcement. Defaults to `false`. */
  enabled?: boolean

  /**
   * Indicates whether the built-in list of Microsoft first-party hosts
   * (Bot Connector, Teams, and Graph) is included when enforcement is enabled.
   * SharePoint and Azure Blob/AMS hosts are not included by default and must be
   * added explicitly with `hosts` when needed. Defaults to `true`.
   */
  includeDefaultMicrosoftHosts?: boolean

  /**
   * Allows allowlisted destinations to use private, shared (RFC 6598),
   * loopback, link-local, or unspecified addresses. Defaults to `false`.
   */
  allowPrivateNetworkAddresses?: boolean

  /**
   * Allows HTTP to allowlisted loopback destinations for local development.
   * Requires `allowPrivateNetworkAddresses`. Defaults to `false`.
   */
  allowHttpForLoopback?: boolean

  /** Additional exact hosts or host suffixes to allow.
   * An entry matches a request host when the host equals the entry or is a subdomain of it (e.g. `contoso.com` matches `contoso.com` and `files.contoso.com`).
   * A leading `*.` is accepted and ignored (treated as a suffix). Ports and paths are ignored if provided.
   */
  hosts?: readonly string[]
}

/** A policy that decides whether an outbound URL is safe to request. */
export interface OutboundUrlPolicy {
  /** Indicates whether URL validation is enforced. */
  readonly enabled: boolean
  /**
   * Determines whether an outbound URL is allowed.
   *
   * @param url The URL to validate.
   * @returns `true` when the URL is allowed.
   */
  isAllowed(url: string | URL | null | undefined): boolean
}

/**
 * Shared allowlist policy for server-side outbound requests.
 *
 * A configured suffix matches both the exact host and its subdomains. The
 * policy is disabled by default to preserve existing SDK behavior. Enabled
 * policies require HTTPS by default, reject userinfo, and restrict private addresses.
 * Attachment downloaders additionally validate DNS answers and redirect hops.
 */
export class OutboundHostValidator implements OutboundUrlPolicy {
  /** Indicates whether allowlist enforcement is enabled. */
  public readonly enabled: boolean
  private readonly suffixes: ReadonlySet<string>
  private readonly allowPrivateNetworkAddresses: boolean
  private readonly allowHttpForLoopback: boolean

  /**
   * Creates an outbound host validator.
   *
   * @param options The allowlist configuration.
   */
  public constructor (options: OutboundHostValidatorOptions = {}) {
    const resolved = options.configurationContext
      ? resolveOutboundHostValidatorOptions(options)
      : options
    this.enabled = resolved.enabled ?? false
    this.allowPrivateNetworkAddresses = resolved.allowPrivateNetworkAddresses ?? false
    this.allowHttpForLoopback = resolved.allowHttpForLoopback ?? false

    const suffixes = new Set<string>()
    if (resolved.includeDefaultMicrosoftHosts ?? true) {
      for (const host of DEFAULT_MICROSOFT_HOSTS) {
        suffixes.add(host)
      }
    }

    for (const host of resolved.hosts ?? []) {
      const normalized = normalizeConfiguredHost(host)
      if (normalized) {
        suffixes.add(normalized)
      }
    }

    this.suffixes = suffixes
  }

  /**
   * Determines whether a URL uses an allowed transport and matches the host allowlist.
   *
   * @param input The absolute URL to validate.
   * @returns `true` when validation is disabled or the URL is allowed.
   */
  public isAllowed (input: string | URL | null | undefined): boolean {
    if (!this.enabled) {
      return true
    }

    const url = this.getAllowedTransportUrl(input)
    if (!url) {
      return false
    }
    const host = normalizeHostname(url.hostname)
    if (!host || (!this.allowPrivateNetworkAddresses && isLocalOrBlockedHost(host))) {
      return false
    }

    for (const suffix of this.suffixes) {
      if (host === suffix || host.endsWith(`.${suffix}`)) {
        return true
      }
    }

    return false
  }

  /**
   * Checks the host policy and all resolved destination addresses before an attachment request.
   * DNS prevalidation does not pin the HTTP connection to the checked addresses.
   */
  public async isAllowedAsync (input: string | URL | null | undefined): Promise<boolean> {
    if (!this.isAllowed(input)) {
      return false
    }
    if (!this.enabled) {
      return true
    }
    const url = this.getAllowedTransportUrl(input)
    return url !== undefined && await hasAllowedOutboundAddresses(url, this.allowPrivateNetworkAddresses)
  }

  private getAllowedTransportUrl (input: string | URL | null | undefined): URL | undefined {
    const url = getHttpUrl(input)
    if (url?.protocol === 'https:') {
      return url
    }
    if (url && this.allowHttpForLoopback && this.allowPrivateNetworkAddresses &&
      (url.hostname === 'localhost' || isLoopbackAddress(url.hostname))) {
      return url
    }

    return undefined
  }
}

/**
 * Loads validator options from environment variables compatible with the
 * .NET `OutboundHostValidator` configuration section.
 *
 * Hosts can be supplied either as a comma-separated `Hosts` value or as
 * indexed values such as `Hosts__0`, `Hosts__1`, and so on.
 */
export function loadOutboundHostValidatorOptionsFromEnv (): OutboundHostValidatorOptions {
  return { ...loadModernEnvironmentConfiguration().outboundHostValidator }
}

/** Creates a validator using the shared configuration precedence. */
export function createOutboundHostValidator (options: OutboundHostValidatorOptions = {}): OutboundHostValidator {
  return new OutboundHostValidator(resolveOutboundHostValidatorOptions(options))
}

function resolveOutboundHostValidatorOptions (
  options: OutboundHostValidatorOptions
): OutboundHostValidatorOptions {
  const external = getConfigurationSnapshot(options.configurationContext)
  const fromEnv = loadOutboundHostValidatorOptionsFromEnv()
  const direct: OutboundHostValidatorOptions = {}
  if (options.enabled !== undefined) {
    direct.enabled = options.enabled
  }
  if (options.includeDefaultMicrosoftHosts !== undefined) {
    direct.includeDefaultMicrosoftHosts = options.includeDefaultMicrosoftHosts
  }
  if (options.hosts !== undefined) {
    direct.hosts = options.hosts
  }
  if (options.allowPrivateNetworkAddresses !== undefined) {
    direct.allowPrivateNetworkAddresses = options.allowPrivateNetworkAddresses
  }
  if (options.allowHttpForLoopback !== undefined) {
    direct.allowHttpForLoopback = options.allowHttpForLoopback
  }
  return mergeDefined<OutboundHostValidatorOptions>(
    external.fallback.outboundHostValidator,
    fromEnv,
    external.overrideEnvironment.outboundHostValidator,
    direct,
    external.enforce.outboundHostValidator
  )
}

function normalizeConfiguredHost (input: string): string | undefined {
  let candidate = input?.trim()
  if (!candidate) {
    return undefined
  }
  if (candidate.startsWith('*.')) {
    candidate = candidate.slice(2)
  }

  try {
    const absolute = new URL(candidate)
    if (absolute.hostname) {
      return normalizeHostname(absolute.hostname)
    }
  } catch {
    // A bare host, host:port, or host/path is handled below.
  }

  try {
    return normalizeHostname(new URL(`http://${candidate}`).hostname)
  } catch {
    return undefined
  }
}

function normalizeHostname (host: string): string | undefined {
  const normalized = host.trim().toLowerCase().replace(/\.$/, '')
  return normalized || undefined
}
