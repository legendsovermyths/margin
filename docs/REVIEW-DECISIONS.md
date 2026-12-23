# Decisions made while you were away

*Started 23 December 2026, 5:30 pm. One line per decision: what I chose, why, and how to change it. Delete this file once you've been through it.*

## Please look at these first

- **Do the flagged moves feel right at 550?** You now get about 4 a game instead of 6, plus about 3 or 4 finer points. If that is still too many or too few, tell me which.
- **Maia-3's licence (AGPL).** Combining it with Margin is fine for you to use. If you ever publish the app, the whole app's source has to be offered under AGPL terms. Worth proper advice before an App Store release.

## Step 3: your level

| Decision | Why | To change it |
|---|---|---|
| On the Mac, the human model (Maia-3) runs on **ONNX Runtime 1.24.3**. | It works, and takes about 12 ms a position on one core. | `apps/desktop/package.json` |
| On the iPhone it runs on **Apple's Core ML** instead. | Microsoft's download server for the iPhone version has a certificate that doesn't match its name. I didn't bypass that check, because the file would ship inside your app. Core ML was the plan's fallback, is part of iOS, and adds no outside code. | Revisit once their certificate is fixed. |
| The model file is a **community conversion** of the official Maia-3 weights. | The official release is PyTorch only. I compared it with the official model on 1,200 positions: same legal moves, and no move's probability off by more than 0.4 points. | `packages/core/bench/human.ts` repeats the check. |

| The iPhone model uses **full-precision numbers** (20 MB instead of 10). | With the smaller version some chances were off by up to 3.9 points, enough to give a move different grades on the phone and the Mac. Now it's at most 0.07. | `margin-human/scripts/convert.py` |
| Your rating is **converted to the Lichess scale** for every rule. | The model and the curves were made on Lichess games. Your 550 is about 1040 there. | `core/level/rating.ts` |
| A finer point needs a gap of **5 points or more**. | With smaller gaps there were over 6 a game, mostly trivia. | `LEVEL_RULES.finerFrom` |
| Below about 1200 on chess.com, an **inaccuracy only counts if it missed a piece**. | It was the plan's rule. It removes most of the noise in your games. | `LEVEL_RULES.inaccuraciesFrom` |
| A missed chance that wasn't concrete is graded **by what it cost**. | Otherwise a 20-point slip that most of your peers avoid would have been let off. | `concreteMiss` in `core/level/level.ts` |
| Move list marks: a **small dot** for a finer point, a **+** for a good find, on your own moves only. | Quiet, so the real errors still stand out. | `MoveMark` in `ReviewScreen.tsx` |

## Step 4: the why

| Decision | Why | To change it |
|---|---|---|
| A claim like "wins the knight" is made only when **three separate searches** agree. | It took claims that hold from 93.7% to all 266 on the tuning games. It costs about 1M extra nodes per explained move, a few seconds a game. | `passes/verify.ts` |
| Where less is certain, the text **says less**: "wins at least a pawn" instead of "wins material". | The plan's rule: say less rather than lower the bar. | `WINS` in `bubble.ts` |
| Quiet mistakes say **what happens next**: "If both sides play well from here, your king ends up in more danger." | The plan asked for a test before claiming causes. This version passes it: such a difference shows up after 47% of mistakes and 16% of good moves. My first version failed and was thrown away. | `explain/outlook.ts` |
| **"Next time"** gives one habit per mistake, only on your own errors. | You wanted to know what to improve, not only what went wrong. 16 habits, chosen by the reason. | `explain/tips.ts` |
| "Why is White better?" sits **under the bubble** on both apps (key `w` on the Mac). It doesn't open by itself. | It answers a different question from the bubble, so it shouldn't crowd it. | `WhyBetter.tsx`, `CoachNote.tsx` |
| The panel says nothing about the position **while a king is in check**, apart from material. | The old Stockfish can't score those, and 5 of my first 2,254 statements were wrong for that reason. | `positional/balance.ts` |

## Step 5: the review flow

## Step 6: patterns and publishing

## Things that didn't work, or missed their target

## Not done, and why

- **iPhone install and timing.** You asked to wait until everything is built.
- **Nothing was pushed or merged.** Every step is its own commit on this branch.
