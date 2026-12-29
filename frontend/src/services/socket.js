import { io } from 'socket.io-client';

function resolveSocketUrl() {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (!apiUrl || apiUrl.startsWith('/')) {
    return undefined; // Same origin (uses Vite /socket.io proxy in dev)
  }
  return apiUrl.replace(/\/api\/?$/, '');
}

let socketInstance = null;

export function getScoresSocket() {
  if (!socketInstance) {
    socketInstance = io(resolveSocketUrl(), {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });
  }
  return socketInstance;
}
