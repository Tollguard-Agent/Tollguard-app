;; Strict profile 1. Token, guard and ABI are fixed in this source.
(define-constant writer-version u2)
(define-constant token 'SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token)
(define-constant invalid (err u400))
(define-constant unauthorized (err u401))

(define-private (account (p principal))
  (match (principal-destruct? p) parts (is-none (get name parts)) failure false))

(define-public (settle
  (q {domain: (string-ascii 9), profile: uint, network: uint, mode: (string-ascii 8),
      operator: (buff 32), merchant: (buff 32), pay: (buff 32), purchase: (buff 32),
      delivery: (buff 32), request: (buff 32), resource: (buff 32), subject: (optional (buff 32)),
      payer: principal, payee: principal, amount: uint, token: principal, asset: (string-ascii 10),
      destination: principal, entrypoint: (string-ascii 8), sponsorship: (string-ascii 7),
      sponsor: principal, depth: uint, issued: uint, expires: uint,
      strict: (optional {version: uint, guard: principal, generation: uint, issuer: (buff 32), expiry: uint})})
  (signature (buff 65)))
  (let ((s (unwrap! (get strict q) invalid))
        (digest (sha256 (unwrap! (to-consensus-buff? q) invalid)))
        (key {operator: (get operator q), merchant: (get merchant q), pay: (get pay q)}))
    (asserts! (and (is-eq tx-sender contract-caller) (is-eq tx-sender (get payer q))
      (account tx-sender) (account (get payee q)) (account (get sponsor q))
      (not (is-eq tx-sender (get payee q))) (not (is-eq tx-sender (get sponsor q)))
      (is-eq tx-sponsor? (some (get sponsor q)))) unauthorized)
    (asserts! (and (is-eq chain-id u2147483648) (is-eq (get network q) chain-id)
      (is-eq (get domain q) "tollguard") (is-eq (get profile q) u1)
      (is-eq (get mode q) "strict") (is-eq (get entrypoint q) "settle")
      (is-eq (get destination q) (as-contract tx-sender))
      (is-eq (get guard s) .replay-guard) (is-eq (get version s) writer-version)
      (is-eq (get token q) token) (is-eq (get asset q) "sbtc-token")
      (or (is-eq (get sponsorship q) "managed") (is-eq (get sponsorship q) "byos"))
      (or (is-eq (get depth q) u1) (is-eq (get depth q) u2))
      (> (get amount q) u0) (<= (get amount q) u18446744073709551615)
      (> (get issued q) u0) (> (get expires q) (get issued q))
      (<= (- (get expires q) (get issued q)) u120)
      (is-eq (len (get purchase q)) u32) (is-eq (len (get request q)) u32)
      (is-eq (len (get delivery q)) u32) (is-eq (len (get resource q)) u32)
      (match (get subject q) value (is-eq (len value) u32) true)) invalid)
    (asserts! (< stacks-block-height (get expiry s)) (err u410))
    (asserts! (is-eq (len signature) u65) unauthorized)
    (asserts! (is-eq (get issuer s)
      (sha256 (unwrap! (secp256k1-recover? digest signature) unauthorized))) unauthorized)
    (try! (contract-call? .replay-guard consume key digest (get generation s) (get issuer s) (get expiry s)))
    (asserts! (try! (contract-call? 'SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token transfer
      (get amount q) tx-sender (get payee q) (some digest))) (err u502))
    (ok true)))
