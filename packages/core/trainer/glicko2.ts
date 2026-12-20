/**
 * Glicko-2 rating system (Mark Glickman, "Example of the Glicko-2 system",
 * 2012), implemented from the published description.
 */
export interface Rating {
  rating: number;
  rd: number;
  vol: number;
}

export const DEFAULT_RATING: Rating = { rating: 1500, rd: 350, vol: 0.06 };
const SCALE = 173.7178;
/** System constant: how much volatility may change. */
const TAU = 0.5;
const EPS = 0.000001;

export interface Game {
  rating: number;
  rd: number;
  /** 1 win, 0.5 draw, 0 loss. */
  score: number;
}

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muj: number, phij: number) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)));

/** Update a rating after one rating period containing `games`. */
export function update(player: Rating, games: readonly Game[]): Rating {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  if (!games.length) {
    const phiStar = Math.sqrt(phi * phi + player.vol * player.vol);
    return { ...player, rd: Math.min(350, phiStar * SCALE) };
  }
  let vInv = 0;
  let deltaSum = 0;
  for (const o of games) {
    const muj = (o.rating - 1500) / SCALE;
    const phij = o.rd / SCALE;
    const e = E(mu, muj, phij);
    vInv += g(phij) ** 2 * e * (1 - e);
    deltaSum += g(phij) * (o.score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // New volatility by the Illinois algorithm.
  const a = Math.log(player.vol ** 2);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPS) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * deltaSum;
  return { rating: muNew * SCALE + 1500, rd: Math.max(30, Math.min(350, phiNew * SCALE)), vol };
}

/** Rate one puzzle attempt (each attempt is its own rating period). */
export function ratePuzzle(player: Rating, puzzle: { rating: number; rd: number }, solved: boolean): Rating {
  return update(player, [{ rating: puzzle.rating, rd: puzzle.rd, score: solved ? 1 : 0 }]);
}
