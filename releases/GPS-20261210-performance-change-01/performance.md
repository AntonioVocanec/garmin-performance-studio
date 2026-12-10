# Anchored performance change

Paired archive timings used identical inputs, alternating execution order and all 353 anchors. See benchmark.json for group denominators, overlapping reason counts and mutually exclusive statuses. The previous history payload matched exactly after removing the new field. Math-only timings reused a classified archive response. UI observations come from four smoke runs. The 20 loopback API measurements are repeated warm requests against one example. These values do not estimate a production percentile.

The 17 consistent lower heart-rate results describe anchors with potentially overlapping histories. They do not represent 17 independent fitness changes. No consistent pace classification was found on the real sample. Synthetic tests cover both directions and isolated-day sensitivity. No threshold was retuned after archive review. LOO applicability reporting was clarified and the same snapshot used for final results.

Existing rollback procedure: stop the production service, restore its previous backend files and previous-live-dist index from the verified release backup, then restart and verify health and assets. There was no migration. The existing user database stays in place. All private activity examples remain outside Git.
