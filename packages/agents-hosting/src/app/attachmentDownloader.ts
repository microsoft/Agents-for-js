/**
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

import { HttpClient } from '../httpClient'
import { InputFile, InputFileDownloader } from './inputFileDownloader'
import { TurnState } from './turnState'
import { TurnContext } from '../turnContext'
import { Attachment } from '@microsoft/agents-activity'
import { debug } from '@microsoft/agents-telemetry'
import { createOutboundHostValidator, OutboundUrlPolicy } from '../outboundHostValidator'
import { AttachmentDownloadHttpClient } from './attachmentDownloadHttpClient'
import { getHttpUrl } from '../utils/outboundUrl'

const logger = debug('agents:attachmentDownloader')

/**
 * A utility class for downloading input files from activity attachments.
 *
 * @typeParam TState - The type of the turn state used in the application.
 *
 * @remarks
 * This class provides functionality to filter and download attachments from a turn context,
 * supporting various content types without acquiring or sending agent credentials.
 * Remote URLs must use HTTPS, or HTTP on localhost for local development.
 * Enabled outbound validation requires HTTPS and validates addresses at every redirect.
 *
 */
export class AttachmentDownloader<TState extends TurnState = TurnState> implements InputFileDownloader<TState> {
  private _httpClient: HttpClient
  private _stateKey: string
  private readonly _hostValidator: OutboundUrlPolicy

  /**
   * Creates an instance of AttachmentDownloader.
   * This class is responsible for downloading input files from attachments.
   *
   * @param stateKey The key to store files in state. Defaults to 'inputFiles'.
   * @param outboundHostValidator Optional shared policy used to validate outbound attachment URLs.
   */
  public constructor (stateKey: string = 'inputFiles', outboundHostValidator?: OutboundUrlPolicy) {
    this._httpClient = new HttpClient()
    this._stateKey = stateKey
    this._hostValidator = outboundHostValidator ?? createOutboundHostValidator()
  }

  /**
   * Downloads files from the attachments in the current turn context.
   *
   * @param context The turn context containing the activity with attachments.
   * @returns A promise that resolves to an array of downloaded input files.
   */
  public async downloadFiles (context: TurnContext): Promise<InputFile[]> {
    const attachments = context.activity.attachments?.filter((a) => !a.contentType.startsWith('text/html'))
    if (!attachments || attachments.length === 0) {
      logger.info('No Attachments to download')
      return Promise.resolve([])
    }

    const files: InputFile[] = []
    for (const attachment of attachments) {
      const file = await this.downloadFile(attachment)
      if (file) {
        files.push(file)
      }
    }

    logger.info('Attachments downloaded')
    return files
  }

  /**
   * Downloads files from the attachments in the current turn context and stores them in state.
   *
   * @param context The turn context containing the activity with attachments.
   * @param state The turn state to store the files in.
   * @returns A promise that resolves when the downloaded files are stored.
   */
  public async downloadAndStoreFiles (context: TurnContext, state: TState): Promise<void> {
    const files = await this.downloadFiles(context)
    state.setValue(this._stateKey, files)
  }

  private async downloadFile (attachment: Attachment): Promise<InputFile | undefined> {
    if (attachment.contentUrl) {
      const url = getHttpUrl(attachment.contentUrl)
      if (!url || (url.protocol === 'http:' && url.hostname !== 'localhost')) {
        logger.warn('Attachment contentUrl must use HTTPS or HTTP on localhost, without userinfo.')
        return undefined
      }

      const response = await new AttachmentDownloadHttpClient(this._httpClient, this._hostValidator)
        .get(attachment.contentUrl)
      if (!response) {
        return undefined
      }

      const content = Buffer.from(response.data as ArrayBuffer)

      let contentType = attachment.contentType
      if (contentType === 'image/*') {
        contentType = 'image/png'
      }

      return {
        content,
        contentType,
        contentUrl: attachment.contentUrl
      }
    } else {
      return {
        content: Buffer.from(attachment.content as any),
        contentType: attachment.contentType,
        contentUrl: attachment.contentUrl
      }
    }
  }
}
