# Inventario de librerías de Tollguard

Generado con `pnpm inventory` tras instalar el lockfile. Incluye dependencias npm directas y transitivas de ejecución, desarrollo y pruebas. El ámbito de ejecución incluye los frameworks de los adaptadores. Changesets se ejecuta como herramienta externa de versionado y no forma parte del lockfile. [Descargar CSV](OSS.csv). La función proviene de la descripción del paquete. En las transitivas figura el consumidor inmediato. Se excluyen servicios y herramientas externas como Clarinet, Docker, Node.js y pnpm.

Uso comercial según la licencia declarada. Conservar licencias y avisos al redistribuir, revisar cambios y NOTICE en Apache y la cláusula de no aval en BSD. Revisar los artefactos finales antes de publicar.

[MIT](https://opensource.org/license/mit) · [ISC](https://opensource.org/license/isc-license-txt) · [BSD-3-Clause](https://opensource.org/license/bsd-3-clause) · [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) · [Unlicense](https://spdx.org/licenses/Unlicense.html)

| Paquete y versión | Función | Uso o consumidor | Licencia | Uso comercial |
|---|---|---|---|---|
| [@hono/node-server@1.19.9](https://www.npmjs.com/package/@hono/node-server/v/1.19.9) | Node.js Adapter for Hono | Servidor HTTP local para pruebas Hono | MIT | Sí, con condiciones |
| [@noble/hashes@1.1.5](https://www.npmjs.com/package/@noble/hashes/v/1.1.5) | Audited & minimal 0-dependency JS implementation of SHA2, SHA3, RIPEMD, BLAKE2/3, HMAC, HKDF, PBKDF2, Scrypt | @stacks/transactions, c32check | MIT | Sí, con condiciones |
| [@noble/secp256k1@1.7.1](https://www.npmjs.com/package/@noble/secp256k1/v/1.7.1) | Fastest JS implementation of secp256k1. Independently audited, high-security, 0-dependency ECDSA & Schnorr signatures | @stacks/transactions | MIT | Sí, con condiciones |
| [@stacks/common@7.8.0](https://www.npmjs.com/package/@stacks/common/v/7.8.0) | Common Stacks utilities | @stacks/network, @stacks/transactions | MIT | Sí, con condiciones |
| [@stacks/network@7.8.0](https://www.npmjs.com/package/@stacks/network/v/7.8.0) | Library for Stacks network operations | @stacks/transactions | MIT | Sí, con condiciones |
| [@stacks/transactions@7.8.0](https://www.npmjs.com/package/@stacks/transactions/v/7.8.0) | Javascript library for constructing transactions on the Stacks blockchain. | @tollguard-stacks/protocol, @tollguard-stacks/sdk, @tollguard/signer, @tollguard/sponsorship | MIT | Sí, con condiciones |
| [@types/body-parser@2.2.0](https://www.npmjs.com/package/@types/body-parser/v/2.2.0) | TypeScript definitions for body-parser | @types/express | MIT | Sí, con condiciones |
| [@types/connect@3.4.38](https://www.npmjs.com/package/@types/connect/v/3.4.38) | TypeScript definitions for connect | @types/body-parser | MIT | Sí, con condiciones |
| [@types/express-serve-static-core@5.1.5](https://www.npmjs.com/package/@types/express-serve-static-core/v/5.1.5) | TypeScript definitions for express-serve-static-core | @types/express | MIT | Sí, con condiciones |
| [@types/express@5.0.6](https://www.npmjs.com/package/@types/express/v/5.0.6) | TypeScript definitions for express | @tollguard-stacks/express, Tipos del adaptador Express | MIT | Sí, con condiciones |
| [@types/http-errors@2.0.5](https://www.npmjs.com/package/@types/http-errors/v/2.0.5) | TypeScript definitions for http-errors | @types/serve-static | MIT | Sí, con condiciones |
| [@types/node@24.19.5](https://www.npmjs.com/package/@types/node/v/24.19.5) | TypeScript definitions for node | @types/body-parser, @types/connect, @types/express-serve-static-core, @types/send, @types/serve-static, Tipos de Node para la API | MIT | Sí, con condiciones |
| [@types/qs@6.15.1](https://www.npmjs.com/package/@types/qs/v/6.15.1) | TypeScript definitions for qs | @types/express-serve-static-core | MIT | Sí, con condiciones |
| [@types/range-parser@1.2.7](https://www.npmjs.com/package/@types/range-parser/v/1.2.7) | TypeScript definitions for range-parser | @types/express-serve-static-core | MIT | Sí, con condiciones |
| [@types/send@1.2.1](https://www.npmjs.com/package/@types/send/v/1.2.1) | TypeScript definitions for send | @types/express-serve-static-core | MIT | Sí, con condiciones |
| [@types/serve-static@2.2.0](https://www.npmjs.com/package/@types/serve-static/v/2.2.0) | TypeScript definitions for serve-static | @types/express | MIT | Sí, con condiciones |
| [@x402/core@2.34.0](https://www.npmjs.com/package/@x402/core/v/2.34.0) | x402 Payment Protocol | Pruebas de los esquemas y headers x402 v2 | Apache-2.0 | Sí, con condiciones |
| [accepts@2.0.0](https://www.npmjs.com/package/accepts/v/2.0.0) | Higher-level content negotiation | express | MIT | Sí, con condiciones |
| [base-x@4.0.1](https://www.npmjs.com/package/base-x/v/4.0.1) | Fast base encoding / decoding of any given alphabet | c32check | MIT | Sí, con condiciones |
| [body-parser@2.4.0](https://www.npmjs.com/package/body-parser/v/2.4.0) | Node.js body parsing middleware | express | MIT | Sí, con condiciones |
| [bytes@3.1.2](https://www.npmjs.com/package/bytes/v/3.1.2) | Utility to parse a string bytes to bytes and vice-versa | body-parser, raw-body | MIT | Sí, con condiciones |
| [c32check@2.0.0](https://www.npmjs.com/package/c32check/v/2.0.0) | Crockford base-32 checksum encoding | @stacks/transactions | MIT | Sí, con condiciones |
| [call-bind-apply-helpers@1.0.2](https://www.npmjs.com/package/call-bind-apply-helpers/v/1.0.2) | Helper functions around Function call/apply/bind, for use in `call-bind` | call-bound, dunder-proto, get-intrinsic | MIT | Sí, con condiciones |
| [call-bound@1.0.4](https://www.npmjs.com/package/call-bound/v/1.0.4) | Robust call-bound JavaScript intrinsics, using `call-bind` and `get-intrinsic`. | side-channel-map, side-channel-weakmap | MIT | Sí, con condiciones |
| [content-disposition@2.0.1](https://www.npmjs.com/package/content-disposition/v/2.0.1) | Create and parse Content-Disposition header | express | MIT | Sí, con condiciones |
| [content-type@2.1.0](https://www.npmjs.com/package/content-type/v/2.1.0) | Create and parse HTTP Content-Type header | body-parser, express, negotiator, type-is | MIT | Sí, con condiciones |
| [cookie-signature@1.2.2](https://www.npmjs.com/package/cookie-signature/v/1.2.2) | Sign and unsign cookies | express | MIT | Sí, con condiciones |
| [cookie@0.7.2](https://www.npmjs.com/package/cookie/v/0.7.2) | HTTP server cookie parsing and serialization | express | MIT | Sí, con condiciones |
| [debug@4.4.3](https://www.npmjs.com/package/debug/v/4.4.3) | Lightweight debugging utility for Node.js and the browser | body-parser, express, finalhandler, router, send | MIT | Sí, con condiciones |
| [depd@2.0.0](https://www.npmjs.com/package/depd/v/2.0.0) | Deprecate all the things | express, http-errors, router | MIT | Sí, con condiciones |
| [dunder-proto@1.0.1](https://www.npmjs.com/package/dunder-proto/v/1.0.1) | If available, the `Object.prototype.__proto__` accessor and mutator, call-bound | get-proto | MIT | Sí, con condiciones |
| [ee-first@1.1.1](https://www.npmjs.com/package/ee-first/v/1.1.1) | return the first event in a set of ee/event pairs | on-finished | MIT | Sí, con condiciones |
| [encodeurl@2.0.3](https://www.npmjs.com/package/encodeurl/v/2.0.3) | Encode a URL to a percent-encoded form, excluding already-encoded sequences | express, finalhandler, send, serve-static | MIT | Sí, con condiciones |
| [es-define-property@1.0.1](https://www.npmjs.com/package/es-define-property/v/1.0.1) | `Object.defineProperty`, but not IE 8's broken one. | get-intrinsic, qs | MIT | Sí, con condiciones |
| [es-errors@1.3.0](https://www.npmjs.com/package/es-errors/v/1.3.0) | A simple cache for a few of the JS Error constructors. | call-bind-apply-helpers, dunder-proto, es-object-atoms, get-intrinsic, side-channel, side-channel-list, side-channel-map, side-channel-weakmap | MIT | Sí, con condiciones |
| [es-object-atoms@1.1.2](https://www.npmjs.com/package/es-object-atoms/v/1.1.2) | ES Object-related atoms: Object, ToObject, RequireObjectCoercible | get-intrinsic, get-proto | MIT | Sí, con condiciones |
| [escape-html@1.0.3](https://www.npmjs.com/package/escape-html/v/1.0.3) | Escape string for use in HTML | express, finalhandler, send, serve-static | MIT | Sí, con condiciones |
| [etag@1.8.1](https://www.npmjs.com/package/etag/v/1.8.1) | Create simple HTTP ETags | express, send | MIT | Sí, con condiciones |
| [express@5.3.0](https://www.npmjs.com/package/express/v/5.3.0) | Fast, unopinionated, minimalist web framework | @tollguard-stacks/express, Pruebas y adaptador Express | MIT | Sí, con condiciones |
| [finalhandler@2.1.1](https://www.npmjs.com/package/finalhandler/v/2.1.1) | Node.js final http responder | express | MIT | Sí, con condiciones |
| [forwarded@0.2.0](https://www.npmjs.com/package/forwarded/v/0.2.0) | Parse HTTP X-Forwarded-For header | proxy-addr | MIT | Sí, con condiciones |
| [fresh@2.0.0](https://www.npmjs.com/package/fresh/v/2.0.0) | HTTP response freshness testing | express, send | MIT | Sí, con condiciones |
| [function-bind@1.1.2](https://www.npmjs.com/package/function-bind/v/1.1.2) | Implementation of Function.prototype.bind | call-bind-apply-helpers, get-intrinsic, hasown | MIT | Sí, con condiciones |
| [get-intrinsic@1.3.0](https://www.npmjs.com/package/get-intrinsic/v/1.3.0) | Get and robustly cache all JS language-level intrinsics at first require time | call-bound, side-channel-map, side-channel-weakmap | MIT | Sí, con condiciones |
| [get-proto@1.0.1](https://www.npmjs.com/package/get-proto/v/1.0.1) | Robustly get the [[Prototype]] of an object | get-intrinsic | MIT | Sí, con condiciones |
| [gopd@1.2.0](https://www.npmjs.com/package/gopd/v/1.2.0) | `Object.getOwnPropertyDescriptor`, but accounts for IE's broken implementation. | dunder-proto, get-intrinsic | MIT | Sí, con condiciones |
| [has-symbols@1.1.0](https://www.npmjs.com/package/has-symbols/v/1.1.0) | Determine if the JS environment has Symbol support. Supports spec, or shams. | get-intrinsic | MIT | Sí, con condiciones |
| [hasown@2.0.4](https://www.npmjs.com/package/hasown/v/2.0.4) | A robust, ES3 compatible, "has own property" predicate. | get-intrinsic | MIT | Sí, con condiciones |
| [hono@4.13.27](https://www.npmjs.com/package/hono/v/4.13.27) | Web framework built on Web Standards | @hono/node-server, @tollguard-stacks/hono, Pruebas y adaptador Hono | MIT | Sí, con condiciones |
| [http-errors@2.0.1](https://www.npmjs.com/package/http-errors/v/2.0.1) | Create HTTP error objects | body-parser, express, raw-body, send | MIT | Sí, con condiciones |
| [http-message-signatures@1.1.2](https://www.npmjs.com/package/http-message-signatures/v/1.1.2) | HTTP message signature implementation | @tollguard-stacks/protocol | ISC | Sí, con condiciones |
| [iconv-lite@0.7.3](https://www.npmjs.com/package/iconv-lite/v/0.7.3) | Convert character encodings in pure javascript. | body-parser, raw-body | MIT | Sí, con condiciones |
| [inherits@2.0.4](https://www.npmjs.com/package/inherits/v/2.0.4) | Browser-friendly inheritance fully compatible with standard node.js inherits() | http-errors | ISC | Sí, con condiciones |
| [ipaddr.js@1.9.1](https://www.npmjs.com/package/ipaddr.js/v/1.9.1) | A library for manipulating IPv4 and IPv6 addresses in JavaScript. | proxy-addr | MIT | Sí, con condiciones |
| [is-promise@4.0.0](https://www.npmjs.com/package/is-promise/v/4.0.0) | Test whether an object looks like a promises-a+ promise | router | MIT | Sí, con condiciones |
| [math-intrinsics@1.1.0](https://www.npmjs.com/package/math-intrinsics/v/1.1.0) | ES Math-related intrinsics and helpers, robustly cached. | get-intrinsic | MIT | Sí, con condiciones |
| [media-typer@1.1.1](https://www.npmjs.com/package/media-typer/v/1.1.1) | Simple RFC 6838 media type parser and formatter | type-is | MIT | Sí, con condiciones |
| [merge-descriptors@2.0.0](https://www.npmjs.com/package/merge-descriptors/v/2.0.0) | Merge objects using their property descriptors | express | MIT | Sí, con condiciones |
| [mime-db@1.54.0](https://www.npmjs.com/package/mime-db/v/1.54.0) | Media Type Database | mime-types | MIT | Sí, con condiciones |
| [mime-types@3.0.2](https://www.npmjs.com/package/mime-types/v/3.0.2) | The ultimate javascript content-type utility. | accepts, express, send, type-is | MIT | Sí, con condiciones |
| [ms@2.1.3](https://www.npmjs.com/package/ms/v/2.1.3) | Tiny millisecond conversion utility | debug, send | MIT | Sí, con condiciones |
| [negotiator@1.1.0](https://www.npmjs.com/package/negotiator/v/1.1.0) | HTTP content negotiation | accepts | MIT | Sí, con condiciones |
| [object-inspect@1.14.0](https://www.npmjs.com/package/object-inspect/v/1.14.0) | string representations of objects in node and the browser | side-channel, side-channel-list, side-channel-map, side-channel-weakmap | MIT | Sí, con condiciones |
| [on-finished@2.4.2](https://www.npmjs.com/package/on-finished/v/2.4.2) | Execute a callback when a request closes, finishes, or errors | body-parser, express, finalhandler, send | MIT | Sí, con condiciones |
| [once@1.4.0](https://www.npmjs.com/package/once/v/1.4.0) | Run a function exactly one time | express | ISC | Sí, con condiciones |
| [parseurl@1.3.3](https://www.npmjs.com/package/parseurl/v/1.3.3) | parse a url with memoization | express, finalhandler, router, serve-static | MIT | Sí, con condiciones |
| [path-to-regexp@8.4.2](https://www.npmjs.com/package/path-to-regexp/v/8.4.2) | Express style path to RegExp utility | router | MIT | Sí, con condiciones |
| [postgres@3.4.11](https://www.npmjs.com/package/postgres/v/3.4.11) | Fastest full featured PostgreSQL client for Node.js | @tollguard/storage | Unlicense | Sí |
| [proxy-addr@2.0.8](https://www.npmjs.com/package/proxy-addr/v/2.0.8) | Determine address of proxied request | express | MIT | Sí, con condiciones |
| [qs@6.17.2](https://www.npmjs.com/package/qs/v/6.17.2) | A querystring parser that supports nesting and arrays, with a depth limit | body-parser, express | BSD-3-Clause | Sí, con condiciones |
| [range-parser@1.3.0](https://www.npmjs.com/package/range-parser/v/1.3.0) | Range header field string parser | express, send | MIT | Sí, con condiciones |
| [raw-body@3.0.2](https://www.npmjs.com/package/raw-body/v/3.0.2) | Get and validate the raw body of a readable stream. | body-parser | MIT | Sí, con condiciones |
| [router@2.3.0](https://www.npmjs.com/package/router/v/2.3.0) | Simple middleware-style router | express | MIT | Sí, con condiciones |
| [safer-buffer@2.1.2](https://www.npmjs.com/package/safer-buffer/v/2.1.2) | Modern Buffer API polyfill without footguns | iconv-lite | MIT | Sí, con condiciones |
| [send@1.2.1](https://www.npmjs.com/package/send/v/1.2.1) | Better streaming static file server with Range and conditional-GET support | express, serve-static | MIT | Sí, con condiciones |
| [serve-static@2.2.1](https://www.npmjs.com/package/serve-static/v/2.2.1) | Serve static files | express | MIT | Sí, con condiciones |
| [setprototypeof@1.2.0](https://www.npmjs.com/package/setprototypeof/v/1.2.0) | A small polyfill for Object.setprototypeof | http-errors | ISC | Sí, con condiciones |
| [side-channel-list@1.0.1](https://www.npmjs.com/package/side-channel-list/v/1.0.1) | Store information about any JS value in a side channel, using a linked list | side-channel | MIT | Sí, con condiciones |
| [side-channel-map@1.0.1](https://www.npmjs.com/package/side-channel-map/v/1.0.1) | Store information about any JS value in a side channel, using a Map | side-channel, side-channel-weakmap | MIT | Sí, con condiciones |
| [side-channel-weakmap@1.0.2](https://www.npmjs.com/package/side-channel-weakmap/v/1.0.2) | Store information about any JS value in a side channel. Uses WeakMap if available. | side-channel | MIT | Sí, con condiciones |
| [side-channel@1.1.1](https://www.npmjs.com/package/side-channel/v/1.1.1) | Store information about any JS value in a side channel. Uses WeakMap if available. | qs | MIT | Sí, con condiciones |
| [statuses@2.0.2](https://www.npmjs.com/package/statuses/v/2.0.2) | HTTP status utility | express, finalhandler, http-errors, send | MIT | Sí, con condiciones |
| [structured-headers@2.1.1](https://www.npmjs.com/package/structured-headers/v/2.1.1) | Implementation of Structured Field Values for HTTP (RFC9651, RFC8941) | http-message-signatures | MIT | Sí, con condiciones |
| [toidentifier@1.0.1](https://www.npmjs.com/package/toidentifier/v/1.0.1) | Convert a string of words to a JavaScript identifier | http-errors | MIT | Sí, con condiciones |
| [type-is@2.1.0](https://www.npmjs.com/package/type-is/v/2.1.0) | Infer the content-type of a request. | body-parser, express | MIT | Sí, con condiciones |
| [typescript@5.9.3](https://www.npmjs.com/package/typescript/v/5.9.3) | TypeScript is a language for application scale JavaScript development | Compilación de API y paquetes | Apache-2.0 | Sí, con condiciones |
| [undici-types@7.24.6](https://www.npmjs.com/package/undici-types/v/7.24.6) | A stand-alone types package for Undici | @types/node | MIT | Sí, con condiciones |
| [unpipe@1.0.0](https://www.npmjs.com/package/unpipe/v/1.0.0) | Unpipe a stream from all destinations | raw-body | MIT | Sí, con condiciones |
| [vary@1.1.2](https://www.npmjs.com/package/vary/v/1.1.2) | Manipulate the HTTP Vary header | express | MIT | Sí, con condiciones |
| [wrappy@1.0.2](https://www.npmjs.com/package/wrappy/v/1.0.2) | Callback wrapping utility | once | ISC | Sí, con condiciones |
| [zod@4.6.7](https://www.npmjs.com/package/zod/v/4.6.7) | TypeScript-first schema declaration and validation library with static type inference | @x402/core | MIT | Sí, con condiciones |
