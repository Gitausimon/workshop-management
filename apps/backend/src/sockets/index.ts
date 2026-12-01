import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

let io: Server | null = null;

export function initSockets(httpServer: HttpServer, corsOrigin: string | string[]) {
  io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    socket.on('join:user', (userId: string) => {
      if (typeof userId === 'string' && userId.length > 0) {
        socket.join(`user:${userId}`);
      }
    });
  });

  return io;
}

export function emitWorkshopEvent(event: string, payload: unknown) {
  if (io) {
    io.emit(event, payload);
  }
}

