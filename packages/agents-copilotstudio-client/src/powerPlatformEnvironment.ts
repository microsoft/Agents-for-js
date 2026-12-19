/**
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

import { AgentType } from './agentType'
import { ConnectionSettings } from './connectionSettings'
import { debug, redactUrl } from '@microsoft/agents-telemetry'
import { ExceptionHelper } from '@microsoft/agents-activity'
import { PowerPlatformCloud } from './powerPlatformCloud'
import { PrebuiltBotStrategy } from './strategies/prebuiltBotStrategy'
import { PublishedBotStrategy } from './strategies/publishedBotStrategy'
import { Errors } from './errorHelper'

const logger = debug('copilot-studio:power-platform')

/**
 * Generates the connection URL for Copilot Studio.
 * @param settings - The connection settings.
 * @param conversationId - Optional conversation ID.
 * @returns The connection URL.
 * @throws Will throw an error if required settings are missing or invalid.
 */
export function getCopilotStudioConnectionUrl (
  settings: ConnectionSettings,
  conversationId?: string
): string {
  const schemaName = settings.schemaName?.trim() || settings.agentIdentifier?.trim()
  if (!settings.directConnectUrl?.trim() && (!settings.environmentId?.trim() || !schemaName?.trim())) {
    throw ExceptionHelper.generateException(Error, Errors.MissingConnectionUrlSettings)
  }

  if (settings.directConnectUrl?.trim()) {
    logger.debug(`Using direct connection: ${redactUrl(settings.directConnectUrl)}`)
    if (!isValidUri(settings.directConnectUrl)) {
      throw ExceptionHelper.generateException(Error, Errors.InvalidDirectConnectUrl)
    }

    return createURL(settings.directConnectUrl, conversationId).href
  }

  const cloudSetting = settings.cloud ?? PowerPlatformCloud.Prod
  const agentType = settings.copilotAgentType ?? AgentType.Published

  logger.debug(`Using cloud setting: ${cloudSetting}`)
  logger.debug(`Using agent type: ${agentType}`)

  if (cloudSetting === PowerPlatformCloud.Other) {
    if (!settings.customPowerPlatformCloud?.trim()) {
      throw ExceptionHelper.generateException(Error, Errors.CustomPowerPlatformCloudRequired)
    } else if (isValidUri(settings.customPowerPlatformCloud)) {
      logger.debug(`Using custom Power Platform cloud: ${redactUrl(settings.customPowerPlatformCloud)}`)
    } else {
      throw ExceptionHelper.generateException(Error, Errors.InvalidCustomPowerPlatformCloud)
    }
  }

  const host = getEnvironmentEndpoint(cloudSetting, settings.environmentId!, settings.customPowerPlatformCloud)

  const strategy = {
    [AgentType.Published]: () => new PublishedBotStrategy({
      host,
      schema: schemaName!,
    }),
    [AgentType.Prebuilt]: () => new PrebuiltBotStrategy({
      host,
      schema: schemaName!,
    }),
  }[agentType]()

  const url = strategy.getConversationUrl(conversationId)
  logger.debug(`Generated Copilot Studio connection URL: ${redactUrl(url)}`)
  return url
}

/**
 * Generates the subscribe URL for Copilot Studio Server-Sent Events (SSE).
 * @param settings - The connection settings.
 * @param conversationId - The conversation ID to subscribe to.
 * @returns The subscribe URL.
 * @throws Will throw an error if required settings are missing or invalid.
 */
export function getCopilotStudioSubscribeUrl (
  settings: ConnectionSettings,
  conversationId: string
): string {
  if (!conversationId || !conversationId.trim()) {
    throw ExceptionHelper.generateException(Error, Errors.SubscribeUrlConversationIdRequired)
  }

  const baseUrl = getCopilotStudioConnectionUrl(settings, conversationId)
  const url = new URL(baseUrl)
  url.pathname = url.pathname.endsWith('/')
    ? `${url.pathname}subscribe`
    : `${url.pathname}/subscribe`
  const subscribeUrl = url.href

  logger.debug(`Generated Copilot Studio subscribe URL: ${redactUrl(subscribeUrl)}`)
  return subscribeUrl
}

/**
 * Returns the Power Platform API Audience.
 * @param settings - Configuration Settings to use.
 * @param cloud - Optional Power Platform Cloud Hosting Agent.
 * @param cloudBaseAddress - Optional Power Platform API endpoint to use if Cloud is configured as "other".
 * @param directConnectUrl - Optional DirectConnection URL to a given Copilot Studio agent, if provided all other settings are ignored.
 * @returns The Power Platform Audience.
 * @throws Will throw an error if required settings are missing or invalid.
 */
