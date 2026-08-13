# Concepts

An event is an observed execution fact. Correlation means events probably belong to the same execution. Causality means one event helped produce another. Error Graph stores separate confidence values because a shared trace does not prove every event caused every later event.

A failure graph labels the likely origin as `root_cause`, downstream failed nodes as `propagation`, and the user-visible endpoint as `symptom`. Conclusions remain candidates with evidence, not certainty claims.
