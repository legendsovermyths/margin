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
| Quiet mistakes say **what happens next**: "If both sides play well from here, most likely your king ends up in more danger." | The plan asked for a test before claiming causes. This version passes it: such a difference shows up after 47% of mistakes and 16% of good moves. My first version failed and was thrown away. | `explain/outlook.ts` |
| **"Next time"** gives one habit per mistake, only on your own errors. | You wanted to know what to improve, not only what went wrong. 16 habits, chosen by the reason. | `explain/tips.ts` |
| "Why is White better?" sits **under the bubble** on both apps (key `w` on the Mac). It doesn't open by itself. | It answers a different question from the bubble, so it shouldn't crowd it. | `WhyBetter.tsx`, `CoachNote.tsx` |
| The panel says nothing about the position **while a king is in check**, apart from material. | The old Stockfish can't score those, and 5 of my first 2,254 statements were wrong for that reason. | `positional/balance.ts` |

## Step 5: the review flow

| Decision | Why | To change it |
|---|---|---|
| On the Mac the start screen is **the panel beside the board**, not a separate page. On the iPhone it is the game summary you already had. | Nothing is hidden, and it costs no extra click. | `StartCard.tsx`, `SummaryScreen.tsx` |
| The three moments are chosen by **cost × how many at your level find better × a clear reason**. | A blunder nobody at 550 would avoid teaches less than one most would. | `guidedMoments` in `core/guide/guide.ts` |
| If you lose without a real mistake, it offers your **costliest finer points**. | Otherwise a lost game could say "nothing to learn". | same |
| **"Usual at your level"** comes from 394,000 Lichess player-sides. | Real data instead of a guess. The range is wide (54–81% at your level), which is why one game's accuracy says little. People tend to analyse games they care about, so it may be slightly off. | `USUAL` in `guide.ts` |
| A position you didn't find **comes back tomorrow**; one you found doesn't. | Same schedule as missed puzzles. If a position had several good answers it can't be a puzzle, so only your answer is saved. | `app/review/moment.ts` |
| On the iPhone, **"Why?"** is next to the evaluation, always visible. | Under the text it was below the fold. | `EvalWhy` in `CoachNote.tsx` |
| While explanations are being checked, a move shows its verdict and **"Working out why"**. | The check takes a few seconds, and the panel was blank meanwhile. | `ReviewScreen.tsx` |

## Step 6: patterns and publishing

| Decision | Why | To change it |
|---|---|---|
| A pattern needs **5 games, 3 of them with it, and at least 1 in 5**. "More" or "less often lately" needs a statistical test. | So one bad day doesn't become a habit. | `core/patterns/patterns.ts` |
| Patterns is **a tab of You** on the Mac (its own screen until You was built), and under **You** on the iPhone. | The phone's tab bar is full. | `PatternsScreen.tsx` on each |
| Older reviews are **not updated by themselves**. A button does it. | Each takes some seconds of engine time, and you may have many. | same |
| **"What's the threat?"** always means your *opponent's* threat. | My first version told you what your own move threatened, which was correct and useless. | `explain/threat.ts` |
| It says **"No threat stands out"**, not "there is no threat". | It is right 93% of the time on unseen games, not always. | same |
| **"This looks wrong"** saves on the device, and in your account when you're signed in. You can also export the file. | So a report can be looked into without the device at hand. | Settings → Review → Reports |
| Read aloud uses **the system's own voices** (one new Expo module on the iPhone, `expo-speech`). | No cost, works offline. | `readAloud` setting |
| Reading aloud was tested for its text, **not by ear**. | I can't hear it. Worth a try from you. | – |

## The final test

| Decision | Why | To change it |
|---|---|---|
| I tested on **two sets of 100 unseen games**, not one. | I had looked at the failures in the first set, so it was no longer a fair test. | [REVIEW-REPORT.md](REVIEW-REPORT.md) |
| Where a quiet mistake leads is now said as **"most likely"**. | It holds about nine times in ten, which isn't enough to state as fact. | `noConcreteReason` in `bubble.ts` |
| A bad exchange reads **"Kxf7 takes back, and a knight is worth more than a pawn"**. | It is always true, and it says why. | `badTrade` in `bubble.ts` |
| Claims are **not checked twice as deeply**. | I tried it: the same share held, for more waiting. | `VERIFY_NODES` in `passes/verify.ts` |
| I kept the checks even though a full review takes **about 31 s**. | You asked for correct first. *Fast* takes about 22 s. | Settings → Depth |

## Things that didn't work, or missed their target

- **Claims that hold: 98.0% on unseen games, target 99%.** After the changes above, the claims stated as fact hold 99.0% of the time, but on games I had already looked at. "Wins a pawn" a few moves later is the weakest kind.
- **Speed: about 31 s for a full review on your Mac, target about 20.** The first look takes 3 s.
- **A concrete reason for players under 1200: 96.7% on unseen games, target 98%.** On your games it is 98%.
- **An independent review of steps 4 to 6 found 12 bugs before you could.** All are fixed. The worst: going back to a guided moment saved it twice; pressing Next while a move was being checked credited the answer to the next moment; and "Update" in Patterns on the iPhone would have replaced the Mac's deeper reviews with shallower ones.
- **"What's the threat?" was wrong 1 time in 7 with a single search.** It now takes two that agree.
- **Development as a reason** ("your pieces come out more slowly") didn't hold up in deeper lines, so it isn't used.
- **Good moves with nothing to say:** 1% of yours still only get the engine's opinion. The target was 0. They are quiet pawn moves where anything else would be made up.

## Not done, and why

- **iPhone install and timing.** You asked to wait until everything is built. A full review there may take a minute or two, so time it first.
- **VoiceOver.** The labels are there, but nobody has used the new screens with it.
- **Nothing was pushed or merged.** Every step is its own commit on this branch.
