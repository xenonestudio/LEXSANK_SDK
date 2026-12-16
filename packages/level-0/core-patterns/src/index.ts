// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

function splitSegments(input: string, separator: string): string[] {
  if (!input) return [];
  return input.split(separator).filter((seg) => seg.length > 0);
}

function collapseWildcards(segments: readonly string[]): string[] {
  const out: string[] = [];
  for (const seg of segments) {
    if (seg === "**" && out[out.length - 1] === "**") continue;
    out.push(seg);
  }
  return out;
}

export function matchesPattern(pattern: string, target: string, separator = ":"): boolean {
  const pSegs = collapseWildcards(splitSegments(pattern, separator));
  const tSegs = splitSegments(target, separator);
  const memo = new Map<number, boolean>();
  const stride = tSegs.length + 1;

  const matchAt = (pi: number, ti: number): boolean => {
    if (pi === pSegs.length && ti === tSegs.length) return true;
    if (pi === pSegs.length) return false;

    const key = pi * stride + ti;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    let matched = false;
    const p = pSegs[pi];
    if (p === "**") {
      if (pi === pSegs.length - 1) {
        matched = true;
      } else {
        for (let k = ti; k <= tSegs.length; k++) {
          if (matchAt(pi + 1, k)) {
            matched = true;
            break;
          }
        }
      }
    } else if (ti < tSegs.length && (p === "*" || p === tSegs[ti])) {
      matched = matchAt(pi + 1, ti + 1);
    }

    memo.set(key, matched);
    return matched;
  };

  return matchAt(0, 0);
}

interface TrieNode<T> {
  readonly children: Map<string, TrieNode<T>>;
  readonly values: T[];
}

function createNode<T>(): TrieNode<T> {
  return { children: new Map(), values: [] };
}

export class PatternIndex<T> {
  private readonly root: TrieNode<T> = createNode<T>();
  private readonly separator: string;

  public constructor(separator = ":") {
    this.separator = separator;
  }

  public add(pattern: string, value: T): void {
    const segs = collapseWildcards(splitSegments(pattern, this.separator));
    let node = this.root;
    for (const seg of segs) {
      let next = node.children.get(seg);
      if (!next) {
        next = createNode<T>();
        node.children.set(seg, next);
      }
      node = next;
    }
    node.values.push(value);
  }

  public match(target: string): readonly T[] {
    const tSegs = splitSegments(target, this.separator);
    const results = new Set<T>();
    const visited = new WeakMap<TrieNode<T>, Set<number>>();

    const walk = (node: TrieNode<T>, ti: number): void => {
      let seenTi = visited.get(node);
      if (seenTi?.has(ti)) return;
      if (!seenTi) {
        seenTi = new Set<number>();
        visited.set(node, seenTi);
      }
      seenTi.add(ti);

      if (ti === tSegs.length) {
        for (const v of node.values) results.add(v);
        const multi = node.children.get("**");
        if (multi) walk(multi, ti);
        return;
      }

      const seg = tSegs[ti];
      if (seg !== undefined) {
        const exact = node.children.get(seg);
        if (exact) walk(exact, ti + 1);
      }

      const single = node.children.get("*");
      if (single) walk(single, ti + 1);

      const multi = node.children.get("**");
      if (multi) {
        for (let k = ti; k <= tSegs.length; k++) {
          walk(multi, k);
        }
      }
    };

    walk(this.root, 0);
    return Array.from(results);
  }
}
