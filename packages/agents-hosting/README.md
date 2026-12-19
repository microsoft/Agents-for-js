# @microsoft/agents-hosting

## Overview

The `@microsoft/agents-hosting` package provides the necessary tools and components to create and host Microsoft Agents. This package includes a compatible API to migrate a bot using `botbuilder` from the BotFramework SDK.

## Installation

To install the package:

```sh
npm install @microsoft/agents-hosting
```

## Hosting integration APIs

To make hosting an agent independent of any single web framework, this package
exposes framework-agnostic primitives that the
[`@microsoft/agents-hosting-express`](../agents-hosting-express) and
[`@microsoft/agents-hosting-fastify`](../agents-hosting-fastify) packages build on:

- `createCloudAdapter(agent, authConfig, options?)` — returns `{ adapter, headerPropagation }` for processing incoming activities. It preserves an `AgentApplication`'s existing adapter; `authConfig` is used only when creating an adapter. Use `options.configurationContext` to scope preloaded configuration to this host. Use this from any web framework.
- `CloudAdapterResult` — return type of `createCloudAdapter`.
- `createAgentResponseHandler(adapter, agent, conversationState)` — framework-agnostic handler `(req, res, params) => Promise<void>` for the authenticated SDK-specific Activity callback route.
- `AgentResponseHandler`, `AgentResponseHandlerParams`, `AGENT_RESPONSE_ROUTE_PATH` — supporting types and the canonical route path.
- `WebResponse`, `NextFunction`, `WebRequestParamsCarrier` — minimal structural interfaces (no Express/Fastify imports) used by the cross-framework helpers above.

Most consumers should keep using `startServer`/`createAgentRequestHandler` from the
Express or Fastify packages; reach for these APIs when adapting another framework.

This Activity callback flow is used for SDK-specific Activity-protocol
delegation.

The Activity callback handler authenticates requests once through the supplied
`CloudAdapter`. That boundary validates the token for any configured host connection;
the handler then verifies that the caller application matches the delegated agent
recorded for that conversation. Existing route-level `authorizeJWT` middleware is
redundant but remains compatible. On configured or production hosts, missing,
invalid, expired, or wrong-audience tokens return `401`. An authenticated caller
that does not match the delegated agent, or missing, malformed, or pre-upgrade
delegated state, returns `403`.
Anonymous callbacks are supported only for unconfigured development hosts
outside production and emit a registration warning because peer ownership cannot
be verified. Pre-upgrade conversations must be restarted.

## Pluggable configuration sources

Existing environment variables and direct runtime options continue to work
without changes. Additional asynchronous sources can be loaded into an
immutable host-scoped context and then consumed synchronously by auth
configuration, `CloudAdapterOptions`, outbound host validation, and
`AgentApplication` user authorization:

```ts
import {
  AttachmentDownloader,
  CloudAdapter,
  createConfigurationContext,
  createOutboundHostValidator,
  ConfigurationSource,
} from '@microsoft/agents-hosting'

const source: ConfigurationSource = {
  name: 'central-configuration',
  async load () {
    return {
      format: 'document',
      value: {
        cloudAdapterOptions: {
          validateServiceUrl: true
        },
        outboundHostValidator: {
          enabled: true,
          hosts: ['api.contoso.com']
        }
      }
    }
  }
}

const configurationContext = await createConfigurationContext([{
  source,
  mode: 'overrideEnvironment'
}])

const adapter = new CloudAdapter(
  undefined,
  undefined,
  undefined,
  { configurationContext }
)

// Reuse the same policy for code-level outbound consumers such as attachment
// downloaders.
const outboundPolicy = createOutboundHostValidator({ configurationContext })
const downloader = new AttachmentDownloader('inputFiles', outboundPolicy)
```

For an explicitly selected JSON file, use the built-in file source:

```ts
import {
  createConfigurationContext,
  createJsonFileConfigurationSource
} from '@microsoft/agents-hosting'

const configurationContext = await createConfigurationContext([{
  source: createJsonFileConfigurationSource('config.DEVELOPMENT.json'),
  mode: 'overrideEnvironment'
}])
```

