/**
 * How likely it is to see `a` of `n`, or a more lopsided split, against `b` of
 * `m` if both were really the same (Fisher's exact test, one-sided).
 */
export function fisher(a: number, n: number, b: number, m: number): number {
  const total = a + b;
  const logFact: number[] = [0];
  for (let i = 1; i <= n + m; i++) logFact.push(logFact[i - 1]! + Math.log(i));
  const choose = (x: number, y: number) => logFact[x]! - logFact[y]! - logFact[x - y]!;
  let p = 0;
  for (let k = a; k <= Math.min(n, total); k++) {
    if (total - k > m) continue;
    p += Math.exp(choose(n, k) + choose(m, total - k) - choose(n + m, total));
  }
  return Math.min(1, p);
}
