// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type ClassInput = string | false | null | undefined;

export function cn(...inputs: ReadonlyArray<ClassInput>): string {
  const parts: string[] = [];
  for (const input of inputs) {
    if (typeof input === 'string' && input.trim().length > 0) {
      parts.push(input.trim());
    }
  }
  return parts.join(' ');
}
