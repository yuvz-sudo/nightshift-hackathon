# Night report 2026-12-22T19-45-27.825Z

## The bad news first

- SonarQube has confirmed none of the 77 accepted fixes. It can only do so after a new analysis.
- 53 issues of 130 tried could not be fixed.
- 12 accepted fixes changed code that no test runs.
- 4 failures in the checks existed before the crew changed anything (listed at the end).

## Summary

Several automated fixes were applied that changed code without test coverage, and some issues could not be resolved even after multiple attempts. SonarQube has not confirmed any of the accepted fixes, as new analysis is required. Some of the changes may have altered behavior in areas where tests do not run, and several rejected fixes were skipped due to lack of test coverage or complexity requiring human review.

*Written by a model, so it can be wrong. Trust the lists and tables, which are written by code.*

## What to check first

1. Read the diffs of the 65 fixes accepted on tests and a model's review. A test that runs a line does not prove the line is right.
2. Of these, start with the ones that needed a second try: `src/lib/isTaxID.js:126`.
3. Look over the 12 mechanical fixes. Code checked the shape of each change, but no test runs it.
4. Open the pages that changed in a browser: the parts listed under "Parts without tests" have none.
5. In the clone of yuvz-sudo\_Paytm-Hackathon, see all 12 fixes with `git log -p 5068423246..nightshift/2026-12-22T19-45-27.825Z`.
6. In the clone of yuvz-sudo\_validator.js, see all 65 fixes with `git log -p 9ff3424795..nightshift/2026-12-22T19-45-27.825Z`.
7. Let SonarQube analyse the branch before merging. Nothing was pushed or merged by the crew.

## The night in numbers

|  |  |
| --- | --- |
| Accepted | 77 (65 run by tests, 12 mechanical and not covered by tests) |
| Rejected | 53 |
| Skipped without trying | 120 |
| Average time per issue tried | 57 s |
| Time working | 2 h 7 min |
| Time watching with an empty queue | 4 h 22 min (18 scans of SonarQube) |
| Time waiting for limits or connections | 0 s |
| Time not running, at most | 0 s |
| Restarts | 0 |
| From | 2026-12-22T19:45:27.834Z |
| Until | 2026-12-23T02:15:27.847Z |

## Accepted fixes

### yuvz-sudo\_Paytm-Hackathon

- **typescript:S9011** in `dukaan-saathi/frontend/src/components/CustomerBook.tsx:45`: Add an explicit "type" attribute to this button.
  - Commit: `1fba2188183d852ddb7d1b73727f305406003a68`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change explicitly adds the 'type="submit"' attribute to comply with SonarQube rule S9011, which requires explicit type attributes on buttons. This is a safe change because the button is already w…
  - 1 attempt, 33 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/components/CustomerBook.tsx:96`: Add an explicit "type" attribute to this button.
  - Commit: `521654e2ae1d088128ac68a82228abc77e067220`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required explicit 'type="submit"' attribute to comply with SonarQube rule S9011, which requires buttons to have an explicit type attribute. This is a purely additive change that d…
  - 1 attempt, 32 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/components/ItemEditor.tsx:62`: Add an explicit "type" attribute to this button.
  - Commit: `87abb99f06192baeb1c91d0f1e5a8366a1bb23ad`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds an explicit type='submit' attribute to satisfy SonarQube rule S9011 which requires explicit button types for accessibility and clarity. Since the button is inside a form element, it w…
  - 1 attempt, 34 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Chat.tsx:182`: Add an explicit "type" attribute to this button.
  - Commit: `e025709fc51e4af3a00cbfa485f03a6a0f6b08ff`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required explicit 'type="submit"' attribute to satisfy SonarQube rule S9011. Since the button is inside a form and should submit it, adding this explicit type makes the code compl…
  - 1 attempt, 38 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Home.tsx:72`: Add an explicit "type" attribute to this button.
  - Commit: `cca190db6cdf908091afe13cf98e37858164f62e`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required explicit 'type="submit"' attribute to satisfy SonarQube rule S9011 without altering the functional behavior of the button, since it's already inside a form element and wo…
  - 1 attempt, 48 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Login.tsx:73`: Add an explicit "type" attribute to this button.
  - Commit: `cca775c76923a8999a1482a2ac9d3dbcb3ecfc6f`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: Adding the explicit 'type="submit"' attribute resolves the SonarQube issue by making the button's purpose clear and compliant with accessibility standards, without changing the functional behavior of…
  - 1 attempt, 32 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Login.tsx:82`: Add an explicit "type" attribute to this button.
  - Commit: `e3d0e8a9d985b8ff8b19f0eeb90be87269542f2b`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds an explicit 'type="submit"' attribute to a button that is inside a form and already has an onSubmit handler. This resolves the SonarQube issue S9011 by making the button's intent expl…
  - 1 attempt, 33 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/MyShop.tsx:73`: Add an explicit "type" attribute to this button.
  - Commit: `5cd4a7e72abc543b01e826bf6b79915473a55317`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required explicit 'type' attribute to the button as requested by SonarQube rule S9011, without changing any functional behavior. The button will still submit the form when clicked…
  - 1 attempt, 32 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/MyShop.tsx:85`: Add an explicit "type" attribute to this button.
  - Commit: `385993790f9d5a0de17d8176e42d5b2c14e3568e`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required explicit 'type' attribute to resolve the SonarQube issue without altering the functional behavior of the button within the form context.
  - 1 attempt, 33 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Stock.tsx:115`: Add an explicit "type" attribute to this button.
  - Commit: `e26b14267acae71523088fe20b0af1991b356186`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change adds the required 'type="submit"' attribute to resolve the SonarQube issue without altering the functional behavior of the button within the form context.
  - 1 attempt, 37 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Udhaar.tsx:38`: Add an explicit "type" attribute to this button.
  - Commit: `68a0d5af99485cb66c34cbf5cfecb1797028b578`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change explicitly adds the 'type="submit"' attribute to the button, resolving the SonarQube issue by making the button's behavior explicit and clear, which is exactly what the rule requires.
  - 1 attempt, 47 s
