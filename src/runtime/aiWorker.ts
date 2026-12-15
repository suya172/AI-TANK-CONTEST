import type { WorkerRequest } from './protocol.ts';
import { WorkerAISession } from './workerSession.ts';

const session = new WorkerAISession();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const response = session.handleMessage(event.data);
  self.postMessage(response);
};
