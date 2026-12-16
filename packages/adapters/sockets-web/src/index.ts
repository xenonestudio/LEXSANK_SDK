// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { ExecutionContext } from "@lexsank/core-kernel";
import {
  MultiplexedSessionDriver,
  type RawDatagramPort,
  type SessionDriverOptions
} from "@lexsank/core-transport";

export interface WebSocketLike {
  binaryType: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold?: number;
  readonly readyState: number;
  send(data: Uint8Array | ArrayBuffer): void;
  close(code?: number): void;
  addEventListener(type: string, listener: (ev: { readonly data?: unknown }) => void): void;
  removeEventListener?(type: string, listener: (ev: { readonly data?: unknown }) => void): void;
}

export interface WebSocketDriverOptions extends SessionDriverOptions {
  readonly highWaterMarkBytes?: number;
  readonly lowWaterMarkBytes?: number;
  readonly context?: ExecutionContext;
}

export class WebSocketMultiplexedDriver {
  public readonly session: MultiplexedSessionDriver;
  private readonly highWaterMark: number;

  public constructor(
    private readonly socket: WebSocketLike,
    options: WebSocketDriverOptions
  ) {
    this.highWaterMark = Math.max(1024, options.highWaterMarkBytes ?? 262_144);
    const lowWaterMark = Math.max(512, Math.min(this.highWaterMark, options.lowWaterMarkBytes ?? 65_536));

    // Enforce binary ArrayBuffer mode
    this.socket.binaryType = "arraybuffer";
    if ("bufferedAmountLowThreshold" in this.socket) {
      this.socket.bufferedAmountLowThreshold = lowWaterMark;
    }

    const port: RawDatagramPort = {
      canSend: () => this.socket.readyState === 1 && this.socket.bufferedAmount < this.highWaterMark,
      sendFrame: (frame: Uint8Array): boolean => {
        this.socket.send(frame);
        return this.socket.bufferedAmount < this.highWaterMark;
      },
      close: (reasonCode?: number): void => {
        this.socket.close(reasonCode === 0 || reasonCode === undefined ? 1000 : reasonCode);
      }
    };

    this.session = new MultiplexedSessionDriver(port, options);

    this.socket.addEventListener("message", (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        this.session.ingestFrame(new Uint8Array(ev.data));
      } else if (ev.data instanceof Uint8Array) {
        this.session.ingestFrame(ev.data);
      }
    });

    this.socket.addEventListener("bufferedamountlow", () => {
      this.session.pump();
    });

    if (options.context?.signal) {
      options.context.signal.addEventListener(
        "abort",
        () => {
          void this.session.close(1000);
        },
        { once: true }
      );
    }
  }
}

export interface RtcDataChannelLike extends WebSocketLike {
  readonly label: string;
}

export interface RtcPeerConnectionLike {
  readonly iceConnectionState: string;
  readonly connectionState: string;
  addEventListener(type: string, listener: () => void): void;
}

export interface WebRtcDriverOptions extends WebSocketDriverOptions {
  readonly onConnectionDrop?: (state: string) => void;
}

export class WebRtcDataChannelDriver {
  public readonly reliable: WebSocketMultiplexedDriver;
  private readonly unreliableHandlers = new Set<(payload: Uint8Array) => void>();

  public constructor(
    peerConnection: RtcPeerConnectionLike,
    reliableChannel: RtcDataChannelLike,
    private readonly unreliableChannel: RtcDataChannelLike | undefined,
    options: WebRtcDriverOptions
  ) {
    this.reliable = new WebSocketMultiplexedDriver(reliableChannel, options);

    if (this.unreliableChannel) {
      this.unreliableChannel.binaryType = "arraybuffer";
      this.unreliableChannel.addEventListener("message", (ev) => {
        const bytes =
          ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : ev.data instanceof Uint8Array
              ? ev.data
              : undefined;
        if (!bytes) return;
        for (const fn of this.unreliableHandlers) fn(bytes);
      });
    }

    const checkState = (): void => {
      const ice = peerConnection.iceConnectionState;
      const conn = peerConnection.connectionState;
      if (ice === "failed" || ice === "disconnected" || conn === "failed" || conn === "closed") {
        options.onConnectionDrop?.(`${conn}:${ice}`);
      }
    };
    peerConnection.addEventListener("iceconnectionstatechange", checkState);
    peerConnection.addEventListener("connectionstatechange", checkState);
  }

  public sendUnreliable(payload: Uint8Array): boolean {
    if (!this.unreliableChannel || this.unreliableChannel.readyState !== 1) return false;
    this.unreliableChannel.send(payload);
    return true;
  }

  public onUnreliableMessage(handler: (payload: Uint8Array) => void): () => void {
    this.unreliableHandlers.add(handler);
    return () => {
      this.unreliableHandlers.delete(handler);
    };
  }
}