- **typescript:S9011** in `dukaan-saathi/frontend/src/pages/Udhaar.tsx:135`: Add an explicit "type" attribute to this button.
  - Commit: `4d631cc8abda622f55c1d1cf14bdf7ab87e90c1d`
  - Evidence: accepted as mechanical, not covered by tests. Checks passed: frontend build.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: Adding the explicit 'type="submit"' attribute resolves the SonarQube issue S9011 by making the button's purpose clear and explicit, which improves code maintainability and accessibility without chang…
  - 2 attempts, 1 min 7 s

### yuvz-sudo\_validator.js

- **javascript:S7773** in `src/lib/isDate.js:59`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `65e47880da7b93096a8f8da0ce394548475fcb36`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with the same parameters (string to parse and radix 10), so the…
  - 1 attempt, 35 s
- **javascript:S7773** in `src/lib/isDate.js:61`: Prefer \`Number.isNaN\` over \`isNaN\`.
  - Commit: `83f9508d4f0e8abf2a916d08ca4376fc960c4d10`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly replaces isNaN with Number.isNaN as recommended by SonarQube rule S7773, which improves code quality by using the more explicit and reliable method for checking NaN values, witho…
  - 1 attempt, 30 s
- **javascript:S7773** in `src/lib/isDivisibleBy.js:6`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `642a075e54fa2d264bf7b537520046987ef3c5fc`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue by explicitly using \`Number.parseInt\` instead of the global \`parseInt\`, which is considered better practice. The behavior remains identical for all inputs sinc…
  - 1 attempt, 29 s
- **javascript:S7773** in `src/lib/isFloat.js:12`: Prefer \`Number.parseFloat\` over \`parseFloat\`.
  - Commit: `e7250d2ff0c2ed1ddf3c2419da638c75ddeef376`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseFloat with Number.parseFloat as required by rule javascript:S7773. Both functions behave identically for valid numeric strings, converting '123.45' to 123.45, and both return…
  - 1 attempt, 29 s
- **javascript:S7773** in `src/lib/isIdentityCard.js:136`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `10e38a665e79b5d7c2b1662944bb2c071eb8c658`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt in three locations within the IR validator function. This resolves the SonarQube issue S7773 by using the preferred method. The behavior is identical…
  - 1 attempt, 48 s
- **javascript:S7773** in `src/lib/isIdentityCard.js:158`: Prefer \`Number.isNaN\` over \`isNaN\`.
  - Commit: `91e05abb207ad863cdc59f4a18465d8d0421b449`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube issue by replacing the global isNaN function with Number.isNaN, which is more precise and avoids potential type coercion issues. The behavior remains func…
  - 1 attempt, 43 s
- **javascript:S7773** in `src/lib/isIdentityCard.js:180`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `cb6add79c4bf5a608d4a0da2bb7bea7abcb8ccf7`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt, which is the recommended approach according to SonarQube rule S7773. Both functions behave identically when used with a radix parameter of 10, so th…
  - 1 attempt, 47 s
- **javascript:S7773** in `src/lib/isIdentityCard.js:276`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `3925ec24b315a257fd38494c05c1034ccad82d45`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt which is more explicit about using the global parseInt function, resolving the SonarQube S7773 rule. Both functions behave identically when called wi…
  - 1 attempt, 50 s
- **javascript:S7773** in `src/lib/isIdentityCard.js:277`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `aae9f3c5da001a0ab18118d543d26172c526b746`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, so the functional behavior remain…
  - 1 attempt, 57 s
- **javascript:S7773** in `src/lib/isIMEI.js:33`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `2b97da9d804f6ede3a7f08b275b3839aba4adb95`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue by explicitly using Number.parseInt() instead of the global parseInt() function, which is the recommended approach according to the rule. Both implementations …
  - 1 attempt, 35 s
- **javascript:S7773** in `src/lib/isLuhnNumber.js:12`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `719476f0412741f8bba0babd42f11088607f26ab`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by preferring \`Number.parseInt\` over the global \`parseInt\` function. Both functions behave identically when called with a string and radix 10, …
  - 1 attempt, 30 s
- **javascript:S7773** in `src/lib/isTaxID.js:36`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `b204741e4f261d68c869603cb3a51f4540adac56`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, parsing numeric strings in base-1…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:51`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `52ae0579ca05f7dea85e75950a94ec8728c9886b`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as requested by SonarQube rule S7773. Both functions behave identically when called with radix 10, so the functional behavior remains unchanged while…
  - 1 attempt, 1 min 1 s
