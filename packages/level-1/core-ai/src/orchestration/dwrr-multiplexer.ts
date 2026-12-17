// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export type TokenChannelType = "prompt" | "reasoning" | "tool_call" | "final_response";

export interface TokenFrame<T = unknown> {
  readonly channel: TokenChannelType;
  readonly sequenceId: number;
  readonly timestamp: number;
  readonly chunk: string;
  readonly metadata?: T;
}

export interface LogicalChannel<T = unknown> {
  readonly id: string;
  readonly type: TokenChannelType;
  readonly weight: number;
  readonly queue: TokenFrame<T>[];
  push(frame: TokenFrame<T>): void;
  poll(): TokenFrame<T> | undefined;
  isEmpty(): boolean;
}

export class InMemoryLogicalChannel<T = unknown> implements LogicalChannel<T> {
  public readonly queue: TokenFrame<T>[] = [];

  constructor(
    public readonly id: string,
    public readonly type: TokenChannelType,
    public readonly weight: number = 1
  ) {}

  public push(frame: TokenFrame<T>): void {
    this.queue.push(frame);
  }

  public poll(): TokenFrame<T> | undefined {
    return this.queue.shift();
  }

  public isEmpty(): boolean {
    return this.queue.length === 0;
  }
}

export type OrchestrationStateStatus =
  | "IDLE"
  | "STREAMING"
  | "REASONING"
  | "TOOL_EXECUTING"
  | "COMPLETED"
  | "FAILED";

export interface OrchestrationSessionState {
  readonly sessionId: string;
  readonly status: OrchestrationStateStatus;
  readonly activeChannels: readonly string[];
  readonly tokensProcessed: {
    readonly prompt: number;
    readonly reasoning: number;
    readonly tool_call: number;
    readonly final_response: number;
  };
  readonly error?: string;
}

export class CoreAIStateManager {
  #state: OrchestrationSessionState;

  constructor(sessionId: string) {
    this.#state = Object.freeze({
      sessionId,
      status: "IDLE",
      activeChannels: Object.freeze([]),
      tokensProcessed: Object.freeze({
        prompt: 0,
        reasoning: 0,
        tool_call: 0,
        final_response: 0,
      }),
    });
  }

  public transition(
    newStatus: OrchestrationStateStatus,
    channelType?: TokenChannelType,
    error?: string
  ): OrchestrationSessionState {
    const nextTokens = channelType
      ? Object.freeze({
          ...this.#state.tokensProcessed,
          [channelType]: this.#state.tokensProcessed[channelType] + 1,
        })
      : this.#state.tokensProcessed;
    const nextError = error ?? this.#state.error;
    this.#state = Object.freeze({
      ...this.#state,
      status: newStatus,
      tokensProcessed: nextTokens,
      ...(nextError !== undefined ? { error: nextError } : {}),
    });
    return this.#state;
  }

  public getState(): OrchestrationSessionState {
    return this.#state;
  }
}

export class DWRRMultiplexer<T = unknown> {
  readonly #channels: LogicalChannel<T>[] = [];
  readonly #deficits = new Map<string, number>();
  readonly #quantum: number;

  constructor(quantum = 10) {
    this.#quantum = Number.isFinite(quantum) && quantum >= 1 ? quantum : 10;
  }

  public registerChannel(channel: LogicalChannel<T>): void {
    if (!Number.isFinite(channel.weight) || channel.weight <= 0) return;
    if (this.#deficits.has(channel.id)) return;
    this.#channels.push(channel);
    this.#deficits.set(channel.id, 0);
  }

  public *multiplex(signal?: AbortSignal): IterableIterator<TokenFrame<T>> {
    while (this.#channels.length > 0 && !signal?.aborted) {
      let activeCount = 0;
      for (const channel of this.#channels) {
        if (signal?.aborted) return;
        if (channel.isEmpty()) continue;
        if (!Number.isFinite(channel.weight) || channel.weight <= 0) continue;
        activeCount++;
        let deficit = (this.#deficits.get(channel.id) ?? 0) + channel.weight * this.#quantum;
        this.#deficits.set(channel.id, deficit);

        while (deficit >= this.#quantum && !channel.isEmpty()) {
          if (signal?.aborted) return;
          const frame = channel.poll();
          if (!frame) break;
          yield frame;
          deficit -= this.#quantum;
          this.#deficits.set(channel.id, deficit);
        }

        if (channel.isEmpty()) {
          this.#deficits.set(channel.id, 0);
        }
      }
      if (activeCount === 0) break;
    }
  }
}
