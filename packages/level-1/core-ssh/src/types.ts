// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export const SSH_SCHEMA_VERSION = 1 as const;

export type SshRole = "client" | "server";

export type SshSessionState =
  | "idle"
  | "connecting"
  | "banner_exchange"
  | "kex_init"
  | "authenticating"
  | "ready"
  | "rekeying"
  | "closing"
  | "closed"
  | "failed";

export type SshAuthMethod = "publickey" | "publickey-cert" | "hostbased" | "none";

export interface SshAlgorithmPreferences {
  readonly kex: readonly string[];
  readonly hostKey: readonly string[];
  readonly cipher: readonly string[];
  readonly mac: readonly string[];
  readonly compression: readonly string[];
}

export const DEFAULT_SSH_ALGORITHMS: SshAlgorithmPreferences = {
  kex: [
    "curve25519-sha256",
    "curve25519-sha256@libssh.org",
    "ecdh-sha2-nistp256",
    "ecdh-sha2-nistp384"
  ],
  hostKey: [
    "ssh-ed25519",
    "ssh-ed25519-cert-v01@openssh.com",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp256-cert-v01@openssh.com"
  ],
  cipher: [
    "chacha20-poly1305@openssh.com",
    "aes256-gcm@openssh.com",
    "aes128-gcm@openssh.com"
  ],
  mac: [
    "hmac-sha2-256-etm@openssh.com",
    "hmac-sha2-512-etm@openssh.com"
  ],
  compression: ["none"]
};

export interface SshSessionLimits {
  readonly maxChannels: number;
  readonly maxPacketBytes: number;
  readonly initialWindowBytes: number;
  readonly maxWindowBytes: number;
  readonly maxPendingAuthAttempts: number;
  readonly authTimeoutMs: number;
  readonly keepaliveIntervalMs: number;
  readonly keepaliveMaxMissed: number;
  readonly rekeyMaxBytes: number;
  readonly rekeyMaxIntervalMs: number;
  readonly maxActiveForwards: number;
}

export const DEFAULT_SSH_SESSION_LIMITS: SshSessionLimits = {
  maxChannels: 64,
  maxPacketBytes: 35_000,
  initialWindowBytes: 2 * 1024 * 1024,
  maxWindowBytes: 8 * 1024 * 1024,
  maxPendingAuthAttempts: 3,
  authTimeoutMs: 15_000,
  keepaliveIntervalMs: 30_000,
  keepaliveMaxMissed: 3,
  rekeyMaxBytes: 1024 * 1024 * 1024,
  rekeyMaxIntervalMs: 60 * 60 * 1000,
  maxActiveForwards: 16
};

export interface SshPublicKeyDescriptor {
  readonly algorithm: string;
  readonly fingerprintSha256: string;
  readonly publicKeyBlob: Uint8Array;
  readonly comment?: string;
}

export interface SshCertificateDescriptor {
  readonly serial: string;
  readonly certType: "user" | "host";
  readonly keyId: string;
  readonly validPrincipals: readonly string[];
  readonly validAfterMs: number;
  readonly validBeforeMs: number;
  readonly criticalOptions: Readonly<Record<string, string>>;
  readonly extensions: Readonly<Record<string, string>>;
  readonly caFingerprintSha256: string;
  readonly publicKey: SshPublicKeyDescriptor;
  readonly signatureBytes: Uint8Array;
  readonly signedBodyBytes: Uint8Array;
}