- **javascript:S7773** in `src/lib/isTaxID.js:105`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `87ea5e25963f22a9728122863a3cd2ff076471cf`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt() with Number.parseInt() as recommended by SonarQube rule S7773. Both functions behave identically when called with a string and radix parameter, so this change only impr…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:126`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `84a944cfc0ad4dc36d97ee7815868b16570afa23`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, so this is a valid stylistic impr…
  - 2 attempts, 1 min 16 s
- **javascript:S7773** in `src/lib/isTaxID.js:132`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `b0ad8b0280681b1802dedb0cbdfa10f6a5ce5dd4`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a string and radix 10 arguments, so this change only impro…
  - 1 attempt, 1 min 1 s
- **javascript:S7773** in `src/lib/isTaxID.js:143`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `335292c08891c2ce0001d117031d64aadc28a7d2`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly implements the SonarQube rule S7773 by replacing parseInt with Number.parseInt, which is the recommended approach according to the rule. The behavior remains identical since both…
  - 1 attempt, 1 min 0 s
- **javascript:S7773** in `src/lib/isTaxID.js:174`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `f808f62049047e7f85b25edc79a0a19fbbe44683`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`parseInt\` with \`Number.parseInt\` as recommended by SonarQube rule S7773. Both functions behave identically when called with the same parameters (string and radix 10), so this cha…
  - 1 attempt, 52 s
- **javascript:S7773** in `src/lib/isTaxID.js:193`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `3be9480fd9054a1322e70593666c4c1d2407a3ee`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by explicitly using \`Number.parseInt\` instead of the global \`parseInt\`. The behavior is identical for all inputs since both functions perform t…
  - 1 attempt, 57 s
- **javascript:S7773** in `src/lib/isTaxID.js:217`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `45d65f2f6f1382977f65435d1c995e44e7b5f2de`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as requested by SonarQube rule S7773. Both functions perform identical operations when called with radix 10, so the behavior is unchanged for all val…
  - 1 attempt, 53 s
- **javascript:S7773** in `src/lib/isTaxID.js:251`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `c36eeacc604f4611baf3ddda97542eb4b3c533dd`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`parseInt\` with \`Number.parseInt\` as required by SonarQube rule S7773. Both functions behave identically when called with radix 10, so the functional behavior remains unchanged wh…
  - 1 attempt, 57 s
- **javascript:S7773** in `src/lib/isTaxID.js:274`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `24bec5a5cee5d42712e84d53a562ddd6b608d542`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by replacing \`parseInt\` with \`Number.parseInt\` as requested, without altering the functional behavior of the code.
  - 1 attempt, 52 s
- **javascript:S7773** in `src/lib/isTaxID.js:305`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `88ec642c13e07a6c4c1ad368aa0f8bbc695912ed`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`parseInt\` with \`Number.parseInt\` as recommended by SonarQube rule S7773. Both functions behave identically when called with radix 10, so this is a safe refactoring that improves …
  - 1 attempt, 59 s
- **javascript:S7773** in `src/lib/isTaxID.js:326`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `bd1c99e8497159372e0b14feb0338bd52f26fc4c`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt() with Number.parseInt() as required by rule S7773. Both functions behave identically when called with a radix parameter of 10, so the functional behavior remains unchang…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:388`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `cc980042c5215d235417d12cc11cc40d57e9b0e1`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by explicitly using \`Number.parseInt\` instead of the global \`parseInt\` function. Both functions behave identically for valid inputs when using base-10 ra…
  - 1 attempt, 55 s
- **javascript:S7773** in `src/lib/isTaxID.js:412`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `f869a3b6aaf4bff85424b067c6d60845dff515f4`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by replacing parseInt with Number.parseInt as recommended, while maintaining identical functionality. The code behavior is unchanged for all in…
  - 1 attempt, 57 s
- **javascript:S7773** in `src/lib/isTaxID.js:412`: Prefer \`Number.isNaN\` over \`isNaN\`.
  - Commit: `c0d41d70fd292c70b63dec82b5aca1a6f5d1b0c0`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces isNaN with Number.isNaN which is the recommended approach as per SonarQube rule S7773. Both functions behave identically for the given use case, but Number.isNaN is more explicit …
  - 1 attempt, 1 min 3 s
- **javascript:S7773** in `src/lib/isTaxID.js:434`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `9f3faf7efd9e60ca02f4bb941e219e7ffb1f376a`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by explicitly using Number.parseInt instead of the global parseInt function, which is considered better practice for clarity and consistency. The functio…
  - 1 attempt, 1 min 3 s
- **javascript:S7773** in `src/lib/isTaxID.js:467`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `9fa8f3dec694340e37aabed261fe5b313f8a0f32`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`parseInt\` with \`Number.parseInt\` as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, so this change does not alter…
  - 1 attempt, 1 min 2 s
- **javascript:S7773** in `src/lib/isTaxID.js:521`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `3f208fe2edc6a4c059de49a0ba3007fa497b0928`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by replacing direct calls to parseInt with Number.parseInt, which is the preferred approach according to the rule. The behavior remains identic…
  - 1 attempt, 1 min 10 s
- **javascript:S7773** in `src/lib/isTaxID.js:542`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `c24514983711ad9fa6d19aa0137428ce2b3cb217`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses SonarQube rule S7773 by preferring Number.parseInt over parseInt, while maintaining identical behavior since both functions with radix=10 are equivalent for this use ca…
  - 1 attempt, 56 s
- **javascript:S7773** in `src/lib/isTaxID.js:560`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `5e0192416e7da242a9765c22fda7357e538951b3`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by explicitly using \`Number.parseInt\` instead of the global \`parseInt\` function, which is the recommended approach according to the rule. The behavior is…
  - 1 attempt, 1 min 2 s
- **javascript:S7773** in `src/lib/isTaxID.js:561`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `cc6a044f0684ec7a7c3599ccb9633441d6148e9b`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule javascript:S7773. Both functions behave identically when called with a radix of 10, so the functional behavior remai…
  - 1 attempt, 55 s
- **javascript:S7773** in `src/lib/isTaxID.js:597`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `3284e1a45bc9ac56e2b4ad843593c56008f52e80`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix of 10, so the functional behavior of the code rema…
  - 1 attempt, 53 s
- **javascript:S7773** in `src/lib/isTaxID.js:699`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `b1580bf3a7828bf2f11ed186f4ea12d93848ec6d`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, converting the concatenated strin…
  - 1 attempt, 1 min 7 s
- **javascript:S7773** in `src/lib/isTaxID.js:709`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `272226c1f0c49e773d0cf134ee33e7f518ff0cb0`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`parseInt\` with \`Number.parseInt\` as recommended by SonarQube rule S7773. Both functions perform the same operation when called with a string and radix 10, so the behavior is iden…
  - 1 attempt, 56 s
- **javascript:S7773** in `src/lib/isTaxID.js:710`: Prefer \`Number.isNaN\` over \`isNaN\`.
  - Commit: `8267c0d96ad0dbd59f332112032277df887d8494`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces the global \`isNaN\` with \`Number.isNaN\`, which is more explicit and safer. The behavior for all valid inputs remains identical, resolving the SonarQube issue without changing funct…
  - 1 attempt, 55 s
- **javascript:S7773** in `src/lib/isTaxID.js:751`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `9f40d800eeaddcf332210af01f01f5875a3eff88`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly implements the SonarQube rule S7773 by replacing parseInt with Number.parseInt, which is the recommended approach for parsing integers. Both functions behave identically when cal…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:800`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `1c7da5e7f103089b014082030389449559109809`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses SonarQube rule S7773 by explicitly using Number.parseInt instead of parseInt, which improves code clarity and consistency while maintaining identical behavior for all v…
  - 1 attempt, 1 min 23 s
