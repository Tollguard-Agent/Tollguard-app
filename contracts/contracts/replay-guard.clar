;; Simnet prototype only. Recording an ID does not prove an sBTC transfer.
(define-constant err-replayed (err u409))
(define-constant err-length (err u400))
(define-map consumed {payer: principal, pay-id: (buff 32)} bool)

(define-read-only (was-consumed (payer principal) (pay-id (buff 32)))
  (default-to false (map-get? consumed {payer: payer, pay-id: pay-id})))

(define-public (consume (pay-id (buff 32)))
  (begin
    (asserts! (is-eq (len pay-id) u32) err-length)
    (asserts! (map-insert consumed {payer: tx-sender, pay-id: pay-id} true) err-replayed)
    (ok true)))
