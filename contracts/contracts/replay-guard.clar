;; G1. The three approval principals and guardian below are Simnet fixtures.
;; A deployment must bind independently controlled addresses and a permanent domain.
;; Refuse accidental publication of the fixture council from another deployer.
(define-constant fixture-deployer
  (unwrap-panic (if (is-eq tx-sender 'STC5KHM41H6WHAST7MWWDD807YSPRQKJ68T330BQ) (some tx-sender) none)))
(define-constant domain-id 0x0101010101010101010101010101010101010101010101010101010101010101)
(define-constant council (list
  'ST1THWXQ8368SDN2MJGE4BMDKMCHZ2GSVTSQDA7QF
  'ST3AZN3BSQYJ5VWMNG92N88Z4G9498VYSHDZD9EK
  'ST1YXCNCJT2NJZR6G4NYNE6NZ0CPDKPWKVJDRPKTJ))
(define-constant guardian 'ST322WZQS5ZDP0EQR8K869YNDJQDSQKFX7QYZET3K)
(define-constant denied (err u403))
(define-constant invalid (err u400))
(define-constant retired (err u410))
(define-constant frozen (err u423))
(define-constant replay (err u409))

(define-data-var paused bool false)
(define-data-var successor (optional principal) none)
(define-data-var revision uint u0)
(define-map approvals (buff 32) {voter: principal, until: uint})
(define-map writers {writer: principal, generation: uint}
  {issuer: (buff 32), activation: uint, retirement: uint, revoked: bool})
(define-map blocked (buff 32) bool)
(define-map consumed {operator: (buff 32), merchant: (buff 32), pay: (buff 32)}
  {digest: (buff 32), writer: principal, generation: uint, height: uint})

(define-read-only (get-status)
  {operator: domain-id, paused: (var-get paused), successor: (var-get successor),
   revision: (var-get revision)})
(define-read-only (get-writer (writer principal) (generation uint))
  (map-get? writers {writer: writer, generation: generation}))
(define-read-only (issuer-blocked (issuer (buff 32)))
  (default-to false (map-get? blocked issuer)))
(define-read-only (get-consumption (key {operator: (buff 32), merchant: (buff 32), pay: (buff 32)}))
  (map-get? consumed key))

;; Two different direct callers approve the same typed operation at one revision.
;; Any executed change or emergency pause invalidates outstanding votes.
(define-private (vote (proposal (buff 32)) (expected uint))
  (let ((prior (map-get? approvals proposal)))
    (asserts! (and (is-eq tx-sender contract-caller) (is-some (index-of? council tx-sender))) denied)
    (asserts! (is-none (var-get successor)) frozen)
    (asserts! (is-eq expected (var-get revision)) retired)
    (if (match prior p (< stacks-block-height (get until p)) false)
      (begin
        (asserts! (not (is-eq tx-sender (get voter (unwrap-panic prior)))) denied)
        (map-delete approvals proposal)
        (var-set revision (+ expected u1))
        (print {approved: proposal, revision: expected})
        (ok true))
      (begin
        (map-set approvals proposal {voter: tx-sender, until: (+ stacks-block-height u24)})
        (ok false)))))

(define-public (pause)
  (begin
    (asserts! (and (is-eq tx-sender guardian) (is-eq contract-caller guardian)) denied)
    (asserts! (and (not (var-get paused)) (is-none (var-get successor))) frozen)
    (var-set revision (+ (var-get revision) u1))
    (ok (var-set paused true))))

(define-public (resume (rev uint))
  (if (try! (vote (sha256 (unwrap-panic (to-consensus-buff? {op: "resume", rev: rev}))) rev))
    (ok (var-set paused false)) (ok false)))

(define-public (schedule (rev uint) (writer principal) (generation uint)
    (issuer (buff 32)) (activation uint) (retirement uint))
  (let ((id {writer: writer, generation: generation}))
    (asserts! (and (is-some (get name (unwrap! (principal-destruct? writer) invalid)))
      (> generation u0) (is-eq (len issuer) u32) (not (issuer-blocked issuer))
      (>= activation (+ stacks-block-height u12)) (> retirement activation)) invalid)
    (asserts! (is-none (map-get? writers id)) retired)
    (if (try! (vote (sha256 (unwrap-panic (to-consensus-buff?
        {op: "schedule", rev: rev, id: id, issuer: issuer, activation: activation, retirement: retirement}))) rev))
      (ok (map-insert writers id {issuer: issuer, activation: activation, retirement: retirement, revoked: false}))
      (ok false))))

;; Retirement can only move earlier. Revocation is permanent for this generation.
(define-public (retire (rev uint) (writer principal) (generation uint) (height uint))
  (let ((id {writer: writer, generation: generation})
        (w (unwrap! (map-get? writers id) retired)))
    (asserts! (and (not (get revoked w)) (< height (get retirement w))) invalid)
    (if (try! (vote (sha256 (unwrap-panic (to-consensus-buff?
        {op: "retire", rev: rev, id: id, height: height}))) rev))
      (ok (map-set writers id (merge w {retirement: height, revoked: (<= height stacks-block-height)})))
      (ok false))))

(define-public (revoke-issuer (rev uint) (issuer (buff 32)))
  (begin
    (asserts! (is-eq (len issuer) u32) invalid)
    (if (try! (vote (sha256 (unwrap-panic (to-consensus-buff?
        {op: "revoke", rev: rev, issuer: issuer}))) rev))
      (ok (map-set blocked issuer true)) (ok false))))

;; Sealing is irreversible. The successor is a principal, never a dynamic call.
(define-public (seal (rev uint) (target principal))
  (begin
    (asserts! (and (var-get paused) (not (is-eq target (as-contract tx-sender)))
      (is-some (get name (unwrap! (principal-destruct? target) invalid)))) invalid)
    (if (try! (vote (sha256 (unwrap-panic (to-consensus-buff?
        {op: "seal", rev: rev, target: target}))) rev))
      (ok (var-set successor (some target))) (ok false))))

(define-read-only (check-writer (writer principal) (generation uint) (issuer (buff 32)) (expiry uint))
  (let ((w (unwrap! (get-writer writer generation) denied)))
    (asserts! (and (not (var-get paused)) (is-none (var-get successor))) frozen)
    (asserts! (and (not (get revoked w)) (not (issuer-blocked issuer))
      (is-eq issuer (get issuer w))) denied)
    (asserts! (and (>= stacks-block-height (get activation w))
      (< stacks-block-height (get retirement w)) (<= expiry (get retirement w))) retired)
    (ok true)))

(define-public (consume (key {operator: (buff 32), merchant: (buff 32), pay: (buff 32)})
    (digest (buff 32)) (generation uint) (issuer (buff 32)) (expiry uint))
  (let ((entry {digest: digest, writer: contract-caller, generation: generation, height: stacks-block-height}))
    (asserts! (and (is-eq (get operator key) domain-id)
      (is-eq (len (get merchant key)) u32) (is-eq (len (get pay key)) u32)
      (is-eq (len digest) u32)) invalid)
    (try! (check-writer contract-caller generation issuer expiry))
    (asserts! (< stacks-block-height expiry) retired)
    (asserts! (map-insert consumed key entry) replay)
    (print {key: key, consumption: entry})
    (ok true)))
