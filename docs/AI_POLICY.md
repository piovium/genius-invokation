# Generative AI policy

If you use generative AI for any part of a contribution, you must read and agree to this policy. This includes code, tests, documentation, and the pull request (PR) description.

## Disclose AI use in the PR body

State in the PR body that you used generative AI and briefly describe what it helped you do. Confirm your agreement to this policy in the [PR template](../.github/PULL_REQUEST_TEMPLATE.md).

**Example disclosure**

> I used generative AI to draft the regression test. I checked the expected game state against the card rules and ran the test before and after the fix.

Do not list AI tools or models in `Co-Authored-By` commit trailers.

## Take responsibility for the entire contribution

We **strongly recommend** that you write the “What changed and why” section of your PR description yourself, without using generative AI to draft it. Explain the problem and why you chose your solution so reviewers can follow your reasoning.

You are fully responsible for every change you submit, including generated material. Review the entire diff, verify that the changes work, and make sure you have the right to contribute them. Be prepared to explain your choices and address review feedback. The [DCO sign-off requirement](../CONTRIBUTING.md#sign-off-on-every-commit) applies to every commit.

## Review standards

Reviewers may reject a low-quality PR outright when the effort needed to review it far outweighs its value to the project. Examples of this kind of “AI slop” include a small fix buried in unrelated rewrites or a large set of generated tests that assert the wrong behavior.

Further reading: [No AI Slop: A Manifesto](https://www.slopmanifesto.com/)
