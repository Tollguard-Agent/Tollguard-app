;; Cannot obtain administrator privileges or impersonate an approved writer.
(define-public (pause) (contract-call? .replay-guard pause))
(define-public (forge (key {operator: (buff 32), merchant: (buff 32), pay: (buff 32)})
    (issuer (buff 32)) (expiry uint))
  (contract-call? .replay-guard consume key (get pay key) u1 issuer expiry))
