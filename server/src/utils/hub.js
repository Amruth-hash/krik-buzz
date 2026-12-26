import { EventEmitter } from 'node:events';

/**
 * In-process event hub. The simulator and controllers publish here
 * ('ball', 'commentary', 'leaderboard', 'match', 'chat'); the socket layer
 * subscribes and forwards to the right WebSocket clients. This keeps the
 * simulator/controllers free of any dependency on the WebSocket layer.
 */
export const hub = new EventEmitter();
hub.setMaxListeners(50);
