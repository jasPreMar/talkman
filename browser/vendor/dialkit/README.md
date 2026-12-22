# DialKit, vendored

DialKit 3.0.1 (npm `dialkit`, by Josh Puckett, MIT: see `LICENSE`), for the dials on a website. The extension cannot load code from elsewhere, and its build runs offline, so the two files it needs are here:

- `dialkit.js`: `dist/vanilla/browser.global.js`, the script-tag build. It defines `DialKit` (`createDialRoot`, `DialStore` and the rest). The last line, `//# sourceMappingURL=browser.global.js.map`, is taken off, as the map is not here. Upstream sha256 before that: `5a3ebfb15e0134c0af0c5bb6732d4c65e6b78bdd0564800c046decdfe58e2a44`.
- `dialkit.css`: `dist/vanilla/styles.css`, unchanged. sha256 `9f800550bbf277f0c32dba15aedd2ad05d68f9e648e42acb6603ce1c39564872`. Every selector in it is scoped to DialKit's own classes, so it does not change a site's own look (`browser/test/site.test.mjs` checks).

To move to another version: `npm install dialkit@<version>` in `spikes/dialkit-history`, copy the two files here as above, and run `cd browser && node --test`, `cd spikes/dials && node --test` and `cd spikes/dialkit-history && node --test`. `browser/build.mjs` copies them into the built extension as they are.
