# Security policy

Graphical Forecast Creator (GFC) is a small project run by one maintainer. Security reports matter a lot to me, and I want you to be able to send one privately and safely.

## 📬 How to report a vulnerability

Use either route. Please do **not** open a public issue or post it in Discord.

| Route | Best for |
|---|---|
| Email [security@gfcweather.com](mailto:security@gfcweather.com) | Anyone, no account needed. This is the main route. |
| [Private GitHub report](https://github.com/WxboySuper/Graphical-Forecast-Creator/security/advisories/new) | Reporters who prefer GitHub. It stays private and lets us work on a fix together. |

A good report includes:

- What is affected (page, API route, feature) and the impact in one or two sentences.
- Steps to reproduce, or a short proof of concept.
- The browser, device, and app version if it matters.

Please do not include real user data, tokens, or passwords in a report. If you accidentally saw someone's data, tell me what kind and stop there.

## ⏱️ What to expect

I try to reply to every report within **7 days**, often sooner. I am a solo maintainer and a student, so a reply can take a few days when I am busy. I will:

1. Confirm I received it.
2. Tell you whether I can reproduce it.
3. Fix it, with critical issues first, and tell you when the fix is live.
4. Credit you in the advisory if you want that.

I will not pursue or threaten legal action against anyone who follows this policy.

## 🎯 Scope

**In scope:**

- gfcweather.com and its subdomains operated for GFC (the marketing site, the app, the API, the beta site, the feedback and telemetry services).
- The code in this repository.

**Out of scope:**

- Third-party services GFC uses (Cloudflare, Clerk, Stripe, Firebase, GitHub, weather data providers). Report those to the vendor.
- Denial-of-service or load testing, spam, and social engineering of me or other users.
- Reports that only show a missing best-practice header with no exploitable impact.

## 🤝 Safe harbor

If you act in good faith, I consider your research authorized. Please:

- Test only against your own account and data.
- Do not read, change, or delete other people's data.
- Do not degrade the service for other users.
- Give me a reasonable chance to fix the problem before you share it publicly.

## 🎁 Rewards

GFC is a free project and has no bug bounty. I can offer credit and my thanks.

## 🔒 Supported versions

Security fixes go to the current production release and to the beta site. See the [changelog](CHANGELOG.md) for versions.
