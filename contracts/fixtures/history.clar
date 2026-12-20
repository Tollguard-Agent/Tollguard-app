;; Simnet fault injection at the boundary of the G1 historical reader.
(define-data-var offline bool false)
(define-public (set-offline (value bool)) (ok (var-set offline value)))
(define-read-only (lookup (key {operator: (buff 32), merchant: (buff 32), pay: (buff 32)}))
  (if (var-get offline) (err u503)
    (ok (contract-call? .replay-guard get-consumption key))))