export function getTokenAudience (
  settings?: ConnectionSettings,
  cloud: PowerPlatformCloud = PowerPlatformCloud.Unknown,
  cloudBaseAddress: string = '',
  directConnectUrl: string = ''): string {
  if (!directConnectUrl && !settings?.directConnectUrl) {
    if (cloud === PowerPlatformCloud.Other && !cloudBaseAddress) {
      throw ExceptionHelper.generateException(Error, Errors.CloudBaseAddressRequiredForCategoryOther)
    }
    if (!settings && cloud === PowerPlatformCloud.Unknown) {
      throw ExceptionHelper.generateException(Error, Errors.SettingsOrCloudRequired)
    }
    if (settings && settings.cloud && settings.cloud !== PowerPlatformCloud.Unknown) {
      cloud = settings.cloud
    }
    if (cloud === PowerPlatformCloud.Other) {
      if (cloudBaseAddress && isValidUri(cloudBaseAddress)) {
        cloud = PowerPlatformCloud.Other
      } else if (settings?.customPowerPlatformCloud && isValidUri(settings!.customPowerPlatformCloud)) {
        cloud = PowerPlatformCloud.Other
        cloudBaseAddress = settings.customPowerPlatformCloud
      } else {
        throw ExceptionHelper.generateException(Error, Errors.CustomCloudOrBaseAddressRequired)
      }
    }
    cloudBaseAddress ??= 'api.unknown.powerplatform.com'
    return `https://${getEndpointSuffix(cloud, cloudBaseAddress)}/.default`
  } else {
    if (!directConnectUrl) {
      directConnectUrl = settings?.directConnectUrl ?? ''
    }
    if (directConnectUrl && isValidUri(directConnectUrl)) {
      if (decodeCloudFromURI(new URL(directConnectUrl)) === PowerPlatformCloud.Unknown) {
        const cloudToTest: PowerPlatformCloud = settings?.cloud ?? cloud

        if (cloudToTest === PowerPlatformCloud.Other || cloudToTest === PowerPlatformCloud.Unknown) {
          throw ExceptionHelper.generateException(Error, Errors.UnableToResolveCloudFromDirectConnectUrl)
        }
        if ((cloudToTest as PowerPlatformCloud) !== PowerPlatformCloud.Unknown) {
          return `https://${getEndpointSuffix(cloudToTest, '')}/.default`
        } else {
          throw ExceptionHelper.generateException(Error, Errors.UnableToResolveCloudFromDirectConnectUrl)
        }
      }
      return `https://${getEndpointSuffix(decodeCloudFromURI(new URL(directConnectUrl)), '')}/.default`
    } else {
      throw ExceptionHelper.generateException(Error, Errors.DirectConnectUrlRequiredWhenSet)
    }
  }
}
function isValidUri (uri: string): boolean {
  try {
    const absoluteUrl = uri.startsWith('http') ? uri : `https://${uri}`
    const newUri = new URL(absoluteUrl)
    return !!newUri
  } catch {
    return false
  }
}

function createURL (base: string, conversationId?: string): URL {
  const url = new URL(base)

  if (!url.searchParams.has('api-version')) {
    url.searchParams.append('api-version', '2022-03-01-preview')
  }

  if (url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1)
  }

  if (url.pathname.includes('/conversations')) {
    url.pathname = url.pathname.substring(0, url.pathname.indexOf('/conversations'))
  }

  url.pathname = `${url.pathname}/conversations`
  if (conversationId) {
    url.pathname = `${url.pathname}/${encodeURIComponent(conversationId)}`
  }

  return url
}

function getEnvironmentEndpoint (
  cloud: PowerPlatformCloud,
  environmentId: string,
  cloudBaseAddress?: string
): URL {
  if (cloud === PowerPlatformCloud.Other && (!cloudBaseAddress || !cloudBaseAddress.trim())) {
    throw ExceptionHelper.generateException(Error, Errors.CloudBaseAddressRequiredForCloudOther)
  }

  cloudBaseAddress = cloudBaseAddress ?? 'api.unknown.powerplatform.com'

  const normalizedResourceId = environmentId.toLowerCase().replaceAll('-', '')
  const idSuffixLength = getIdSuffixLength(cloud)
  if (!/^[a-z0-9]+$/.test(normalizedResourceId)) {
    throw ExceptionHelper.generateException(Error, Errors.InvalidEnvironmentId)
  }

  const hexPrefix = normalizedResourceId.substring(0, normalizedResourceId.length - idSuffixLength)
  const hexSuffix = normalizedResourceId.substring(normalizedResourceId.length - idSuffixLength)
  const expectedHost = `${hexPrefix}.${hexSuffix}.environment.${getEndpointSuffix(cloud, cloudBaseAddress)}`
  let endpoint: URL
  try {
    endpoint = new URL(`https://${expectedHost}`)
  } catch {
    throw ExceptionHelper.generateException(Error, Errors.InvalidCustomPowerPlatformCloud)
  }
  if (endpoint.host !== expectedHost) {
    throw ExceptionHelper.generateException(Error, Errors.InvalidEnvironmentId)
  }

  return endpoint
}