The helper loads strict JSON using the hierarchical document shape. It does not
discover files, select environment-specific names, parse command-line options,
or choose precedence. The application owns those policies and supplies the
source mode. Missing files, malformed JSON, and non-object document roots fail
loading without including file contents in diagnostics.

Context creation is atomic: if a source fails, no partial values are applied.
Create separate contexts for independently configured agents in one process.
Pass the same context to each agent's `CloudAdapter` and
`AgentApplication`. Existing applications may instead call
`preloadConfigurationSources` once before constructing consumers; that API is
the compatibility wrapper over the default process context.

Load the default context before constructing any configuration consumer.
Default-context loading is atomic and retryable after failure, but a successful
load can occur only once and cannot run concurrently. Constructing a consumer
first consumes an empty default snapshot and prevents later preload. To adopt
updated or rotated values, create a new immutable context and reconstruct its
consumers; existing contexts and consumers are not mutated.

Every source must select an explicit mode:

- `fallback`: below Bot Framework compatibility variables and supported modern
  `__` environment configuration.
- `overrideEnvironment`: above environment configuration and below direct
  runtime options.
- `enforce`: above direct runtime options.

Sources in the same mode are applied in registration order, with later values
winning. `enforce` can override values supplied directly by application code
and should be reserved for deliberate central policy enforcement.

Within the environment band, a modern `Connections__*` registry replaces flat
or prefixed Bot Framework authentication variables; the two representations
are not merged property by property. When no modern registry exists, the
legacy flat or prefixed variables remain supported. When a modern environment
registry has no `ConnectionsMap__*` entries, the environment auth loader
preserves backward compatibility by creating a wildcard/default route for the
first connection; connection insertion order determines the default only in
that case. External sources may omit `connectionsMap` when they define exactly
one connection, which is treated as the wildcard/default. External sources
that define multiple connections must provide an explicit wildcard/default
route.

Supported canonical path families are:

- `connections.<id>.settings.<property>`
- `connectionsMap.<index>.serviceUrl`
- `connectionsMap.<index>.audience`
- `connectionsMap.<index>.connection`
- `cloudAdapterOptions.<property>`
- `outboundHostValidator.<property>`
- `tokenValidation.allowedCallers`
- `agentApplication.userAuthorization.handlers.<id>.settings.<property>`

Sources return either `{ format: 'canonical', values }` for canonical string
paths or `{ format: 'document', value }` for hierarchical typed JSON.
Existing sources that return a bare canonical record remain supported for
backward compatibility; new sources should use the explicit tagged form.
Canonical paths use current property names only, except for the retained
`WIDAssertionFile` compatibility spelling (prefer `federatedTokenFile`).
Schema-shaped `__`
environment variables are also a permanent first-class input and bind to the
same hierarchy. Bot Framework-era `MicrosoftApp*`, prefixed connection, and
`<handlerId>_*` aliases remain supported through an isolated compatibility
adapter, but are not valid external-source paths. Invalid paths or values fail
loading without including the supplied value in diagnostics.

The provider-neutral hierarchical document shape is defined by
[`agents-configuration.schema.json`](../../docs/schemas/agents-configuration.schema.json).

## Example Usage based on the AgentApplication object

```ts
import { AgentApplication, MemoryStorage, TurnContext, TurnState } from '@microsoft/agents-hosting'

const echo = new AgentApplication<TurnState>({ storage: new MemoryStorage() })
echo.onConversationUpdate('membersAdded', async (context: TurnContext) => {
  await context.sendActivity('Welcome to the Echo sample, send a message to see the echo feature in action.')
})
echo.onActivity('message', async (context: TurnContext, state: TurnState) => {
  let counter: number = state.getValue('conversation.counter') || 0
  await context.sendActivity(`[${counter++}]You said: ${context.activity.text}`)
  state.setValue('conversation.counter', counter)
})
```

### Handling errors from direct proactive operations

