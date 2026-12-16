// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import {
  MultiplexedSessionDriver,
  StreamFrameAccumulator,
  type RawDatagramPort,
  type SessionDriverOptions
} from "@lexsank/core-transport";

export interface NodeStreamSocketLike {
  readonly destroyed?: boolean;
  write(chunk: Uint8Array): boolean;
  end(): void;
  destroy(error?: Error): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface NodeStreamDriverOptions extends SessionDriverOptions {
  readonly maxInboundFrameBytes?: number;
  readonly onProtocolViolation?: (reason: string) => void;
}

export class NodeStreamMultiplexedDriver {
  public readonly session: MultiplexedSessionDriver;
  private readonly accumulator: StreamFrameAccumulator;
  private waitingForDrain = false;

  public constructor(
    private readonly socket: NodeStreamSocketLike,
    options: NodeStreamDriverOptions
  ) {
    this.accumulator = new StreamFrameAccumulator(options.maxInboundFrameBytes ?? 1_048_576);

    const port: RawDatagramPort = {
      canSend: () => !this.waitingForDrain && !this.socket.destroyed,
      sendFrame: (frame: Uint8Array): boolean => {
        const okToContinue = this.socket.write(frame);
        if (!okToContinue) {
          this.waitingForDrain = true;
        }
        return okToContinue;
      },
      close: (): void => {
        this.socket.end();
      }
    };

    this.session = new MultiplexedSessionDriver(port, options);

    this.socket.on("drain", () => {
      this.waitingForDrain = false;
      this.session.pump();
    });

    this.socket.on("data", (raw: unknown) => {
      const chunk = raw instanceof Uint8Array ? raw : undefined;
      if (!chunk) return;

      const parsed = this.accumulator.push(chunk);
      if (!parsed.ok) {
        options.onProtocolViolation?.(parsed.error.message);
        this.socket.destroy(new Error(`PROTOCOL_VIOLATION: ${parsed.error.message}`));
        return;
      }

      for (const frame of parsed.value) {
        const ingestRes = this.session.ingestFrame(frame);
        if (!ingestRes.ok) {
          const reason = `${ingestRes.error.code}: ${ingestRes.error.message}`;
          options.onProtocolViolation?.(reason);
          this.socket.destroy(new Error(`PROTOCOL_VIOLATION: ${reason}`));
          return;
        }
      }
    });
  }
}

export interface NodeWebSocketLikePort {
  readonly readyState: number;
  readonly bufferedAmount?: number;
  send(data: Uint8Array): void;
  close(code?: number): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface NodeWebSocketDriverOptions extends SessionDriverOptions {
  readonly highWaterMarkBytes?: number;
  readonly backpressurePollMs?: number;
  readonly onProtocolViolation?: (reason: string) => void;
}

export class NodeWebSocketMultiplexedDriver {
  public readonly session: MultiplexedSessionDriver;
  private resumeTimer: ReturnType<typeof setTimeout> | undefined;

  public constructor(
    private readonly ws: NodeWebSocketLikePort,
    options: NodeWebSocketDriverOptions
  ) {
    const hwm = Math.max(1024, options.highWaterMarkBytes ?? 262_144);
    const pollMs = Math.max(5, options.backpressurePollMs ?? 15);

    const clearResumeTimer = (): void => {
      if (this.resumeTimer !== undefined) {
        clearTimeout(this.resumeTimer);
        this.resumeTimer = undefined;
      }
    };

    const scheduleResume = (): void => {
      if (this.resumeTimer !== undefined) return;
      const timer = setTimeout(() => {
        this.resumeTimer = undefined;
        if (this.ws.readyState !== 1) return;
        if ((this.ws.bufferedAmount ?? 0) < hwm) {
          this.session.pump();
        } else {
          scheduleResume();
        }
      }, pollMs);
      if (typeof (timer as { unref?: () => void }).unref === "function") {
        (timer as { unref: () => void }).unref();
      }
      this.resumeTimer = timer;
    };

    const port: RawDatagramPort = {
      canSend: () => this.ws.readyState === 1 && (this.ws.bufferedAmount ?? 0) < hwm,
      sendFrame: (frame: Uint8Array): boolean => {
        this.ws.send(frame);
        const belowHwm = (this.ws.bufferedAmount ?? 0) < hwm;
        if (!belowHwm) {
          scheduleResume();
        }
        return belowHwm;
      },
      close: (reasonCode?: number): void => {
        clearResumeTimer();
        this.ws.close(reasonCode === 0 || reasonCode === undefined ? 1000 : reasonCode);
      }
    };

    this.session = new MultiplexedSessionDriver(port, options);

    this.ws.on("drain", () => {
      clearResumeTimer();
      this.session.pump();
    });

    this.ws.on("bufferedamountlow", () => {
      clearResumeTimer();
      this.session.pump();
    });

    this.ws.on("close", () => {
      clearResumeTimer();
    });

    this.ws.on("message", (data: unknown) => {
      if (data instanceof Uint8Array) {
        const ingestRes = this.session.ingestFrame(data);
        if (!ingestRes.ok) {
          options.onProtocolViolation?.(`${ingestRes.error.code}: ${ingestRes.error.message}`);
          clearResumeTimer();
          this.ws.close(1002);
        }
      }
    });
  }
}
