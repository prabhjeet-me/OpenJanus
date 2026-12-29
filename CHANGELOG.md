# Changelog

## [2.4.0](https://github.com/prabhjeet-me/OpenJanus/compare/v2.3.0...v2.4.0) (2026-12-29)


### Features

* **frontend:** stock Spartan UI, tabbed settings and a new dashboard ([3ab6887](https://github.com/prabhjeet-me/OpenJanus/commit/3ab68875272719917549f61584e1503f9a0029bd))


### Bug Fixes

* **auth:** accept only session cookies as sessions ([e3cb944](https://github.com/prabhjeet-me/OpenJanus/commit/e3cb9449c68643e784ec5033860bf6d6e0fb66aa))
* **backend:** sign-in limits, 2-step codes, peers and audit log ([614b892](https://github.com/prabhjeet-me/OpenJanus/commit/614b892143892c10e6b1dcf7511e6e7370c9b5d2))
* **lab:** run dev mode and end-to-end tests from the devcontainer ([5519253](https://github.com/prabhjeet-me/OpenJanus/commit/5519253d4e743aba392ea3333c730a4a3eeb4e86))


### Performance Improvements

* **backend:** share a status read in progress ([ce7c466](https://github.com/prabhjeet-me/OpenJanus/commit/ce7c46648ab69ef98e765c130ffb0972294d1e93))
* **engine:** compute certificate status in one pass ([a2cb5f6](https://github.com/prabhjeet-me/OpenJanus/commit/a2cb5f6e713bc011410226c86ca95727243a89be))

## [2.3.0](https://github.com/prabhjeet-me/OpenJanus/compare/v2.2.0...v2.3.0) (2026-12-23)


### Features

* **frontend:** floating card layout from @hyperultima/ui 0.11 ([c944a1c](https://github.com/prabhjeet-me/OpenJanus/commit/c944a1ce50c4d7e5b46fd76a4790f72c86630218))


### Bug Fixes

* **frontend:** clear the command palette search when it opens ([7cba72a](https://github.com/prabhjeet-me/OpenJanus/commit/7cba72a85ff5d05eef44109a83edb92cb08b31f7))

## [2.2.0](https://github.com/prabhjeet-me/OpenJanus/compare/v2.1.0...v2.2.0) (2026-12-14)


### Features

* **frontend:** breadcrumbs, command palette, theme row with custom colour, data tables, button groups ([d75d116](https://github.com/prabhjeet-me/OpenJanus/commit/d75d116f915822d02ea0fd217299d6a3e40773d7))
* **sites:** let a route skip the site's VPN-only or allowlist access ([c312252](https://github.com/prabhjeet-me/OpenJanus/commit/c312252ea02a4a41163b0658773f74f123fbdad6))
* **sites:** let a route skip the site's VPN-only or allowlist access ([dc76006](https://github.com/prabhjeet-me/OpenJanus/commit/dc7600668c037aab9e8178378fbba87de0f63923))

## [2.1.0](https://github.com/prabhjeet-me/OpenJanus/compare/v2.0.2...v2.1.0) (2026-12-07)


### Features

* **frontend:** account menu and theme toggle in the top bar ([a4d80ff](https://github.com/prabhjeet-me/OpenJanus/commit/a4d80ff4a42be950115e4f0b3f728eba5bc3932d))
* **frontend:** account menu and theme toggle in the top bar ([0882aaf](https://github.com/prabhjeet-me/OpenJanus/commit/0882aaf6994d7a8581f316c7505277e3d2ea2a12))

## [2.0.2](https://github.com/prabhjeet-me/OpenJanus/compare/v2.0.1...v2.0.2) (2026-12-06)


### Bug Fixes

* **frontend:** smaller key copy button, grouped select options ([e437987](https://github.com/prabhjeet-me/OpenJanus/commit/e4379877c20a9cc2e8442818726b05d6fcabb362))
* **frontend:** smaller key copy button, grouped select options ([c96451b](https://github.com/prabhjeet-me/OpenJanus/commit/c96451b715f0a8140e5eecd11704b7eaffc2de6f))

## [2.0.1](https://github.com/prabhjeet-me/OpenJanus/compare/v2.0.0...v2.0.1) (2026-12-06)


### Bug Fixes

* Server public key alignment + added copy button ([1657386](https://github.com/prabhjeet-me/OpenJanus/commit/1657386171554bcedbdbfb70c5a098d1c273e502))
* WG public key UI ([e0120e9](https://github.com/prabhjeet-me/OpenJanus/commit/e0120e92b2eea74a2fbd899fcbf61599c483c852))

## [2.0.0](https://github.com/prabhjeet-me/OpenJanus/compare/v1.1.0...v2.0.0) (2026-12-05)


### ⚠ BREAKING CHANGES

* error pages no longer replace app responses, strict security headers are opt-in presets, peers missing from WG_PEERS are revoked, default_server is reserved, code moved to /usr/local/openjanus and /etc/openjanus is no longer a volume, assets moved to /_openjanus/. See "Upgrading from 1.x" in the README.

### Features

* OpenJanus 2.0 with engine, admin UI and per-domain certificates ([19ae7a2](https://github.com/prabhjeet-me/OpenJanus/commit/19ae7a2672e6a72e5d03d29c3c3f57e222b25e6f))


### Bug Fixes

* track logs module and component ignored by .gitignore ([0609034](https://github.com/prabhjeet-me/OpenJanus/commit/0609034a8c40bee7df2327dd88cffae2630ddfd7))

## [1.1.0](https://github.com/prabhjeet-me/OpenJanus/compare/v1.0.1...v1.1.0) (2026-03-21)


### Features

* openresty 1.27.1.2 -&gt; 1.29.2.1 ([e35e048](https://github.com/prabhjeet-me/OpenJanus/commit/e35e048a1829260b877d059e18e64ca992d9d304))

## [1.0.1](https://github.com/prabhjeet-me/OpenJanus/compare/v1.0.0...v1.0.1) (2026-02-10)


### Bug Fixes

* **docker:** streamlined dependent packages version ([7e56f3d](https://github.com/prabhjeet-me/OpenJanus/commit/7e56f3ddc7f6175665e2cf015422ca1d7d8a9327))
* **release:** added dependency install step ([6621258](https://github.com/prabhjeet-me/OpenJanus/commit/662125844f7f4fecec33c4ca9cef15f9d6218241))
* **release:** added dependency install step ([4c43ed5](https://github.com/prabhjeet-me/OpenJanus/commit/4c43ed5e257a76a25fd70bf29976902a925ba8a7))
* use node to extract version from package.json ([f67d49b](https://github.com/prabhjeet-me/OpenJanus/commit/f67d49bf16c740704bb0f6a9f8fa22031637ac15))

## 1.0.0 (2026-02-10)


### Bug Fixes

* **docker:** streamlined dependent packages version ([7e56f3d](https://github.com/prabhjeet-me/OpenJanus/commit/7e56f3ddc7f6175665e2cf015422ca1d7d8a9327))
* **release:** added dependency install step ([6621258](https://github.com/prabhjeet-me/OpenJanus/commit/662125844f7f4fecec33c4ca9cef15f9d6218241))
* **release:** added dependency install step ([4c43ed5](https://github.com/prabhjeet-me/OpenJanus/commit/4c43ed5e257a76a25fd70bf29976902a925ba8a7))
* use node to extract version from package.json ([f67d49b](https://github.com/prabhjeet-me/OpenJanus/commit/f67d49bf16c740704bb0f6a9f8fa22031637ac15))