`adapter.continueConversation()` sends errors from its callback to the adapter's
`onTurnError` handler. If that handler completes normally, `continueConversation()`
also completes normally, so a surrounding `try`/`catch` does not receive the
original error.

When the caller needs to inspect or retry a failed proactive operation, catch the
error inside the continuation callback and throw it after `continueConversation()`
completes:

```ts
import type { ResourceResponse } from '@microsoft/agents-hosting'
let sendResponse: ResourceResponse | undefined
let sendFailed = false
let sendError: unknown

await adapter.continueConversation(botAppId, reference, async (context) => {
  try {
    sendResponse = await context.sendActivity('Proactive message')
  } catch (error) {
    sendFailed = true
    sendError = error
  }
})

if (sendFailed) {
  throw sendError
}

console.log('Sent activity:', sendResponse)
```

Because the callback catches the error, `onTurnError` is not called for that
failure. Applications that want centralized handling can perform it in the
callback's `catch` block.

## Storage providers

Public `storage` options accept `StorageProvider`, which is `Storage | StorageV2`.
Providers can implement either contract. Custom V2 providers extend `StorageV2`,
so hosting can identify the structured contract with `instanceof`.
Hosting adapts a legacy `Storage` provider for default upsert operations. The
adapter cannot support create-only, replace, or version conditions.
Built-in V1 and V2 providers have separately named classes, avoiding overloaded
JavaScript methods while preserving every legacy constructor and return type:

```ts
const legacyStorage = new MemoryStorage()
const storageV2 = new MemoryStorageV2()
const fileStorageV2 = new FileStorageV2('./data')
```

V2 calls return keyed operation results. Read values are at
`results[key].value`; inspect `status` and `version` for operation outcomes.

## Example Usage based on bot framework Activity Handler

Create an Echo bot using the ActivityHandler

```ts
// myHandler.ts
import { ActivityHandler, MessageFactory } from '@microsoft/agents-hosting'

export class MyHandler extends ActivityHandler {
  constructor () {
    super()
    this.onMessage(async (context, next) => {
      const replyText = `Agent: ${context.activity.text}`
      await context.sendActivity(MessageFactory.text(replyText))
      await next()
    })
  }
}
```

Host the bot with express

```ts
// index.ts
import express, { Response } from 'express'
import { Request, CloudAdapter, authorizeJWT, AuthConfiguration, loadAuthConfigFromEnv } from '@microsoft/agents-hosting'
import { EchoBot } from './myHandler'

const authConfig: AuthConfiguration = loadAuthConfigFromEnv()

const adapter = new CloudAdapter(authConfig)
const myHandler = new MyHandler()

const app = express()

app.use(express.json())
app.use(authorizeJWT(authConfig))

app.post('/api/messages', async (req: Request, res: Response) => {
  await adapter.process(req, res, async (context) => await myHandler.run(context))
})

```

## Inbound token issuer validation

Inbound JWT signature, audience, lifetime, and tenant-claim consistency checks
are always applied. Configuring specific allowed callers also enables issuer
validation. Fixed-tenant hosts can enable issuer validation separately.

For a fixed-tenant connection, configure the tenant or trusted issuers, then
enable issuer validation:

```dotenv
validateIssuer=true

# Latest connection configuration format
Connections__serviceConnection__Settings__ValidateIssuer=true
```

Accepted boolean values are `true`, `false`, `1`, and `0` (case-insensitive,
with surrounding whitespace ignored). Any other non-empty value causes
configuration loading to fail with a structured error that identifies the
configuration source and accepted values.

## Authorizing inbound caller applications

Set `TokenValidation__AllowedCallers__0` to the client ID of an application
permitted to call this agent. Add another indexed variable for each additional
caller, or set `TokenValidation__AllowedCallers` to a comma-separated list.

```dotenv
Connections__serviceConnection__Settings__TenantId=11111111-1111-1111-1111-111111111111
Connections__serviceConnection__Settings__ClientId=22222222-2222-2222-2222-222222222222
TokenValidation__AllowedCallers__0=33333333-3333-3333-3333-333333333333
```

