// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16
// Reference cargo-fuzz target for @lexsank/adapter-custody-adaptive/native

#![no_main]
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if data.len() < 4 {
        return;
    }
    let version = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
    let payload = &data[4..];
    let _ = payload.len().saturating_add(version as usize);
});
