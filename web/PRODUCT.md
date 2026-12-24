# Product

<!-- impeccable:product-schema 1 -->

Drawn from the team's own notes and the code, not from an interview.

## Platform

web

## Users
Software developers about to install an update to an open source package, and the people who look after security for them. They want to know if the update does anything it didn't do before.

## Product Purpose
Aegis runs the old and the new version of a package, compares what each one does, and says whether to install the update. It succeeds when someone can decide, and can see why.

## Positioning
Aegis takes the suspect lines out and runs the update again. If the new behavior stops, those lines are the cause.

## Operating Context
Used at the moment of updating, next to release notes and a vulnerability scanner, not in place of them. Shown to hackathon judges on a laptop.

## Capabilities and Constraints
- Four answers: Block, Review, Inconclusive, Pass. Fixed rules decide. An AI may suggest an explanation, kept apart from the evidence.
- Pass is never described as safe.
- Sleeper is the testing engine. The backend connects through adapters in `src/backend`, which design work must not change.
- Contributor details are context only, never proof of intent.

## Brand Commitments
- Name: Aegis. Logo: the team's wordmark, with a slanted A.
- Background music is welcome. No voice-over and no sound effects.
- The page opens with an ad that scrolling moves.

## Evidence on Hand
- Labeled sample reports in `src/backend/samples`. All investigations shown are made up.
- Three public incidents with sources: ctx (2022), ultralytics (2024), chalk (2025).
- None yet: customers, testimonials, real benchmark results. Do not invent them.

## Product Principles
- Show what happened before saying what it means.
- Say what is not known.
- Plain words first, details one step away.

## Accessibility & Inclusion
Keyboard use, readable contrast, and a version without motion.
