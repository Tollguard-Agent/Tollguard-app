    ;; Isolated G2 rehearsal, inserted into consume before any local write.
    (let ((parent (contract-call? .replay-guard get-status)))
      (asserts! (and (is-eq (get operator parent) domain-id)
                     (is-eq (get successor parent) (some (as-contract tx-sender)))) frozen)
      (asserts! (not (contract-call? .replay-guard issuer-blocked issuer)) denied)
      (asserts! (is-none (try! (contract-call? .history lookup key))) replay))
