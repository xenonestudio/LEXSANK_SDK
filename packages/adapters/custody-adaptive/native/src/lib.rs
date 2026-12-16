// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

#![deny(clippy::all)]

use hmac::{Hmac, Mac};
use napi::bindgen_prelude::*;
use napi_derive::napi;
use sha2::Sha256;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use subtle::ConstantTimeEq;
use zeroize::{Zeroize, Zeroizing};

type HmacSha256 = Hmac<Sha256>;

struct LockedSecret {
  bytes: Zeroizing<Vec<u8>>,
  _lock_guard: Option<region::LockGuard>,
}

impl Drop for LockedSecret {
  fn drop(&mut self) {
    self.bytes.zeroize();
  }
}

struct VaultState {
  strict_mlock: bool,
  keys: HashMap<String, LockedSecret>,
}

impl VaultState {
  fn all_keys_locked(&self) -> bool {
    !self.keys.is_empty() && self.keys.values().all(|entry| entry._lock_guard.is_some())
  }
}

fn vault() -> &'static Mutex<VaultState> {
  static VAULT: OnceLock<Mutex<VaultState>> = OnceLock::new();
  VAULT.get_or_init(|| {
    Mutex::new(VaultState {
      strict_mlock: false,
      keys: HashMap::new(),
    })
  })
}

fn make_slot_key(key_id: &str, key_version: u32) -> String {
  format!("{key_id}@v{key_version}")
}

fn to_hex(bytes: &[u8]) -> String {
  const HEX: &[u8; 16] = b"0123456789abcdef";
  let mut out = String::with_capacity(bytes.len() * 2);
  for &b in bytes {
    out.push(HEX[(b >> 4) as usize] as char);
    out.push(HEX[(b & 0x0f) as usize] as char);
  }
  out
}

#[napi]
pub fn configure_vault(strict_mlock: bool) -> Result<bool> {
  let mut guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;
  guard.strict_mlock = strict_mlock;
  Ok(true)
}

#[napi]
pub fn register_managed_secret(key_id: String, key_version: u32, secret: Buffer) -> Result<bool> {
  if secret.is_empty() {
    return Err(Error::from_reason("CUSTODY_EMPTY_SECRET"));
  }

  let mut raw = Zeroizing::new(secret.to_vec());
  let lock_res = region::lock(raw.as_ptr(), raw.len());

  let mut guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;

  let lock_guard = match lock_res {
    Ok(lg) => Some(lg),
    Err(_) if !guard.strict_mlock => None,
    Err(e) => {
      raw.zeroize();
      return Err(Error::from_reason(format!("CUSTODY_MLOCK_FAILED:{e}")));
    }
  };

  let slot = make_slot_key(&key_id, key_version);
  guard.keys.insert(
    slot,
    LockedSecret {
      bytes: raw,
      _lock_guard: lock_guard,
    },
  );
  Ok(guard.all_keys_locked())
}

#[napi]
pub fn rotate_managed_key(key_id: String, old_version: u32) -> Result<bool> {
  let mut guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;
  let removed = guard.keys.remove(&make_slot_key(&key_id, old_version)).is_some();
  Ok(removed)
}

#[napi]
pub fn sign_with_managed_key(key_id: String, key_version: u32, payload: Buffer) -> Result<String> {
  let guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;
  let slot = make_slot_key(&key_id, key_version);
  let entry = guard
    .keys
    .get(&slot)
    .ok_or_else(|| Error::from_reason("CUSTODY_KEY_NOT_FOUND"))?;

  let mut mac = HmacSha256::new_from_slice(entry.bytes.as_slice())
    .map_err(|_| Error::from_reason("CUSTODY_HMAC_INIT_FAILED"))?;
  mac.update(payload.as_ref());
  let digest = mac.finalize().into_bytes();
  Ok(to_hex(&digest))
}

#[napi]
pub fn verify_with_managed_key(
  key_id: String,
  key_version: u32,
  payload: Buffer,
  expected_hex: String,
) -> Result<bool> {
  let actual_hex = sign_with_managed_key(key_id, key_version, payload)?;
  let a = actual_hex.as_bytes();
  let b = expected_hex.trim().to_ascii_lowercase();
  let b_bytes = b.as_bytes();
  if a.len() != b_bytes.len() {
    return Ok(false);
  }
  Ok(bool::from(a.ct_eq(b_bytes)))
}

#[napi]
pub fn zeroize_all() -> Result<u32> {
  let mut guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;
  let count = guard.keys.len() as u32;
  guard.keys.clear();
  Ok(count)
}

#[napi]
pub fn is_memory_locked() -> Result<bool> {
  let guard = vault()
    .lock()
    .map_err(|_| Error::from_reason("CUSTODY_VAULT_LOCK_POISONED"))?;
  Ok(guard.all_keys_locked())
}
