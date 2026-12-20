;; Simnet only. The two special amounts model token failure modes.
(define-fungible-token sbtc-token)
(define-public (fund (payer principal)) (ft-mint? sbtc-token u50000 payer))
(define-read-only (balance (who principal)) (ft-get-balance sbtc-token who))
(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))
  (begin
    (asserts! (is-eq tx-sender sender) (err u403))
    (try! (ft-transfer? sbtc-token amount sender recipient))
    (print memo)
    (asserts! (not (is-eq amount u501)) (err u501))
    (ok (not (is-eq amount u502)))))