Here the agent receives tokens addressed to `2222…` and accepts Entra calls
from `3333…`. The SDK checks the verified caller ID (`azp`, falling back to
`appid` only when absent) case-insensitively. It returns HTTP 401 for an
unauthorized caller before running the agent. Microsoft first-party Entra apps
also need an entry. Legacy Azure Bot Service tokens use their service issuer
and dedicated signing keys and remain eligible without a caller ID.

The policy applies to every inbound audience on the host. In a configuration
document, use `{ "tokenValidation": { "allowedCallers": ["<caller-client-id>"] } }`.
Programmatic hosts can supply the same property on `AuthConfiguration`. A
higher-priority list replaces the entire lower-priority list.

For fixed-tenant agents, omitting the list, supplying an empty array, or
including `"*"` permits any otherwise valid caller. **Set concrete caller IDs
when upgrading to restrict access.** Connections that accept inbound tokens
and use a `common` or `organizations` tenant or authority require concrete
caller IDs at startup. A connection without a client ID has no inbound audience.

When issuer validation is enabled for a trusted Entra tenant domain such as
`contoso.onmicrosoft.com`, the SDK can verify the canonical issuer through
that domain's public or US Government Entra OpenID metadata.

## Outbound request host validation

`OutboundHostValidator` provides an opt-in allowlist for server-side requests made
to activity service URLs and attachment URLs. Enforcement is disabled by default.
It can be configured with environment variables:

```dotenv
OutboundHostValidator__Enabled=true
OutboundHostValidator__IncludeDefaultMicrosoftHosts=true
OutboundHostValidator__AllowPrivateNetworkAddresses=false
OutboundHostValidator__AllowHttpForLoopback=false
OutboundHostValidator__Hosts=contoso.com,fabrikam.com
```

Indexed host variables such as `OutboundHostValidator__Hosts__0=contoso.com` are
also supported. A host entry matches both the exact host and its subdomains, and
is normalized (scheme/port/path stripped; a leading `*.` is accepted and ignored).

When enforcement is enabled, `CloudAdapter` validates the activity's `serviceUrl`
against the outbound policy. If the token contains a `serviceurl` claim, the URL
must also match the claim's scheme, hostname, and effective port. Paths can differ,
and an explicit default port is equivalent to an implicit one. The deprecated
`CloudAdapterOptions.validateServiceUrl` option also enables claim validation.
When both options are off, a claim mismatch only produces a warning.

For explicit configuration, reuse the same immutable policy in the adapter and
attachment downloaders:

```ts
import {
  AgentApplication,
  AttachmentDownloader,
  CloudAdapter,
  OutboundHostValidator
} from '@microsoft/agents-hosting'

const outboundHostValidator = new OutboundHostValidator({
  enabled: true,
  hosts: ['contoso.com']
})

const adapter = new CloudAdapter(undefined, undefined, undefined, undefined, outboundHostValidator)

const agent = new AgentApplication({
  adapter,
  fileDownloaders: [new AttachmentDownloader('inputFiles', outboundHostValidator)]
})
```

When enforcement is enabled, HTTPS is required by default and userinfo is rejected.
Both attachment downloaders validate the actual download destination and every
redirect before requesting it. They check all DNS answers and reject private,
shared (RFC 6598 `100.64.0.0/10`), loopback, link-local, unique-local,
IPv4-mapped forms of blocked IPv4 addresses, and unspecified addresses by default.
DNS failures and empty DNS answers also block the download.
Rejected attachments are skipped with a warning; no request is sent to the
rejected destination. Warnings use `DEBUG=agents:attachmentDownloader:*` or
`DEBUG=agents:outboundHostValidator:*` and do not include URL query strings or
credentials.

`allowPrivateNetworkAddresses: true` permits allowlisted private and shared-network
destinations. For local development, the built-in policy can also permit HTTP for
`localhost` and loopback IP addresses. Enable both options and allowlist the exact
host used by the callback or attachment URL. For example, a local agent using
`http://localhost:3978` can use these settings.