function getEndpointSuffix (
  category: PowerPlatformCloud,
  cloudBaseAddress: string
): string {
  switch (category) {
    case PowerPlatformCloud.Local:
      return 'api.powerplatform.localhost'
    case PowerPlatformCloud.Exp:
      return 'api.exp.powerplatform.com'
    case PowerPlatformCloud.Dev:
      return 'api.dev.powerplatform.com'
    case PowerPlatformCloud.Prv:
      return 'api.prv.powerplatform.com'
    case PowerPlatformCloud.Test:
      return 'api.test.powerplatform.com'
    case PowerPlatformCloud.Preprod:
      return 'api.preprod.powerplatform.com'
    case PowerPlatformCloud.FirstRelease:
    case PowerPlatformCloud.Prod:
      return 'api.powerplatform.com'
    case PowerPlatformCloud.GovFR:
      return 'api.gov.powerplatform.microsoft.us'
    case PowerPlatformCloud.Gov:
      return 'api.gov.powerplatform.microsoft.us'
    case PowerPlatformCloud.High:
      return 'api.high.powerplatform.microsoft.us'
    case PowerPlatformCloud.DoD:
      return 'api.appsplatform.us'
    case PowerPlatformCloud.Mooncake:
      return 'api.powerplatform.partner.microsoftonline.cn'
    case PowerPlatformCloud.Ex:
      return 'api.powerplatform.eaglex.ic.gov'
    case PowerPlatformCloud.Rx:
      return 'api.powerplatform.microsoft.scloud'
    case PowerPlatformCloud.Other:
      return getCustomEndpointHost(cloudBaseAddress)
    default:
      throw ExceptionHelper.generateException(Error, Errors.InvalidClusterCategory, undefined, { category })
  }
}

function getCustomEndpointHost (cloudBaseAddress: string): string {
  let endpoint: URL
  try {
    endpoint = new URL(cloudBaseAddress.startsWith('http') ? cloudBaseAddress : `https://${cloudBaseAddress}`)
  } catch {
    throw ExceptionHelper.generateException(Error, Errors.InvalidCustomPowerPlatformCloud)
  }

  if (
    (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') ||
    endpoint.username || endpoint.password || endpoint.hash || endpoint.search ||
    endpoint.pathname !== '/'
  ) {
    throw ExceptionHelper.generateException(Error, Errors.InvalidCustomPowerPlatformCloud)
  }

  return endpoint.host
}

function getIdSuffixLength (cloud: PowerPlatformCloud): number {
  switch (cloud) {
    case PowerPlatformCloud.FirstRelease:
    case PowerPlatformCloud.Prod:
      return 2
    default:
      return 1
  }
}

function decodeCloudFromURI (uri: URL): PowerPlatformCloud {
  const host = uri.host.toLowerCase()

  switch (host) {
    case 'api.powerplatform.localhost':
      return PowerPlatformCloud.Local
    case 'api.exp.powerplatform.com':
      return PowerPlatformCloud.Exp
    case 'api.dev.powerplatform.com':
      return PowerPlatformCloud.Dev
    case 'api.prv.powerplatform.com':
      return PowerPlatformCloud.Prv
    case 'api.test.powerplatform.com':
      return PowerPlatformCloud.Test
    case 'api.preprod.powerplatform.com':
      return PowerPlatformCloud.Preprod
    case 'api.powerplatform.com':
      return PowerPlatformCloud.Prod
    case 'api.gov.powerplatform.microsoft.us':
      return PowerPlatformCloud.GovFR
    case 'api.high.powerplatform.microsoft.us':
      return PowerPlatformCloud.High
    case 'api.appsplatform.us':
      return PowerPlatformCloud.DoD
    case 'api.powerplatform.partner.microsoftonline.cn':
      return PowerPlatformCloud.Mooncake
    default:
      return PowerPlatformCloud.Unknown
  }
}
