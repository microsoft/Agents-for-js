/**
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

import { ExceptionHelper } from '@microsoft/agents-activity'
import { Errors } from '../errorHelper'

/** Host-wide policy applied to verified inbound JWTs. */
export interface TokenValidationSettings {

  /**
   * List of Application IDs (Client IDs) that are allowed to call this agent.
   * When empty or containing "*", any caller is accepted on fixed tenants.
   * When populated with specific App IDs, the azp or appid claim in the inbound token
   * must match one of the listed values.  This check applies only to non-BotFramework tokens.
   */
  allowedCallers?: readonly string[]
}

/**
 * Validate each entry before interpreting any wildcard as unrestricted.
 *
 * @param value The value to validate as an array of allowed caller IDs.
 * @param sourceName The name of the source for error reporting.
 * @returns The validated array of allowed caller IDs.
 */
export function validateAllowedCallers (value: unknown, sourceName: string): readonly string[] {
  if (Array.isArray(value) && Array.from(value).every(
    id => typeof id === 'string' && (id === '*' || (id.length > 0 && !/[\s,*]/.test(id)))
  )) {
    return value
  }
  throw ExceptionHelper.generateException(TypeError, Errors.InvalidConfigurationValue, undefined, {
    path: 'tokenValidation.allowedCallers',
    sourceName
  })
}

/**
 * Validates the allowed callers in the given token validation policy.
 *
 * @param policy The token validation policy to validate.
 * @returns The validated array of allowed caller IDs, or undefined if not specified.
 */
export function runtimeAllowedCallers (policy?: TokenValidationSettings): readonly string[] | undefined {
  if (policy === undefined) {
    return undefined
  }
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) ||
    Object.keys(policy).some(key => key !== 'allowedCallers')) {
    throw ExceptionHelper.generateException(TypeError, Errors.InvalidConfigurationValue, undefined, {
      path: 'tokenValidation',
      sourceName: 'runtime configuration'
    })
  }
  if (policy.allowedCallers !== undefined) {
    return validateAllowedCallers(policy.allowedCallers, 'runtime configuration')
  }
}
