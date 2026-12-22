import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@spades/shared';
import type React from 'react';
import { createContext, useContext, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { currentSession } from '../store/game-store';
import { isAutoJoinTab } from './auto-join';
import { emitDebug, flushDebugBuffer } from './debug';

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface SocketContextType {
  socket: TypedSocket | null;
  connected: boolean;
}

const SocketContext = createContext<SocketContextType>({
  socket: null,
  connected: false,
});

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const [socket, setSocket] = useState<TypedSocket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const serverUrl =
      import.meta.env.VITE_SERVER_URL ||
      (import.meta.env.DEV ? 'http://localhost:3001' : undefined);
    const newSocket: TypedSocket = io(serverUrl ?? window.location.origin, {
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      // Lets the server attach our session before it processes any packet.
      // socket.io flushes packets buffered while offline *before* it fires
      // 'connect', so they arrive ahead of player:reconnect. A function, not an
      // object: it is re-evaluated on every (re)connect, and there is no
      // session yet when the socket is first created.
      auth: (cb) => {
        // Checked here because use-game's clearSession() for these tabs runs
        // only once LoginGate lets App mount, which can be after we connect.
        cb(
          isAutoJoinTab()
            ? {}
            : { sessionToken: currentSession()?.sessionToken }
        );
      },
    });

    newSocket.on('connect', () => {
      console.log(`[socket] connected id=${newSocket.id}`);
      setConnected(true);
      emitDebug(newSocket, 'connect');
      // Deliver any breadcrumbs buffered while we were disconnected.
      flushDebugBuffer(newSocket);
    });

    newSocket.on('disconnect', (reason) => {
      console.log(`[socket] disconnected id=${newSocket.id} reason=${reason}`);
      setConnected(false);
      emitDebug(newSocket, 'disconnect', reason);
    });

    // Manager-level reconnection events
    newSocket.io.on('reconnect_attempt', (attempt) => {
      console.log(`[socket] reconnect_attempt #${attempt}`);
      emitDebug(newSocket, 'reconnect-attempt', `#${attempt}`);
    });

    newSocket.io.on('reconnect', (attempt) => {
      console.log(
        `[socket] reconnected after ${attempt} attempt(s) id=${newSocket.id}`
      );
      emitDebug(newSocket, 'reconnect-success', `attempts=${attempt}`);
    });

    newSocket.io.on('reconnect_error', (err) => {
      console.log(`[socket] reconnect_error: ${err.message}`);
      emitDebug(newSocket, 'reconnect-error', err.message);
    });

    newSocket.io.on('reconnect_failed', () => {
      console.log('[socket] reconnect_failed: all attempts exhausted');
      emitDebug(newSocket, 'reconnect-failed', 'attempts-exhausted');
    });

    setSocket(newSocket);

    // Dev/E2E helper: force a transport close to exercise the auto-reconnect
    // path (socket.io reconnects on its own, unlike a manual .disconnect()).
    // Same pattern as __triggerEffect in App.tsx.
    if (import.meta.env.DEV) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__blipSocket = () => {
        newSocket.io.engine.close();
      };
    }

    return () => {
      if (import.meta.env.DEV) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        delete (window as any).__blipSocket;
      }
      newSocket.disconnect();
    };
  }, []);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
}
