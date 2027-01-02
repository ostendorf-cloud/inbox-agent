# Changelog

## [v0.8.1](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.8.0...v0.8.1) (2027-01-02)

### Bug Fixes

- **app:** keep focus and fit 200 % text on Mailboxes and Clean up ([#59](https://github.com/ostendorf-cloud/inbox-agent/pull/59))
- **app:** repair the faults of a second walk through the app ([#57](https://github.com/ostendorf-cloud/inbox-agent/pull/57))

## [v0.8.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.7.0...v0.8.0) (2027-01-02)

### Features

- show remembered folders as rules and choose when they apply ([#53](https://github.com/ostendorf-cloud/inbox-agent/pull/53))

### Bug Fixes

- **deps:** update ostendorf-cloud/ui to 0.21.1 ([#54](https://github.com/ostendorf-cloud/inbox-agent/pull/54))

## [v0.7.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.6.0...v0.7.0) (2027-01-01)

### Features

- **app:** add the account page and center every page ([#52](https://github.com/ostendorf-cloud/inbox-agent/pull/52))
- **app:** streamline sign-in and fit pages to the workspace ([#49](https://github.com/ostendorf-cloud/inbox-agent/pull/49))
- sort the archive into a folder per service ([#48](https://github.com/ostendorf-cloud/inbox-agent/pull/48))

### Bug Fixes

- **landing:** show the note on consumer dispute resolution ([#51](https://github.com/ostendorf-cloud/inbox-agent/pull/51))
- **app:** improve recovery in the first-use walkthrough ([#50](https://github.com/ostendorf-cloud/inbox-agent/pull/50))
- **deps:** update vue-router to v5.7.7 ([#46](https://github.com/ostendorf-cloud/inbox-agent/pull/46))
- preserve settings edits and wrap long mailbox names ([#45](https://github.com/ostendorf-cloud/inbox-agent/pull/45))
- **deps:** update @pinia/colada to v2.0.4 ([#44](https://github.com/ostendorf-cloud/inbox-agent/pull/44))
- **deps:** update minor and patch updates ([#36](https://github.com/ostendorf-cloud/inbox-agent/pull/36))
- **ci:** read Postgres image from Compose and omit sqlc versions ([#38](https://github.com/ostendorf-cloud/inbox-agent/pull/38))

## [v0.6.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.5.0...v0.6.0) (2026-12-29)

### Breaking Changes

- take sign-in and accounts from accounts-go ([#32](https://github.com/ostendorf-cloud/inbox-agent/pull/32))

### Features

- use shared settings, user menu and email-confirmed deletion ([#37](https://github.com/ostendorf-cloud/inbox-agent/pull/37))

### Bug Fixes

- **docs:** refresh navigation and redirects on language switch ([#30](https://github.com/ostendorf-cloud/inbox-agent/pull/30))

## [v0.5.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.4.0...v0.5.0) (2026-12-28)

### Features

- localize model provider countries on the privacy page ([#25](https://github.com/ostendorf-cloud/inbox-agent/pull/25))

### Bug Fixes

- use Inbox Agent as the display name and simplify landing setup ([#27](https://github.com/ostendorf-cloud/inbox-agent/pull/27))

## [v0.4.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.3.0...v0.4.0) (2026-12-28)

### Breaking Changes

- let users choose and approve their language model ([#24](https://github.com/ostendorf-cloud/inbox-agent/pull/24))

### Features

- file finished inbox mail with Done ([#23](https://github.com/ostendorf-cloud/inbox-agent/pull/23))
- show the Inbox-Agent version beside legal links ([#22](https://github.com/ostendorf-cloud/inbox-agent/pull/22))

### Bug Fixes

- **triage:** recover from truncated mail summaries ([#20](https://github.com/ostendorf-cloud/inbox-agent/pull/20))

## [v0.3.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.2.0...v0.3.0) (2026-12-28)

### Features

- **theme:** give Inbox-Agent a shared indigo palette ([#19](https://github.com/ostendorf-cloud/inbox-agent/pull/19))
- **landing:** show Docker and Podman Compose quick starts ([#16](https://github.com/ostendorf-cloud/inbox-agent/pull/16))

### Bug Fixes

- **landing:** place documentation beside the product name ([#18](https://github.com/ostendorf-cloud/inbox-agent/pull/18))

## [v0.2.0](https://github.com/ostendorf-cloud/inbox-agent/compare/v0.1.0...v0.2.0) (2026-12-27)

### Features

- name the database copies at Hetzner on the privacy page ([#14](https://github.com/ostendorf-cloud/inbox-agent/pull/14))

## v0.1.0 (2026-12-27)

### Features

- **chart:** add the landing page and the documentation site ([#13](https://github.com/ostendorf-cloud/mail-manager/pull/13))
- **replies:** end a proposed reply before a proxy does ([#12](https://github.com/ostendorf-cloud/mail-manager/pull/12))
- **rules:** let a switched-on rule move, archive and mark read by itself ([#9](https://github.com/ostendorf-cloud/mail-manager/pull/9))
- add the landing page of Inbox-Agent ([#8](https://github.com/ostendorf-cloud/mail-manager/pull/8))
- notify by web push about mail a rule keeps in the inbox ([#7](https://github.com/ostendorf-cloud/mail-manager/pull/7))
- publish images, a Helm chart and the documentation site ([#4](https://github.com/ostendorf-cloud/mail-manager/pull/4))
- sort mail with own rules and rules suggested from decisions ([#6](https://github.com/ostendorf-cloud/mail-manager/pull/6))
- propose replies and save them as drafts in the mailbox ([#5](https://github.com/ostendorf-cloud/mail-manager/pull/5))
- clean up an inbox by sender or age ([#3](https://github.com/ostendorf-cloud/mail-manager/pull/3))
- add the repository base and the daily mail summary ([#1](https://github.com/ostendorf-cloud/mail-manager/pull/1))

### Bug Fixes

- make the server tests independent of the time of day ([#10](https://github.com/ostendorf-cloud/mail-manager/pull/10))
