import { cloudEvent, type CloudEvent } from '@google-cloud/functions-framework';
import { runtimeConfig } from './cloud.js';
import { logEvent } from './photos.js';
import { processUpload, type FinalizedObject } from './worker.js';

const handle = processUpload(runtimeConfig());
cloudEvent<FinalizedObject>('makeThumbnail', async (event: CloudEvent<FinalizedObject>) => {
  try {
    await handle(event.id, event.data);
  } catch {
    logEvent('thumbnail_retry', { eventId: event.id }, 'ERROR');
    throw new Error('Retry thumbnail processing');
  }
});