- **javascript:S7773** in `src/lib/isTaxID.js:802`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `70146ec0e6834b45db514c90c4bae326f88d1638`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change addresses the SonarQube rule S7773 by explicitly using Number.parseInt instead of the global parseInt function, which is considered better practice. Both parseInt and Number.parseInt behav…
  - 1 attempt, 1 min 6 s
- **javascript:S7773** in `src/lib/isTaxID.js:823`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `1733dc5ced4cc658b1130fe4555961709c2c67c8`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by preferring Number.parseInt over parseInt while maintaining identical functionality. The replacement is syntactically correct and semanticall…
  - 1 attempt, 58 s
- **javascript:S7773** in `src/lib/isTaxID.js:828`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `e00689cf5c95265cac31ffabedab5e1f7f26f75b`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly implements the SonarQube rule S7773 by replacing parseInt with Number.parseInt, which is the recommended approach according to the rule. The behavior is functionally identical si…
  - 1 attempt, 52 s
- **javascript:S7773** in `src/lib/isTaxID.js:843`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `a9ade155a978b000c8559c998501946ead244245`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt() with Number.parseInt() as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter of 10, and the code structure and lo…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:863`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `2dabf15d84a7a48df7400f62fa5fc76db57930d5`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses SonarQube rule S7773 by preferring Number.parseInt over parseInt, which is a stylistic improvement that makes the code more explicit about using the global Number.parse…
  - 1 attempt, 1 min 19 s
- **javascript:S7773** in `src/lib/isTaxID.js:869`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `d35aadb8826055367a04f73e61078d2cf08d1e75`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by explicitly using Number.parseInt() instead of the global parseInt() function, which is considered better practice. The behavior remains identical sinc…
  - 1 attempt, 1 min 17 s
- **javascript:S7773** in `src/lib/isTaxID.js:904`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `5039af61a307780ba19d6e69d9c39c983ab61761`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly implements the SonarQube rule S7773 by replacing parseInt with Number.parseInt, which is the recommended approach for parsing integers. The behavior is identical since both funct…
  - 1 attempt, 54 s
- **javascript:S7773** in `src/lib/isTaxID.js:950`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `d68c91b41c796ce7c8b9e893ff8f75bc153f98a7`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773, but since both calls use the same radix parameter (10), they behave identically for all inputs. The explicit …
  - 1 attempt, 1 min 1 s
- **javascript:S7773** in `src/lib/isTaxID.js:965`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `18c3478867fb62e724f45d1ad81abc9ec29ff369`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by explicitly using Number.parseInt instead of the global parseInt function, which is the recommended approach. The behavior is identical for all valid i…
  - 1 attempt, 53 s
- **javascript:S7773** in `src/lib/isTaxID.js:990`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `7a73b7a0c7a5e03adc3ce327676ccfcec01b26b2`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule S7773 by explicitly using Number.parseInt instead of the global parseInt function, which is the recommended approach for clarity and consistency. The…
  - 1 attempt, 1 min 36 s
- **javascript:S7773** in `src/lib/isTaxID.js:1014`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `05f4def8dcf9030f9846f5456d7cd64b3a7e05a8`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly implements the SonarQube rule S7773 by replacing parseInt with Number.parseInt. Both functions behave identically when called with radix 10, so this change only improves code sty…
  - 1 attempt, 56 s
- **javascript:S7773** in `src/lib/isTaxID.js:1054`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `11f5dd6c5ac77ffe6e040680401203f6197b6992`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue S7773 by preferring \`Number.parseInt\` over \`parseInt\`, which is a stylistic improvement that doesn't alter functionality. Both approaches are equivalent when u…
  - 1 attempt, 51 s
- **javascript:S7773** in `src/lib/isTaxID.js:1107`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `a40105b263d67189e84eac70d3067a250c11ea71`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube issue S7773 by replacing parseInt with Number.parseInt, which is the recommended approach according to the rule. The behavior remains identical since both…
  - 1 attempt, 56 s
- **javascript:S7773** in `src/lib/isTaxID.js:1108`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `ec59978b1e7a8545b97b7de3fe98559ee054a27f`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube S7773 issue by explicitly using Number.parseInt instead of the global parseInt, which is the exact requirement of the rule. Both approaches work identically for vali…
  - 1 attempt, 1 min 4 s
- **javascript:S7773** in `src/lib/isTaxID.js:1127`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `01d52b8853735251b8160d43cedfb0c48f47ab63`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773, which prefers Number.parseInt over parseInt for better clarity and consistency. The behavior is identical sin…
  - 1 attempt, 53 s
- **javascript:S7773** in `src/lib/isTaxID.js:1136`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `eed33e1c3dedb598cbeb1f5089291e6221ebb24e`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with a radix parameter, so this change improves code clarity an…
  - 1 attempt, 1 min 1 s
- **javascript:S7773** in `src/lib/isTaxID.js:1137`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `da0d4e6c39281463d1a9c7fa997553374cd86b0c`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses SonarQube rule S7773 by replacing parseInt with Number.parseInt while maintaining identical behavior since both functions behave identically when called with radix=10. …
  - 1 attempt, 1 min 24 s
- **javascript:S7773** in `src/lib/isURL.js:240`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `f75e66672d08ad6a2a4c35db0032c3ac91a555ee`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773. Both functions behave identically when called with radix 10, and the code path is identical for valid port st…
  - 1 attempt, 33 s
- **javascript:S7773** in `src/lib/isVAT.js:12`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `b735c6e82365b7eee2b9be2ba8a2abad9c20b20a`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly replaces parseInt with Number.parseInt as requested by the SonarQube rule S7773, and both functions behave identically for this use case with radix parameter. The functionality r…
  - 1 attempt, 42 s
- **javascript:S7773** in `src/lib/isVAT.js:43`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `ad465d141cdb5c97b80adecf6f5c162619a1c250`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as required by rule S7773. Both functions behave identically when used with radix 10, so the functional behavior remains unchanged while improving co…
  - 1 attempt, 40 s
- **javascript:S7773** in `src/lib/toDate.js:7`: Prefer \`Number.isNaN\` over \`isNaN\`.
  - Commit: `26b8c3f21c7bd29376df5a813dfedeba9c620594`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly addresses the SonarQube rule by replacing the deprecated isNaN() with Number.isNaN(), which is more reliable and explicit about checking for NaN values. Both approaches work iden…
  - 1 attempt, 28 s
- **javascript:S7773** in `src/lib/toFloat.js:4`: Prefer \`Number.NaN\` over \`NaN\`.
  - Commit: `07401f348f3b1bb1c7113340204a18276971fd43`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces \`NaN\` with \`Number.NaN\` as per SonarQube rule S7773, which prefers the explicit \`Number.NaN\` over the implicit global \`NaN\`. This is a stylistic change that does not alter functio…
  - 1 attempt, 28 s
- **javascript:S7773** in `src/lib/toFloat.js:6`: Prefer \`Number.parseFloat\` over \`parseFloat\`.
  - Commit: `b33bb29b5f0125633f5f23657b75fc83cc3d0498`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change correctly replaces parseFloat with Number.parseFloat as suggested by the SonarQube rule S7773, without altering the functional behavior of the code.
  - 1 attempt, 30 s
- **javascript:S7773** in `src/lib/toInt.js:5`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `d549fef1721b292f038c5db9bcd7ffddec08a3c7`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change resolves the SonarQube issue by explicitly using the static \`Number.parseInt\` method instead of the global \`parseInt\` function, which is considered better practice and aligns with the rule…
  - 1 attempt, 28 s
- **javascript:S7773** in `src/lib/util/algorithms.js:14`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `966171832e4558e52a509c68f4d8c1876b411715`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt with Number.parseInt as recommended by SonarQube rule S7773, without altering functionality. Both functions behave identically when called with a radix parameter of 10.
  - 1 attempt, 39 s
- **javascript:S7773** in `src/lib/util/algorithms.js:18`: Prefer \`Number.parseInt\` over \`parseInt\`.
  - Commit: `57a25f706c0292cd260c0fb12898b2c5928d5626`
  - Evidence: the tests run every changed place. Checks passed: build, lint, tests.
  - SonarQube: not confirmed by SonarQube
  - The reviewing model's reason: The change replaces parseInt() with Number.parseInt() as recommended by SonarQube rule S7773, which promotes using the static method form for better clarity and consistency, while maintaining identic…
  - 1 attempt, 2 min 6 s

## Rejected fixes

- **typescript:S9383** in `dukaan-saathi/frontend/src/components/VoiceAssistant.tsx:110` (yuvz-sudo\_Paytm-Hackathon), 2 attempts, 1 min 14 s: not covered by tests: dukaan-saathi/frontend/src/components/VoiceAssistant.tsx line 110
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Chat.tsx:64` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 51 s: not covered by tests: dukaan-saathi/frontend/src/pages/Chat.tsx line 64
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Chat.tsx:158` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 50 s: not covered by tests: dukaan-saathi/frontend/src/pages/Chat.tsx line 158
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Chat.tsx:173` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 2 min 2 s: not covered by tests: dukaan-saathi/frontend/src/pages/Chat.tsx line 69
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Growth.tsx:82` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 50 s: not covered by tests: dukaan-saathi/frontend/src/pages/Growth.tsx line 82
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Home.tsx:118` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 43 s: not covered by tests: dukaan-saathi/frontend/src/pages/Home.tsx line 118
- **typescript:S9383** in `dukaan-saathi/frontend/src/pages/Udhaar.tsx:78` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 35 s: not covered by tests: dukaan-saathi/frontend/src/pages/Udhaar.tsx line 78
- **typescript:S9383** in `dukaan-saathi/frontend/src/voice.ts:111` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 47 s: not covered by tests: dukaan-saathi/frontend/src/voice.ts line 111
- **typescript:S9383** in `dukaan-saathi/frontend/src/voice.ts:111` (yuvz-sudo\_Paytm-Hackathon), 1 attempt, 37 s: not covered by tests: dukaan-saathi/frontend/src/voice.ts line 111
- **typescript:S9383** in `dukaan-saathi/frontend/src/voice.ts:111` (yuvz-sudo\_Paytm-Hackathon), 2 attempts, 54 s: not covered by tests: dukaan-saathi/frontend/src/voice.ts line 111
- **javascript:S1763** in `src/v6/TagPath.js:23` (yuvz-sudo\_fast-xml-parser), 1 attempt, 28 s: not covered by tests: src/v6/TagPath.js line 23
- **javascript:S3403** in `src/cli/cli.js:55` (yuvz-sudo\_fast-xml-parser), 2 attempts, 1 min 7 s: not covered by tests: src/cli/cli.js line 55
- **javascript:S3403** in `src/v6/valueParsers/currency.js:25` (yuvz-sudo\_fast-xml-parser), 1 attempt, 26 s: not covered by tests: src/v6/valueParsers/currency.js line 25
- **javascript:S8786** in `src/v6/valueParsers/currency.js:17` (yuvz-sudo\_fast-xml-parser), 1 attempt, 47 s: not covered by tests: src/v6/valueParsers/currency.js line 17
- **javascript:S2703** in `src/v6/XmlSpecialTagsReader.js:95` (yuvz-sudo\_fast-xml-parser), 1 attempt, 44 s: not covered by tests: src/v6/XmlSpecialTagsReader.js line 88
- **javascript:S7773** in `src/lib/isDate.js:90` (yuvz-sudo\_validator.js), 2 attempts, 51 s: The check "tests" fails: ․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․!․․․․ 322 passing (160ms) 1 failing 1) Validators should validate date: Error: validator.isDate("2026-12-22T20:11:06.303Z") failed but should have passed at forEach (test/testFunctions.js:41:15) at Array.forEach (\<anonymous\>) at test (test/testFunctions.js:32:19) at Context.\<anonymous\> (test/validators.test.js:14395:9) at processImmediate (node:internal/timers:504:21)
- **javascript:S7773** in `src/lib/isIdentityCard.js:81` (yuvz-sudo\_validator.js), 2 attempts, 1 min 6 s: The check "lint" fails: \> validator@13.15.35 lint \> eslint src test ~/hackathons/nightshift/runs/2026-12-22T19-45-27.825Z/work/yuvz-sudo\_validator.js/checks/src/lib/isIdentityCard.js 81:1 error Line 81 exceeds the maximum line length of 100 max-len ✖ 1 problem (1 error, 0 warnings)
- **javascript:S7773** in `src/lib/isIdentityCard.js:81` (yuvz-sudo\_validator.js), 2 attempts, 1 min 6 s: The check "lint" fails: \> validator@13.15.35 lint \> eslint src test ~/hackathons/nightshift/runs/2026-12-22T19-45-27.825Z/work/yuvz-sudo\_validator.js/checks/src/lib/isIdentityCard.js 81:1 error Line 81 exceeds the maximum line length of 100 max-len ✖ 1 problem (1 error, 0 warnings)
- **javascript:S7773** in `src/lib/isIdentityCard.js:138` (yuvz-sudo\_validator.js), 2 attempts, 5 min 23 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isIdentityCard.js:142` (yuvz-sudo\_validator.js), 1 attempt, 1 min 0 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isIdentityCard.js:278` (yuvz-sudo\_validator.js), 1 attempt, 58 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isIdentityCard.js:294` (yuvz-sudo\_validator.js), 1 attempt, 1 min 13 s: already fixed
- **javascript:S7773** in `src/lib/isIdentityCard.js:294` (yuvz-sudo\_validator.js), 2 attempts, 2 min 24 s: already fixed
- **javascript:S7773** in `src/lib/isIMEI.js:46` (yuvz-sudo\_validator.js), 1 attempt, 33 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:146` (yuvz-sudo\_validator.js), 1 attempt, 1 min 33 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:147` (yuvz-sudo\_validator.js), 1 attempt, 1 min 16 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:148` (yuvz-sudo\_validator.js), 1 attempt, 1 min 4 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:522` (yuvz-sudo\_validator.js), 1 attempt, 26 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:543` (yuvz-sudo\_validator.js), 1 attempt, 3 min 2 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:545` (yuvz-sudo\_validator.js), 1 attempt, 1 min 33 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:826` (yuvz-sudo\_validator.js), 1 attempt, 1 min 9 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:843` (yuvz-sudo\_validator.js), 1 attempt, 37 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:859` (yuvz-sudo\_validator.js), 1 attempt, 30 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:895` (yuvz-sudo\_validator.js), 1 attempt, 28 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:993` (yuvz-sudo\_validator.js), 1 attempt, 1 min 26 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:996` (yuvz-sudo\_validator.js), 1 attempt, 1 min 1 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:999` (yuvz-sudo\_validator.js), 1 attempt, 42 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1015` (yuvz-sudo\_validator.js), 1 attempt, 45 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1016` (yuvz-sudo\_validator.js), 1 attempt, 40 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1079` (yuvz-sudo\_validator.js), 1 attempt, 25 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1088` (yuvz-sudo\_validator.js), 1 attempt, 34 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1109` (yuvz-sudo\_validator.js), 1 attempt, 1 min 4 s: already fixed
- **javascript:S7773** in `src/lib/isTaxID.js:1139` (yuvz-sudo\_validator.js), 1 attempt, 1 min 2 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:1146` (yuvz-sudo\_validator.js), 1 attempt, 55 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isTaxID.js:1168` (yuvz-sudo\_validator.js), 1 attempt, 27 s: already fixed
- **javascript:S7773** in `src/lib/isVAT.js:45` (yuvz-sudo\_validator.js), 1 attempt, 1 min 4 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/isVAT.js:47` (yuvz-sudo\_validator.js), 1 attempt, 1 min 13 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/util/algorithms.js:15` (yuvz-sudo\_validator.js), 1 attempt, 1 min 19 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/util/algorithms.js:31` (yuvz-sudo\_validator.js), 1 attempt, 1 min 15 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/util/algorithms.js:34` (yuvz-sudo\_validator.js), 1 attempt, 55 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/util/algorithms.js:39` (yuvz-sudo\_validator.js), 1 attempt, 1 min 3 s: Tirion failed with exit code 1.
- **javascript:S7773** in `src/lib/util/algorithms.js:94` (yuvz-sudo\_validator.js), 1 attempt, 47 s: already fixed
- **javascript:S7773** in `src/lib/util/toString.js:8` (yuvz-sudo\_validator.js), 2 attempts, 47 s: The check "tests" fails: ․․․․․․․․․․․․․․․․․․․․․․․․․!․․․․․․․․․․․․․․․․․․․․․․․․․․․․․․ 322 passing (156ms) 1 failing 1) Validators should validate a string that is in another string or array: Error: validator.isIn("", \["1","2","3",{"foo":"bar"},null,{"toString":"test"}\]) failed but should have passed at forEach (test/testFunctions.js:41:15) at Array.forEach (\<anonymous\>) at test (test/testFunctions.js:32:19) at Context.\<anonymous\> (test/validators.test.js:6163:9) at processImmediate (node:internal/t…

## Skipped

| Issues | Target | Reason | Rules |
| --- | --- | --- | --- |
| 4 | yuvz-sudo\_Paytm-Hackathon | Rules starting with "docker:" are skipped for this target. | docker:S6505, docker:S6471, docker:S8541, docker:S8544 |
| 5 | yuvz-sudo\_Paytm-Hackathon | Security vulnerabilities need a person. | tssecurity:S8475, pythonsecurity:S6680, python:S4790 |
| 4 | yuvz-sudo\_Paytm-Hackathon | Accessibility concern, requires user experience evaluation. | typescript:S9379 |
| 1 | yuvz-sudo\_Paytm-Hackathon | Requires mathematical precision analysis and potential refactoring. | python:S1244 |
| 2 | yuvz-sudo\_Paytm-Hackathon | Promise handling logic needs careful review for correctness. | typescript:S4822, typescript:S9383 |
| 1 | yuvz-sudo\_Paytm-Hackathon | Conditional logic involving promises requires careful analysis. | typescript:S6544 |
| 1 | yuvz-sudo\_Paytm-Hackathon | Requires human judgment to determine if the duplicate code blocks are intentional or can be refactored. | python:S3923 |
| 2 | yuvz-sudo\_Paytm-Hackathon | Regular expression simplification requires careful analysis to ensure correctness and performance improvement. | python:S8786 |
| 40 | yuvz-sudo\_fast-xml-parser | The file is outside the paths the crew may change. | javascript:S5868, javascript:S3403, javascript:S8786, javascript:S7773, javascript:S1244, javascript:S6324, Web:InputWithoutLabelCheck |
| 40 | yuvz-sudo\_fast-xml-parser | Rule S2310 needs a person: a changed loop counter is often deliberate. | javascript:S2310 |
| 4 | yuvz-sudo\_fast-xml-parser | Security vulnerabilities need a person. | githubactions:S8543, githubactions:S6505, jssecurity:S8707 |
| 1 | yuvz-sudo\_fast-xml-parser | Unicode character handling requires careful review to ensure correct behavior. | javascript:S5868 |
| 1 | yuvz-sudo\_fast-xml-parser | Function call with wrong number of arguments may require refactoring of the calling code. | javascript:S930 |
| 8 | yuvz-sudo\_validator.js | Security vulnerabilities need a person. | githubactions:S6505, githubactions:S8543, text:S8564, githubactions:S7637 |
| 1 | yuvz-sudo\_validator.js | Adding initial value to reduce() may change behavior if the array is empty or has only one element. | javascript:S6959 |
| 1 | yuvz-sudo\_validator.js | Changing === to == in a comparison involving NaN requires careful consideration of type coercion effects. | javascript:S3403 |
| 4 | yuvz-sudo\_validator.js | Moving Unicode combined characters outside character classes may affect regex matching behavior. | javascript:S5868 |

## Parts without tests

- `dukaan-saathi/frontend/src/` in yuvz-sudo\_Paytm-Hackathon: no check there shows which lines it runs. Only mechanical changes can be accepted.

## Failing before the crew started

- yuvz-sudo\_Paytm-Hackathon: tests.test\_advisor::test\_news\_is\_relevant\_real\_and\_clean
- yuvz-sudo\_Paytm-Hackathon: tests.test\_advisor::test\_news\_offline\_keeps\_last\_good\_copy
- yuvz-sudo\_Paytm-Hackathon: tests.test\_advisor::test\_festival\_stock\_up\_with\_price\_news
- yuvz-sudo\_Paytm-Hackathon: tests.test\_advisor::test\_chat\_season\_and\_news
