// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export { createSshError } from "./errors.js";
export type { SshError, SshErrorCode } from "./errors.js";
export {
  DEFAULT_SSH_ALGORITHMS,
  DEFAULT_SSH_SESSION_LIMITS,
  SSH_SCHEMA_VERSION
} from "./types.js";
export type {
  SshAlgorithmPreferences,
  SshAuthMethod,
  SshCertificateDescriptor,
  SshPublicKeyDescriptor,
  SshRole,
  SshSessionLimits,
  SshSessionState
} from "./types.js";
export {
  negotiateAlgorithms,
  validateSshBanner,
  type NegotiatedAlgorithms
} from "./protocol.js";
export {
  SshChannelManager,
  validateOpenSshCertificate,
  type CertificateValidationOptions,
  type SshChannelKind,
  type SshChannelState
} from "./auth-and-channels.js";
export {
  ForwardPolicyEngine,
  type SshForwardRule,
  type SshHostKeyVerifierPort,
  type SshKeyProviderPort,
  type SshTransportPort
} from "./forwarding-and-ports.js";
