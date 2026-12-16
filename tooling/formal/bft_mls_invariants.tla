---- MODULE bft_mls_invariants ----
EXTENDS Naturals, FiniteSets

CONSTANTS Validators, Quorum, MaxLevel

ASSUME Cardinality(Validators) = 4
ASSUME Quorum = 3
ASSUME MaxLevel = 4

\* Bell-LaPadula MLS Invariants
NoReadUp(sLevel, oLevel, sComps, oComps) ==
  (sLevel >= oLevel) /\ (oComps \subseteq sComps)

NoWriteDown(sLevel, tLevel, sComps, tComps) ==
  (sLevel <= tLevel) /\ (sComps \subseteq tComps)

\* BFT Safety Invariant: No two conflicting proposals can both reach Quorum
\* when equivocating validators are excluded from valid vote tallies.
BftSingleCommitSafety(votesA, votesB, equivocators) ==
  LET validA == votesA \ equivocators
      validB == votesB \ equivocators
  IN ~((Cardinality(validA) >= Quorum) /\ (Cardinality(validB) >= Quorum))

====