```dotenv
OutboundHostValidator__Enabled=true
OutboundHostValidator__Hosts=localhost
OutboundHostValidator__AllowPrivateNetworkAddresses=true
OutboundHostValidator__AllowHttpForLoopback=true
```

Use `allowHttpForLoopback` and `allowPrivateNetworkAddresses` for the equivalent
programmatic or structured configuration. Non-loopback hosts still require HTTPS.
The attachment client applies HTTPS and public-address checks to enabled custom
`OutboundUrlPolicy` implementations at every hop.

The generic `AttachmentDownloader` does not acquire or send agent credentials,
matching the .NET generic downloader. Public and signed HTTPS downloads and
inline content do not require authentication configuration. HTTP downloads are
limited to the exact `localhost` hostname, with optional ports; URLs with
userinfo or localhost-lookalike hostnames are rejected with a warning.
With validation enabled, it follows up to 50 redirects.

Migration note: generic downloads no longer automatically include the agent's
bearer token. Applications that depended on this behavior for protected files
must use a custom `InputFileDownloader` that authenticates only to independently
trusted, resource-appropriate endpoints. Do not forward agent credentials to
arbitrary attachment URLs. This change does not alter `M365AttachmentDownloader`
or add a new authentication setting.

Enforcement remains **disabled by default**. With enforcement disabled, the
generic downloader uses native `fetch` redirects. Applications already enabling
validation may need to replace HTTP URLs and explicitly allow intended private
destinations. The synchronous `isAllowed()` check validates URL/host/literal
address policy; `isAllowedAsync()` additionally checks DNS answers and is used
by the attachment downloaders. Adapter service-URL checks remain synchronous.

**Security boundaries:** DNS checks occur before the request, but do not pin the
connection to a validated address; use network egress controls as additional
protection against DNS rebinding. Host allowlisting is not credential-audience
authorization: an allowed Microsoft-hosted domain may contain tenant-controlled
content.

### Teams and M365 input files

Register `new M365AttachmentDownloader()` in `fileDownloaders` to read file bytes,
MIME type, and an optional `filename` from the `inputFiles` turn-state collection.
The downloader checks HTTPS on every request and redirect, including when host
allowlisting is disabled.

- Signed uploads use `content.downloadUrl` without credentials, including when
  the activity omits `contentUrl`. An invalid or expired signed URL skips that file.
- For a pasted Teams image, the Bot attachment URL must be under the inbound
  service URL before the downloader uses the turn connector's bearer. Image
  signatures determine the filename and MIME type. Companion HTML supplies a
  fallback format hint and is omitted from the file collection.
- For unsigned Teams file metadata, eligible agentic users in personal, group
  chat, and channel conversations use their configured connection to download
  the shared item through Graph. The file must be shared with the user, and
  their Graph token needs file or site access. For sovereign clouds, pass the
  versioned Graph endpoint as the third constructor argument and allow its
  download destinations when host validation is enabled.

Pasted-image and Graph requests retain the bearer across same-origin redirects.
After crossing origins, all remaining hops are anonymous. Other direct M365
attachment URLs use the connector credential on the first request only.

### Turn error diagnostics

The default CloudAdapter handler sends generic user messages. Diagnostic traces
contain the error message; they omit stack traces unless
`CloudAdapterOptions__emitStackTrace=true` is explicitly configured for development.
CloudAdapter delivers trace activities only to Emulator. This option does not
redact sensitive text embedded in error messages and does not detect NODE_ENV.

Migration note: `emitStackTrace` now controls outbound trace stacks rather than
server log verbosity. Enabled server logs retain available stacks independently;
actual logging depends on namespace and sink configuration.

Use `agent.onError(async (context, error) => { ... })` or assign
`adapter.onTurnError` for friendly responses or application-defined recovery.
A replacement owns logging and responses completely; default diagnostic options
do not govern it. Await all turn work before the callback completes.
